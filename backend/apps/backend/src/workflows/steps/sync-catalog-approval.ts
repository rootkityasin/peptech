import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import CommerceService, { LedgerRecord, recordId } from "../../modules/peptech-commerce/service"
import {
  holdDeletedCatalogVariants,
  holdDeletedProductCatalog,
  syncProductCatalogApprovals,
  type SyncProductCatalogResult,
} from "../../lib/commerce/catalog-sync"

export type SyncCatalogApprovalStepInput = {
  productId?: string
  variantId?: string
  deleted?: boolean
  actor?: string
  ensureShippingProfile?: boolean
  normalizeLegacyFormats?: boolean
  upgradeRestrictedSeedDestinations?: boolean
}

type CompensationSnapshot = Array<{
  id: string
  existed: boolean
  record: LedgerRecord | null
}>

export const syncCatalogApprovalStep = createStep(
  "peptech-sync-catalog-approval-step",
  async (input: SyncCatalogApprovalStepInput, { container }) => {
    const ledger = container.resolve("peptechCommerce") as CommerceService

    let snapshotIds: string[] = []
    if (input.variantId) {
      snapshotIds = [recordId("catalog", input.variantId)]
    }
    const beforeSnapshots: CompensationSnapshot = []
    for (const id of snapshotIds) {
      const prev = await ledger.get(id)
      beforeSnapshots.push({
        id,
        existed: Boolean(prev),
        record: prev ? { ...prev, data: { ...(prev.data || {}) } } : null,
      })
    }

    if (input.deleted) {
      if (input.productId) {
        await holdDeletedProductCatalog(ledger, input.productId, input.actor || "auto-admin-sync")
      }
      if (input.variantId) {
        await holdDeletedCatalogVariants(ledger, [input.variantId], input.actor || "auto-admin-sync")
      }
      return new StepResponse<SyncProductCatalogResult, CompensationSnapshot>(
        { productId: input.productId, synced: [] },
        beforeSnapshots
      )
    }

    const result = await syncProductCatalogApprovals(container, ledger, {
      productId: input.productId,
      variantId: input.variantId,
      actor: input.actor || "auto-admin-sync",
      ensureShippingProfile: input.ensureShippingProfile ?? true,
      normalizeLegacyFormats: input.normalizeLegacyFormats ?? false,
      upgradeRestrictedSeedDestinations: input.upgradeRestrictedSeedDestinations ?? false,
    })

    return new StepResponse(result, beforeSnapshots)
  },
  async (snapshots, { container }) => {
    if (!Array.isArray(snapshots) || snapshots.length === 0) return
    const ledger = container.resolve("peptechCommerce") as CommerceService
    for (const snap of snapshots) {
      if (!snap.existed || !snap.record) continue
      await ledger.locked(snap.id, async () => {
        await ledger.save(snap.record!)
      }).catch(() => {})
    }
  }
)
