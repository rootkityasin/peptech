import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { commerce, endpoint, operator } from "../../../../lib/commerce/http"
import {
  buildPackageFormatProfiles,
  getPackageFormatDefinition,
  validatePackageSpec,
} from "../../../../lib/commerce/royal-mail"

export const PACKAGE_FORMATS_RECORD_ID = "royal_mail_package_formats"

const saveFormatSchema = z.object({
  packageFormatIdentifier: z.string().trim().min(1),
  weightInGrams: z.coerce.number().int().positive(),
  dimensions: z.object({
    heightInMms: z.coerce.number().int().positive(),
    widthInMms: z.coerce.number().int().positive(),
    depthInMms: z.coerce.number().int().positive(),
  }),
  isDefault: z.boolean().optional(),
})

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  return endpoint(res, async () => {
    operator(req)
    const record = await commerce(req).get(PACKAGE_FORMATS_RECORD_ID)
    const formats = buildPackageFormatProfiles(record?.data?.formats)
    return { formats }
  })
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  return endpoint(res, async () => {
    const admin = operator(req)
    const parsed = saveFormatSchema.safeParse(req.body)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ") || "Invalid package format payload."
      )
    }

    const { packageFormatIdentifier, weightInGrams, dimensions, isDefault } = parsed.data
    validatePackageSpec(packageFormatIdentifier, weightInGrams, dimensions)

    const ledger = commerce(req)
    return ledger.locked(PACKAGE_FORMATS_RECORD_ID, async () => {
      let record = await ledger.get(PACKAGE_FORMATS_RECORD_ID)
      if (!record) {
        record = await ledger.create({
          id: PACKAGE_FORMATS_RECORD_ID,
          kind: "settings",
          profile: "royal_mail_packaging",
          owner_id: null,
          state: "enabled",
          data: { formats: {} },
        })
      }

      const existingFormats: Record<string, any> = { ...(record.data?.formats || {}) }

      if (isDefault === true) {
        for (const key of Object.keys(existingFormats)) {
          existingFormats[key] = { ...existingFormats[key], isDefault: false }
        }
      }

      existingFormats[packageFormatIdentifier] = {
        weightInGrams,
        dimensions,
        isDefault: isDefault ?? Boolean(existingFormats[packageFormatIdentifier]?.isDefault),
      }

      record.data = {
        ...record.data,
        formats: existingFormats,
        reviewer: admin,
      }

      await ledger.audit(record.id, admin, "royal-mail-package-format-save", {
        packageFormatIdentifier,
        weightInGrams,
        dimensions,
        isDefault,
      })
      const saved = await ledger.save(record)

      return {
        formats: buildPackageFormatProfiles(saved.data?.formats),
      }
    })
  })
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  return endpoint(res, async () => {
    const admin = operator(req)
    const action = String(req.query?.action || "").trim()
    const formatId = String(req.query?.packageFormatIdentifier || "").trim()

    const ledger = commerce(req)
    return ledger.locked(PACKAGE_FORMATS_RECORD_ID, async () => {
      const record = await ledger.get(PACKAGE_FORMATS_RECORD_ID)
      if (!record) {
        return { formats: buildPackageFormatProfiles(null) }
      }

      if (action === "reset") {
        record.data = { formats: {}, reviewer: admin }
        await ledger.audit(record.id, admin, "royal-mail-package-format-reset-all", {})
        const saved = await ledger.save(record)
        return { formats: buildPackageFormatProfiles(saved.data?.formats) }
      }

      if (!formatId) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "packageFormatIdentifier query parameter is required."
        )
      }

      getPackageFormatDefinition(formatId)
      const nextFormats = { ...(record.data?.formats || {}) }
      delete nextFormats[formatId]
      record.data = { ...record.data, formats: nextFormats, reviewer: admin }

      await ledger.audit(record.id, admin, "royal-mail-package-format-reset-one", {
        packageFormatIdentifier: formatId,
      })
      const saved = await ledger.save(record)
      return { formats: buildPackageFormatProfiles(saved.data?.formats) }
    })
  })
}
