import { isDeepStrictEqual } from "node:util"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import CommerceService, { LedgerRecord, recordId } from "../../modules/peptech-commerce/service"

export type CatalogFormat = "pen" | "refill" | "vial"

export interface SyncProductCatalogInput {
  productId?: string
  variantId?: string
  actor?: string
  ensureShippingProfile?: boolean
  normalizeLegacyFormats?: boolean
  upgradeRestrictedSeedDestinations?: boolean
}

export interface SyncProductCatalogResult {
  productId?: string
  status?: string
  synced: Array<{
    catalogId: string
    variantId: string
    sku: string
    name: string
    format: CatalogFormat
    state: string
    action: "created" | "updated" | "unchanged"
  }>
}

const PRODUCT_SYNC_FIELDS = [
  "id",
  "title",
  "handle",
  "status",
  "metadata",
  "categories.id",
  "categories.handle",
  "categories.name",
  "shipping_profile.id",
  "shipping_profile.name",
  "variants.id",
  "variants.title",
  "variants.sku",
  "variants.metadata",
]

export function resolveCatalogFormat(product: any, variant?: any): CatalogFormat {
  const categories = Array.isArray(product?.categories) ? product.categories : []
  if (categories.some((c: any) => c?.handle === "refill-cartridges" || String(c?.name || "").toLowerCase().includes("refill"))) {
    return "refill"
  }
  if (categories.some((c: any) => c?.handle === "freeze-dried-vials" || String(c?.name || "").toLowerCase().includes("vial"))) {
    return "vial"
  }
  if (categories.some((c: any) => c?.handle === "complete-pen-sets" || String(c?.name || "").toLowerCase().includes("pen"))) {
    return "pen"
  }

  const metaFormat = String(variant?.metadata?.format || product?.metadata?.format || product?.metadata?.category || "").toLowerCase()
  if (metaFormat.includes("refill") || metaFormat.includes("cartridge")) return "refill"
  if (metaFormat.includes("vial") || metaFormat.includes("lyophil")) return "vial"
  if (metaFormat.includes("pen") || metaFormat.includes("device") || metaFormat.includes("starter")) return "pen"

  const text = `${product?.handle || ""} ${product?.title || ""} ${variant?.title || ""}`.toLowerCase()
  if (text.includes("cartridge") || text.includes("refill")) return "refill"
  if (text.includes("vial") || text.includes("lyophil")) return "vial"
  return "pen"
}

export function resolveCanonicalName(product: any, variant: any): string {
  const productTitle = String(product?.title || "").trim()
  const variantTitle = String(variant?.title || "").trim()
  const variantCount = Array.isArray(product?.variants) ? product.variants.length : 1

  if (
    variantCount > 1 &&
    variantTitle &&
    variantTitle.toLowerCase() !== "default variant" &&
    !variantTitle.toLowerCase().startsWith(productTitle.toLowerCase())
  ) {
    return `${productTitle} - ${variantTitle}`
  }

  return productTitle || variantTitle || String(variant?.sku || variant?.id || "PEPTECH Research Standard")
}

function normalizeDestinations(
  product: any,
  existing: LedgerRecord | null,
  upgradeRestrictedSeedDestinations = false
): string[] {
  const metaDestinations = Array.isArray(product?.metadata?.destinations) ? product.metadata.destinations : null
  if (metaDestinations?.length) {
    const valid = metaDestinations
      .map((code: any) => String(code || "").trim().toLowerCase())
      .filter((code: string) => /^([a-z]{2}|\*)$/.test(code))
    if (valid.length) return Array.from(new Set(valid))
  }

  const existingDests = Array.isArray(existing?.data?.destinations) ? existing.data.destinations : null
  if (existingDests?.length) {
    const clean = existingDests
      .map((code: any) => String(code || "").trim().toLowerCase())
      .filter((code: string) => /^([a-z]{2}|\*)$/.test(code))
    if (clean.length) {
      if (
        upgradeRestrictedSeedDestinations &&
        !existing?.data?.manual_override &&
        clean.length === 2 &&
        clean.includes("gb") &&
        clean.includes("us")
      ) {
        return ["*"]
      }
      return Array.from(new Set(clean))
    }
  }

  return ["*"]
}

export async function ensureDefaultShippingProfile(scope: any, product: any): Promise<boolean> {
  if (!product?.id || product?.shipping_profile?.id) return false

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: profiles = [] } = await query.graph({
    entity: "shipping_profile",
    fields: ["id", "name", "type"],
  })

  const defaultProfile =
    profiles.find((p: any) => String(p?.type || "").toLowerCase() === "default") ||
    profiles[0]

  if (!defaultProfile?.id) return false

  await updateProductsWorkflow(scope).run({
    input: {
      products: [
        {
          id: product.id,
          shipping_profile_id: defaultProfile.id,
        },
      ],
    },
  })
  return true
}

