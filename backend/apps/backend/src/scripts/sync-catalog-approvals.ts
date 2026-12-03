import assert from "node:assert/strict"
import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { deleteShippingProfileWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import CommerceService, { recordId } from "../modules/peptech-commerce/service"
import { syncCatalogApprovalWorkflow } from "../workflows/sync-catalog-approval"

/**
 * Consolidates redundant shipping profiles onto the Default Shipping Profile and
 * backfills PEPTECH catalog compliance approvals across all existing products.
 */
export default async function syncCatalogApprovalsScript({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const ledger = container.resolve("peptechCommerce") as CommerceService

  const { data: profiles = [] } = await query.graph({
    entity: "shipping_profile",
    fields: ["id", "name", "type"],
  })

  const defaultProfile =
    profiles.find((p: any) => String(p?.type || "").toLowerCase() === "default") ||
    profiles[0]
  assert.ok(defaultProfile?.id, "Default Shipping Profile must exist")

  const { data: products = [] } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "status", "shipping_profile.id", "variants.id", "variants.sku"],
  })

  const productsToReassign = products.filter((p: any) => p.shipping_profile?.id !== defaultProfile.id)
  if (productsToReassign.length > 0) {
    logger.info(
      `[PEPTECH SYNC] Reassigning ${productsToReassign.length} product(s) to ${defaultProfile.name} (${defaultProfile.id})...`
    )
    await updateProductsWorkflow(container).run({
      input: {
        products: productsToReassign.map((p: any) => ({
          id: p.id,
          shipping_profile_id: defaultProfile.id,
        })),
      },
    })
  }

  const redundantProfiles = profiles.filter((p: any) => p.id !== defaultProfile.id)
  if (redundantProfiles.length > 0) {
    logger.info(
      `[PEPTECH SYNC] Deleting ${redundantProfiles.length} redundant shipping profile(s)...`
    )
    await deleteShippingProfileWorkflow(container).run({
      input: {
        ids: redundantProfiles.map((p: any) => p.id),
      },
    })
  }

  let created = 0
  let updated = 0
  let unchanged = 0

  for (const p of products) {
    const { result } = await syncCatalogApprovalWorkflow(container).run({
      input: {
        productId: p.id,
        actor: "backfill-catalog-sync",
        ensureShippingProfile: true,
        normalizeLegacyFormats: true,
        upgradeRestrictedSeedDestinations: true,
      },
    })
    for (const s of result?.synced || []) {
      if (s.action === "created") created++
      else if (s.action === "updated") updated++
      else unchanged++
    }
  }

  const { data: afterProfiles = [] } = await query.graph({
    entity: "shipping_profile",
    fields: ["id", "name", "type"],
  })
  const { data: afterProducts = [] } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "status", "shipping_profile.id", "variants.id", "variants.sku"],
  })

  assert.equal(afterProfiles.length, 1, "Only Default Shipping Profile should remain")
  assert.equal(afterProfiles[0].id, defaultProfile.id)
  assert.equal(
    afterProducts.every((p: any) => p.shipping_profile?.id === defaultProfile.id),
    true,
    "Every product must reference Default Shipping Profile"
  )

  const highlighted: any[] = []
  for (const p of afterProducts) {
    const v = p.variants?.[0]
    if (!v?.id) continue
    const cat = await ledger.get(recordId("catalog", v.id))
    assert.ok(cat, `Missing catalog record for ${p.handle}`)
    if (p.status === "published") {
      assert.equal(cat.state, "approved", `${p.handle} must be approved`)
    }
    assert.ok(["pen", "refill", "vial"].includes(cat.data.format), `Invalid format on ${p.handle}: ${cat.data.format}`)
    if (String(p.handle).startsWith("eloralintide") || String(p.handle).startsWith("retatrutide")) {
      highlighted.push({
        handle: p.handle,
        sku: v.sku,
        shippingProfile: p.shipping_profile?.id,
        catalogState: cat.state,
        format: cat.data.format,
        destinations: cat.data.destinations,
        canonicalName: cat.data.canonical_name,
      })
    }
  }

  console.log("===PEPTECH_BACKFILL_RESULT===")
  console.log(
    JSON.stringify(
      {
        reassignedProducts: productsToReassign.map((p: any) => p.handle),
        deletedProfiles: redundantProfiles.map((p: any) => ({ id: p.id, name: p.name })),
        remainingProfiles: afterProfiles,
        totalProductsVerified: afterProducts.length,
        syncCounts: { created, updated, unchanged },
        highlighted,
      },
      null,
      2
    )
  )
}
