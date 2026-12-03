import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { syncCatalogApprovalWorkflow } from "../workflows/sync-catalog-approval"

function extractTargets(payload: any): Array<{ productId?: string; variantId?: string }> {
  const items = Array.isArray(payload) ? payload : [payload]
  const seen = new Set<string>()
  const targets: Array<{ productId?: string; variantId?: string }> = []

  for (const item of items) {
    if (!item || typeof item !== "object") continue
    const rawId = typeof item.id === "string" ? item.id : undefined
    const productId =
      typeof item.product_id === "string"
        ? item.product_id
        : rawId && rawId.startsWith("prod_")
        ? rawId
        : undefined
    const variantId =
      typeof item.variant_id === "string"
        ? item.variant_id
        : rawId && rawId.startsWith("variant_")
        ? rawId
        : undefined

    if (!productId && !variantId) continue
    const key = `${productId || ""}:${variantId || ""}`
    if (seen.has(key)) continue
    seen.add(key)
    targets.push({ productId, variantId })
  }

  return targets
}

/**
 * Automatically syncs PEPTECH commerce `catalog` compliance records whenever a product
 * or variant is created, updated, published, unpublished, or deleted in Medusa Admin.
 */
export default async function catalogComplianceSyncSubscriber({
  event: { name, data },
  container,
}: SubscriberArgs<any>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const targets = extractTargets(data)
  if (!targets.length) return

  const deleted = name.endsWith(".deleted")

  for (const target of targets) {
    try {
      await syncCatalogApprovalWorkflow(container).run({
        input: {
          productId: target.productId,
          variantId: target.variantId,
          deleted,
          actor: "auto-admin-sync",
          ensureShippingProfile: !deleted,
        },
      })
    } catch (err: any) {
      logger.warn(
        `[PEPTECH CATALOG SYNC] Failed to sync catalog compliance on "${name}" (${target.productId || target.variantId}): ${err?.message || err}`
      )
    }
  }
}

export const config: SubscriberConfig = {
  event: [
    "product.created",
    "product.updated",
    "product.deleted",
    "product-variant.created",
    "product-variant.updated",
    "product-variant.deleted",
    "product.product.created",
    "product.product.updated",
    "product.product.deleted",
    "product.product-variant.created",
    "product.product-variant.updated",
    "product.product-variant.deleted",
  ],
}
