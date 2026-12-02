import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createHash } from "node:crypto"
import { commerce } from "../../../lib/commerce/http"
import { recordId } from "../../../modules/peptech-commerce/service"
import { SQUARE_PROFILE, reconcileSquareAttempt, squareConfig, squareNotificationUrl, verifySquareSignature } from "../../../lib/commerce/square"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const config = squareConfig()
  if (!config || !config.webhookSignatureKey) return res.status(503).json({ message: "Webhook destination is not configured" })
  const url = squareNotificationUrl(req.query?.env)
  if (!url) return res.status(503).json({ message: "Webhook destination is not configured" })
  const signature = req.headers["x-square-hmacsha256-signature"]
  if (!req.rawBody || typeof signature !== "string") return res.status(400).json({ message: "Signature required" })
  const rawBody = req.rawBody
  if (!verifySquareSignature(rawBody, signature, url, config.webhookSignatureKey)) {
    return res.status(400).json({ message: "Invalid Square signature" })
  }

  let event: any
  try {
    event = JSON.parse(typeof rawBody === "string" ? rawBody : rawBody.toString("utf8"))
  } catch {
    return res.status(400).json({ message: "Invalid Square payload" })
  }
  if (!event?.event_id || !event?.type) return res.status(400).json({ message: "Invalid Square payload" })

  if (!["payment.created", "payment.updated"].includes(event.type)) return res.status(200).json({ received: true })
  const payment = event.data?.object?.payment
  if (!payment?.id || !payment?.order_id) return res.status(200).json({ received: true })
  if (payment.location_id && payment.location_id !== config.locationId) return res.status(200).json({ received: true })

  try {
    const ledger = commerce(req)
    const eventId = recordId("event", SQUARE_PROFILE, event.event_id)
    const record = await ledger.create({
      id: eventId,
      kind: "event",
      profile: SQUARE_PROFILE,
      owner_id: null,
      state: "pending",
      data: {
        square_event_id: event.event_id,
        type: event.type,
        object_id: payment.id,
        order_id: payment.order_id,
        created: event.created_at,
        digest: createHash("sha256").update(rawBody).digest("hex"),
        attempts: 0,
      },
    })
    if (record.state === "done") return res.status(200).json({ received: true, duplicate: true })

    await ledger.locked(eventId, async () => {
      const latest = await ledger.get(eventId)
      if (!latest || latest.state === "done") return
      try {
        const [attempt] = await ledger.list("attempt", {
          profile: SQUARE_PROFILE,
          data: { square_order_id: payment.order_id },
          limit: 1,
        })
        if (attempt) await reconcileSquareAttempt(req.scope, ledger, attempt.id, payment.id)
        else latest.data.unmatched = true
        latest.state = "done"
        latest.data.processed_at = new Date().toISOString()
        await ledger.save(latest)
      } catch (error: any) {
        latest.data.attempts = (latest.data.attempts || 0) + 1
        latest.data.last_error = error?.status ? error.message : "Processing failed; inspect provider and workflow logs"
        latest.state = "retry"
        await ledger.save(latest)
        throw error
      }
    })

    return res.status(200).json({ received: true })
  } catch {
    return res.status(500).json({ message: "Webhook processing failed; retry required" })
  }
}
