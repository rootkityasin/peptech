import { createHmac, timingSafeEqual } from "node:crypto"
import type CommerceService from "../../modules/peptech-commerce/service"
import type { Quote } from "./quote"
import { fail } from "./policy"
import { settleReceipt } from "./settlement"

export const SQUARE_PROFILE = "square:v1"
export const SQUARE_RECURRING_MESSAGE = "28-day Subscribe & Save items cannot be paid by Debit / Credit Card. Switch items to one-time purchase, or pay via UK Faster Payments (Bank Transfer)."

const SQUARE_UNAVAILABLE = "Card payment is temporarily unavailable. Please retry or use UK Faster Payments (Bank Transfer)."

export function squareConfig(env: Record<string, string | undefined> = process.env) {
  const environment = (env.SQUARE_ENVIRONMENT || "").trim()
  const accessToken = (env.SQUARE_ACCESS_TOKEN || "").trim()
  const locationId = (env.SQUARE_LOCATION_ID || "").trim()
  const itemLabelPrefix = (env.SQUARE_ITEM_LABEL_PREFIX || "").trim()
  const descriptorPrefix = (env.SQUARE_DESCRIPTOR_PREFIX || "").trim()
  const labelPrefix =
    itemLabelPrefix ||
    (descriptorPrefix ? (/[#-]$/.test(descriptorPrefix) ? descriptorPrefix : `${descriptorPrefix} - Order #`) : "")
  if (environment !== "sandbox" && environment !== "production") return null
  if (!accessToken || !locationId || !labelPrefix) return null
  return {
    environment,
    accessToken,
    locationId,
    labelPrefix,
    webhookSignatureKey: (env.SQUARE_WEBHOOK_SIGNATURE_KEY || "").trim(),
    webhookNotificationUrl: (env.SQUARE_WEBHOOK_NOTIFICATION_URL || "").trim(),
    storefrontUrl: (env.SQUARE_STOREFRONT_URL || "").trim(),
    baseUrl: environment === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com",
  }
}

export function orderDigits(orderNumber: string): string {
  return orderNumber.replace(/\D/g, "")
}

export function squareOrderLabel(prefix: string, orderNumber: string): string {
  return `${prefix.trim()}${orderDigits(orderNumber)}`
}

export function buildQuickPayPayload(input: {
  attemptId: string
  orderNumber: string
  amountMinor: number
  currency: string
  locationId: string
  labelPrefix: string
  redirectUrl: string
}) {
  const { attemptId, orderNumber, amountMinor, currency, locationId, labelPrefix, redirectUrl } = input
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Invalid order total", 400)
  return {
    idempotency_key: attemptId,
    quick_pay: {
      name: squareOrderLabel(labelPrefix, orderNumber),
      price_money: { amount: amountMinor, currency: currency.toUpperCase() },
      location_id: locationId,
    },
    checkout_options: { redirect_url: redirectUrl },
  }
}

export async function squareRequest(path: string, init: { method?: string; body?: unknown } = {}) {
  const config = squareConfig()
  if (!config) fail(SQUARE_UNAVAILABLE, 503)
  let response: Response
  try {
    response = await fetch(`${config.baseUrl}${path}`, {
      method: init.method || "GET",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Square-Version": "2025-01-23",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(15000),
    })
  } catch (error: any) {
    console.error("[PEPTECH Square]", 0, [error?.name || "network_error"])
    fail(SQUARE_UNAVAILABLE, 503)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    console.error("[PEPTECH Square]", response.status, (data?.errors || []).map((e: any) => e?.code))
    fail(SQUARE_UNAVAILABLE, 503)
  }
  return data
}

export function squareNotificationUrl(envParam: unknown, env: Record<string, string | undefined> = process.env): string | null {
  const explicit = (env.SQUARE_WEBHOOK_NOTIFICATION_URL || "").trim()
  if (explicit) {
    if (typeof envParam === "string" && envParam) {
      try {
        const parsed = new URL(explicit)
        if (!parsed.searchParams.has("env")) {
          parsed.searchParams.set("env", envParam)
        }
        return parsed.toString()
      } catch {
        return explicit
      }
    }
    return explicit
  }
  const base = (env.SQUARE_STOREFRONT_URL || "").trim().replace(/\/$/, "")
  if (!base) return null
  const url = `${base}/api/webhooks/square`
  return typeof envParam === "string" && envParam ? `${url}?env=${encodeURIComponent(envParam)}` : url
}

export function verifySquareSignature(rawBody: Buffer | string, signature: string, notificationUrl: string, signatureKey: string): boolean {
  if (!rawBody || !signature || !notificationUrl || !signatureKey) return false
  const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8")
  if (!body) return false
  const expected = createHmac("sha256", signatureKey).update(notificationUrl + body, "utf8").digest("base64")
  const expectedBuffer = Buffer.from(expected, "utf8")
  const providedBuffer = Buffer.from(signature, "utf8")
  if (expectedBuffer.length !== providedBuffer.length) return false
  return timingSafeEqual(expectedBuffer, providedBuffer)
}

export function matchesReturnToken(expected: unknown, provided: unknown): boolean {
  if (typeof expected !== "string" || typeof provided !== "string") return false
  if (!expected || !provided) return false
  const expectedBuffer = Buffer.from(expected, "utf8")
  const providedBuffer = Buffer.from(provided, "utf8")
  if (expectedBuffer.length !== providedBuffer.length) return false
  return timingSafeEqual(expectedBuffer, providedBuffer)
}

export async function reconcileSquareAttempt(scope: any, ledger: CommerceService, attemptId: string, paymentIdHint?: string) {
  const attempt = await ledger.get(attemptId)
  if (!attempt) return
  if (attempt.profile !== SQUARE_PROFILE) return
  if (attempt.data?.payment_method !== "square") return
  const squareOrderId = attempt.data?.square_order_id
  if (!squareOrderId) return
  if (["confirmed", "held"].includes(attempt.state)) return

  const config = squareConfig()
  if (!config) fail(SQUARE_UNAVAILABLE, 503)

  const orderPayload = await squareRequest(`/v2/orders/${encodeURIComponent(squareOrderId)}`)
  const order = orderPayload?.order
  if (!order || order.location_id !== config.locationId) fail("Payment location mismatch", 409)

  const candidates = Array.from(
    new Set([paymentIdHint, ...((order.tenders || []).map((t: any) => t?.payment_id))].filter(Boolean))
  ) as string[]

  const payments: any[] = []
  for (const candidate of candidates) {
    const paymentPayload = await squareRequest(`/v2/payments/${encodeURIComponent(candidate)}`)
    const payment = paymentPayload?.payment
    if (!payment) continue
    if (payment.order_id !== squareOrderId) continue
    if (payment.location_id !== config.locationId) continue
    payments.push(payment)
  }

  const completed = payments.find((p) => p.status === "COMPLETED")
  if (!completed) {
    if (attempt.state === "open" && payments.some((p) => p.status === "APPROVED" || p.status === "PENDING")) {
      await ledger.patch(attempt.id, {}, "processing")
    }
    return
  }

  const quote = attempt.data.quote as Quote
  if (
    completed.amount_money?.amount !== quote.total_minor ||
    String(completed.amount_money?.currency).toLowerCase() !== quote.currency.toLowerCase()
  ) {
    fail("Payment amount or currency requires reconciliation", 409)
  }

  await settleReceipt(scope, ledger, attempt, {
    reference: completed.id,
    amount: completed.amount_money.amount,
    currency: quote.currency,
    payment_intent_id: null,
    source: "square",
    verified_by: "Square Hosted Checkout",
    receipt_url: null,
  })
}

export async function processSquareEvent(scope: any, ledger: CommerceService, eventId: string) {
  return ledger.locked(eventId, async () => {
    const latest = await ledger.get(eventId)
    if (!latest || latest.state === "done") return
    try {
      const [attempt] = await ledger.list("attempt", {
        profile: SQUARE_PROFILE,
        data: { square_order_id: latest.data.order_id },
        limit: 1,
      })
      if (attempt) await reconcileSquareAttempt(scope, ledger, attempt.id, latest.data.object_id)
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
}