export async function syncProductCatalogApprovals(
  scope: any,
  ledger: CommerceService,
  input: SyncProductCatalogInput
): Promise<SyncProductCatalogResult> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const actor = input.actor || "auto-admin-sync"

  let productId = input.productId
  if (!productId && input.variantId) {
    const { data: variants = [] } = await query.graph({
      entity: "product_variant",
      fields: ["id", "product_id"],
      filters: { id: input.variantId },
    })
    productId = variants[0]?.product_id
  }

  if (!productId) {
    if (input.variantId) {
      await holdDeletedCatalogVariants(ledger, [input.variantId], actor)
    }
    return { productId: undefined, synced: [] }
  }

  const { data: products = [] } = await query.graph({
    entity: "product",
    fields: PRODUCT_SYNC_FIELDS,
    filters: { id: productId },
  })

  const product = products[0]
  if (!product) {
    if (input.productId) {
      await holdDeletedProductCatalog(ledger, input.productId, actor)
    }
    if (input.variantId) {
      await holdDeletedCatalogVariants(ledger, [input.variantId], actor)
    }
    return { productId, synced: [] }
  }

  if (input.ensureShippingProfile) {
    await ensureDefaultShippingProfile(scope, product).catch(() => false)
  }

  const targetVariants = Array.isArray(product.variants) ? product.variants : []
  const synced: SyncProductCatalogResult["synced"] = []

  for (const variant of targetVariants) {
    if (!variant?.id) continue
    if (input.variantId && input.variantId !== variant.id) continue

    const catalogId = recordId("catalog", variant.id)
    const format = resolveCatalogFormat(product, variant)
    const canonicalName = resolveCanonicalName(product, variant)
    const canonicalSku = String(variant.sku || variant.id).trim()

    const rowResult = await ledger.locked(catalogId, async () => {
      const existing = await ledger.get(catalogId)
      const isPublished = product.status === "published"
      const manualHold = Boolean(existing?.data?.manual_override && existing?.state === "held")
      const nextState = isPublished ? (manualHold ? "held" : "approved") : "held"
      const destinations = normalizeDestinations(product, existing, input.upgradeRestrictedSeedDestinations)

      const existingFormat = String(existing?.data?.format || "")
      const resolvedFormat =
        !input.normalizeLegacyFormats && ["pen", "refill", "vial", "device"].includes(existingFormat)
          ? existingFormat
          : format

      const nextData: Record<string, any> = {
        ...(existing?.data || {}),
        product_id: product.id,
        variant_id: variant.id,
        canonical_name: canonicalName,
        canonical_sku: canonicalSku,
        format: resolvedFormat,
        evidence_ref:
          existing?.data?.evidence_ref ||
          (product.metadata?.evidence_ref ? String(product.metadata.evidence_ref).trim() : "") ||
          "ADMIN-PUBLISHED-RUO",
        destinations,
        version: existing?.data?.version || "v1",
        sync_source: existing?.data?.manual_override ? existing?.data?.sync_source || "manual" : "auto-admin-sync",
      }

      if (!existing) {
        await ledger.create({
          id: catalogId,
          kind: "catalog",
          profile: "catalog",
          owner_id: null,
          state: nextState,
          data: {
            ...nextData,
            synced_at: new Date().toISOString(),
          },
        })
        await ledger.audit(catalogId, actor, "catalog-auto-created", {
          product_id: product.id,
          variant_id: variant.id,
          state: nextState,
          format: resolvedFormat,
          canonical_name: canonicalName,
          canonical_sku: canonicalSku,
        })
        return {
          catalogId,
          variantId: variant.id,
          sku: canonicalSku,
          name: canonicalName,
          format,
          state: nextState,
          action: "created" as const,
        }
      }

      const changed =
        existing.state !== nextState ||
        existing.data?.product_id !== nextData.product_id ||
        existing.data?.canonical_name !== nextData.canonical_name ||
        existing.data?.canonical_sku !== nextData.canonical_sku ||
        existing.data?.format !== nextData.format ||
        existing.data?.variant_id !== nextData.variant_id ||
        !isDeepStrictEqual(existing.data?.destinations || [], nextData.destinations)

      if (!changed) {
        return {
          catalogId,
          variantId: variant.id,
          sku: canonicalSku,
          name: canonicalName,
          format,
          state: existing.state,
          action: "unchanged" as const,
        }
      }

      existing.state = nextState
      existing.data = {
        ...nextData,
        synced_at: new Date().toISOString(),
      }
      await ledger.save(existing)
      await ledger.audit(catalogId, actor, "catalog-auto-synced", {
        product_id: product.id,
        variant_id: variant.id,
        state: nextState,
        format: resolvedFormat,
        canonical_name: canonicalName,
        canonical_sku: canonicalSku,
      })

      return {
        catalogId,
        variantId: variant.id,
        sku: canonicalSku,
        name: canonicalName,
        format,
        state: nextState,
        action: "updated" as const,
      }
    })

    synced.push(rowResult)
  }

  return {
    productId: product.id,
    status: product.status,
    synced,
  }
}

export async function holdDeletedCatalogVariants(
  ledger: CommerceService,
  variantIds: string[],
  actor = "auto-admin-sync"
): Promise<number> {
  let heldCount = 0
  for (const variantId of variantIds) {
    if (!variantId) continue
    const catalogId = recordId("catalog", variantId)
    await ledger.locked(catalogId, async () => {
      const existing = await ledger.get(catalogId)
      if (!existing || existing.state === "held") return
      existing.state = "held"
      existing.data = {
        ...(existing.data || {}),
        deleted_at: new Date().toISOString(),
        sync_source: "auto-admin-sync",
      }
      await ledger.save(existing)
      await ledger.audit(catalogId, actor, "catalog-auto-held-deleted", { variant_id: variantId })
      heldCount++
    })
  }
  return heldCount
}

export async function holdDeletedProductCatalog(
  ledger: CommerceService,
  productId: string,
  actor = "auto-admin-sync"
): Promise<number> {
  if (!productId) return 0
  const matching = await ledger.list("catalog", { data: { product_id: productId }, limit: 100 }).catch(() => [])
  const variantIds = matching
    .map((rec) => String(rec?.data?.variant_id || ""))
    .filter(Boolean)
  if (!variantIds.length) return 0
  return holdDeletedCatalogVariants(ledger, variantIds, actor)
}
