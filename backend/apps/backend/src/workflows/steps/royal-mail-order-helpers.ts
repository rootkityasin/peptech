import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  buildPackageFormatProfiles,
  type PackageFormatProfile,
  type RoyalMailPackageFormatId,
  validatePackageSpec,
} from "../../lib/commerce/royal-mail"

const SUCCESS_PAYMENT_STATUSES = [
  "paid",
  "captured",
  "authorized",
  "partially_captured",
  "settled",
  "succeeded",
  "completed",
]

export async function fetchOrderWithPaymentDetails(scope: any, orderId: string) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "payment_status",
      "fulfillment_status",
      "total",
      "subtotal",
      "currency_code",
      "created_at",
      "metadata",
      "email",
      "items.*",
      "items.detail.*",
      "shipping_address.*",
      "shipping_methods.*",
      "fulfillments.*",
      "payment_collections.*",
      "payment_collections.status",
      "payment_collections.captured_amount",
      "payment_collections.authorized_amount",
      "payment_collections.payments.*",
      "payment_collections.payments.status",
      "payment_collections.payments.captured_at",
      "payment_collections.payments.captures.*",
      "summary.*",
    ],
    filters: { id: orderId },
  })

  if (!data || data.length === 0) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order '${orderId}' not found.`)
  }

  return data[0]
}

export async function resolveConfiguredPackageFormat(
  scope: any,
  packageFormatIdentifier?: string,
  weightInGrams?: number,
  dimensions?: { heightInMms: number; widthInMms: number; depthInMms: number }
): Promise<{
  packageFormatIdentifier: RoyalMailPackageFormatId
  label: string
  weightInGrams: number
  dimensions: { heightInMms: number; widthInMms: number; depthInMms: number }
}> {
  const ledger = scope.resolve("peptechCommerce")
  const record = await ledger.get("royal_mail_package_formats")
  const profiles: PackageFormatProfile[] = buildPackageFormatProfiles(record?.data?.formats)

  const chosen = packageFormatIdentifier
    ? profiles.find((p) => p.packageFormatIdentifier === packageFormatIdentifier)
    : profiles.find((p) => p.isDefault) || profiles[0]

  if (!chosen) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unknown Royal Mail packageFormatIdentifier '${packageFormatIdentifier}'.`
    )
  }

  const finalWeight = weightInGrams !== undefined ? Number(weightInGrams) : chosen.weightInGrams
  const finalDimensions = dimensions || chosen.dimensions

  validatePackageSpec(chosen.packageFormatIdentifier, finalWeight, finalDimensions)

  return {
    packageFormatIdentifier: chosen.packageFormatIdentifier,
    label: chosen.label,
    weightInGrams: Math.round(finalWeight),
    dimensions: {
      heightInMms: Math.round(Number(finalDimensions.heightInMms)),
      widthInMms: Math.round(Number(finalDimensions.widthInMms)),
      depthInMms: Math.round(Number(finalDimensions.depthInMms)),
    },
  }
}

export function isOrderPaymentSuccessful(order: any): boolean {
  if (!order) return false

  const rawPaymentStatus = String(order.payment_status || "").toLowerCase()
  const rawOrderStatus = String(order.status || "").toLowerCase()
  const metaPaymentStatus = String(order.metadata?.payment_status || "").toLowerCase()

  if (SUCCESS_PAYMENT_STATUSES.includes(rawPaymentStatus)) return true
  if (SUCCESS_PAYMENT_STATUSES.includes(metaPaymentStatus)) return true
  if (order.metadata?.settled === true || order.metadata?.is_paid === true) return true
  if (rawOrderStatus === "completed") return true

  const summaryPaid = Number(
    order.summary?.paid_total ?? order.summary?.raw_paid_total?.value ?? 0
  )
  if (summaryPaid > 0) return true

  if (Array.isArray(order.payment_collections) && order.payment_collections.length > 0) {
    for (const pc of order.payment_collections) {
      const pcStatus = String(pc?.status || "").toLowerCase()
      if (SUCCESS_PAYMENT_STATUSES.includes(pcStatus)) return true
      if (
        Number(pc?.captured_amount || 0) > 0 ||
        Number(pc?.authorized_amount || 0) > 0
      ) {
        return true
      }

      if (Array.isArray(pc.payments)) {
        for (const p of pc.payments) {
          const pStatus = String(p?.status || "").toLowerCase()
          if (SUCCESS_PAYMENT_STATUSES.includes(pStatus)) return true
          if (p?.captured_at != null) return true
          if (Array.isArray(p.captures) && p.captures.length > 0) return true
          if (Number(p?.captured_amount || 0) > 0) return true
        }
      }
    }
  }

  return false
}

export function getOrderPaymentStatusDisplay(order: any): string {
  if (!order) return "unpaid"
  if (order.payment_status && order.payment_status !== "not_paid") {
    return order.payment_status
  }
  if (order.metadata?.payment_status) return order.metadata.payment_status
  if (Array.isArray(order.payment_collections) && order.payment_collections.length > 0) {
    const pc = order.payment_collections[0]
    if (pc?.status) return pc.status
    if (Array.isArray(pc?.payments) && pc.payments[0]?.status) {
      return pc.payments[0].status
    }
  }
  return order.payment_status || order.status || "unpaid"
}
