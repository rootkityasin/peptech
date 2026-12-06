import type { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { operator } from "../../../../../lib/commerce/http"
import {
  createClickAndDropManifest,
  fetchClickAndDropManifest,
} from "../../../../../lib/commerce/royal-mail"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const { manifestGuid, format = "json" } = (req.query || {}) as any

    if (!manifestGuid) {
      return res.status(400).json({ message: "manifestGuid query parameter is required" })
    }

    const manifest = await fetchClickAndDropManifest(String(manifestGuid))
    if (format === "pdf" && manifest?.pdf) {
      const cleanBase64 = String(manifest.pdf)
        .replace(/^data:application\/pdf;base64,/, "")
        .trim()
      const buf = Buffer.from(cleanBase64, "base64")
      res.setHeader("Content-Type", "application/pdf")
      res.setHeader(
        "Content-Disposition",
        `inline; filename="RM-Manifest-${manifestGuid}.pdf"`
      )
      return res.status(200).send(buf)
    }

    return res.status(200).json({
      success: true,
      manifestGuid,
      ...manifest,
    })
  } catch (err: any) {
    return res
      .status(err?.status || 400)
      .json({ message: err?.message || "Failed to fetch Royal Mail manifest" })
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const { shippingAccountName } = (req.body || {}) as any
    const result = await createClickAndDropManifest(shippingAccountName)
    return res.status(result.status === 202 ? 202 : 200).json({
      success: true,
      ...result,
    })
  } catch (err: any) {
    return res
      .status(err?.status || 400)
      .json({ message: err?.message || "Failed to create Royal Mail manifest" })
  }
}
