export const PROMO_PLACEMENT_SLOTS = [
  "top_bar",
  "cart",
  "checkout",
  "review_reward",
] as const

export type PromoPlacementSlot = (typeof PROMO_PLACEMENT_SLOTS)[number]

export type PromoPlacementsMap = Record<PromoPlacementSlot, string | null>

export interface FormattedManualPromo {
  id: string
  code: string
  title: string
  is_automatic: false
  discount_type: string
  discount_value: number
  currency_code: string
  badge_text: string
  save_text: string
  announcement: string
}

export type StorefrontPromoPlacements = Record<
  PromoPlacementSlot,
  FormattedManualPromo | null
>

export interface AdminPromoPlacementOption {
  id: string
  code: string
  title: string
  status: string
  used: number
  limit: number | null
  exhausted: boolean
  discount_type: string
  discount_value: number
  currency_code: string
  badge_text: string
  placements: PromoPlacementSlot[]
}

export interface PromotionMetadataUpdate {
  id: string
  metadata: Record<string, any>
}

export interface PromotionMetadataSnapshot {
  id: string
  metadata: Record<string, any> | null
}

export class PromoPlacementError extends Error {
  statusCode: number

  constructor(message: string, statusCode = 400) {
    super(message)
    this.name = "PromoPlacementError"
    this.statusCode = statusCode
  }
}

const VALID_SLOT_SET = new Set<string>(PROMO_PLACEMENT_SLOTS)

export function emptyPromoPlacementsMap(): PromoPlacementsMap {
  return {
    top_bar: null,
    cart: null,
    checkout: null,
    review_reward: null,
  }
}

export function emptyStorefrontPromoPlacements(): StorefrontPromoPlacements {
  return {
    top_bar: null,
    cart: null,
    checkout: null,
    review_reward: null,
  }
}

export function isManualEligiblePromo(promo: any): boolean {
  if (!promo || typeof promo !== "object") return false
  if (Boolean(promo.is_automatic)) return false
  if (promo.application_method?.target_type === "shipping_methods") return false
  return true
}

export function isPromoExhausted(promo: any): boolean {
  if (promo?.limit === null || promo?.limit === undefined) return false
  const limit = Number(promo.limit)
  if (!Number.isFinite(limit)) return false
  return Number(promo?.used || 0) >= limit
}

export function extractPromoPlacementSlots(promo: any): PromoPlacementSlot[] | null {
  const raw = promo?.metadata?.storefront_placements
  if (!Array.isArray(raw)) return null
  const seen = new Set<PromoPlacementSlot>()
  for (const item of raw) {
    if (typeof item === "string" && VALID_SLOT_SET.has(item)) {
      seen.add(item as PromoPlacementSlot)
    }
  }
  return PROMO_PLACEMENT_SLOTS.filter((slot) => seen.has(slot))
}

export function formatManualPromo(promo: any): FormattedManualPromo {
  const method = promo?.application_method
  const discountType = String(method?.type || "percentage")
  const rawValue = Number(method?.value ?? 10)
  const discountValue = Number.isFinite(rawValue) ? rawValue : 10
  const currencyCode = String(method?.currency_code || "gbp").toLowerCase()
  const currencySymbol =
    currencyCode === "usd" ? "$" : currencyCode === "eur" ? "€" : "£"

  const badgeText =
    discountType === "percentage"
      ? `${discountValue}% Off`
      : `${currencySymbol}${discountValue} Off`

  const saveText =
    discountType === "percentage"
      ? `Save ${discountValue}%`
      : `Save ${currencySymbol}${discountValue}`

  const rawTitle = promo?.metadata?.title
  const title =
    rawTitle && !/institutional research/i.test(String(rawTitle))
      ? String(rawTitle)
      : promo?.code === "RESEARCH10" ||
        /institutional research/i.test(String(rawTitle || ""))
      ? `Customer Discount (${badgeText})`
      : `Promo Code ${promo?.code}`

  const announcement = `Use code ${promo?.code} for ${badgeText} one-time orders`

  return {
    id: String(promo.id),
    code: String(promo.code),
    title,
    is_automatic: false,
    discount_type: discountType,
    discount_value: discountValue,
    currency_code: currencyCode,
    badge_text: badgeText,
    save_text: saveText,
    announcement,
  }
}

export function formatAdminPromoOption(promo: any): AdminPromoPlacementOption {
  const formatted = formatManualPromo(promo)
  const slots = extractPromoPlacementSlots(promo) || []
  const rawLimit = promo?.limit
  const limit =
    rawLimit !== null && rawLimit !== undefined && Number.isFinite(Number(rawLimit))
      ? Number(rawLimit)
      : null

  return {
    id: formatted.id,
    code: formatted.code,
    title: formatted.title,
    status: String(promo?.status || "inactive"),
    used: Number(promo?.used || 0),
    limit,
    exhausted: isPromoExhausted(promo),
    discount_type: formatted.discount_type,
    discount_value: formatted.discount_value,
    currency_code: formatted.currency_code,
    badge_text: formatted.badge_text,
    placements: slots,
  }
}

function sortByUpdatedDesc(promos: any[]): any[] {
  return [...promos].sort((a, b) => {
    const tA = a?.updated_at ? new Date(a.updated_at).getTime() : 0
    const tB = b?.updated_at ? new Date(b.updated_at).getTime() : 0
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tB - tA
    }
    return 0
  })
}

export function extractCurrentPlacements(promos: any[]): PromoPlacementsMap {
  const result = emptyPromoPlacementsMap()
  const eligible = sortByUpdatedDesc((promos || []).filter(isManualEligiblePromo))

  for (const slot of PROMO_PLACEMENT_SLOTS) {
    const owners = eligible.filter((p) => {
      const slots = extractPromoPlacementSlots(p)
      return slots ? slots.includes(slot) : false
    })
    const preferred =
      owners.find((p) => p.status === "active" && !isPromoExhausted(p)) ||
      owners[0] ||
      null
    result[slot] = preferred ? String(preferred.id) : null
  }

  return result
}

function slotArraysEqual(a: PromoPlacementSlot[] | null, b: PromoPlacementSlot[]): boolean {
  if (!a) return false
  if (a.length !== b.length) return false
  return a.every((slot, idx) => slot === b[idx])
}

export function computePlacementMetadataUpdates(
  allPromos: any[],
  desiredPlacements: PromoPlacementsMap
): {
  updates: PromotionMetadataUpdate[]
  previousStates: PromotionMetadataSnapshot[]
  placements: PromoPlacementsMap
} {
  const byId = new Map<string, any>()
  for (const promo of allPromos || []) {
    if (promo?.id) {
      byId.set(String(promo.id), promo)
    }
  }

  const normalizedDesired = emptyPromoPlacementsMap()
  for (const slot of PROMO_PLACEMENT_SLOTS) {
    const promoId = desiredPlacements[slot]
    if (promoId === null || promoId === undefined || promoId === "") {
      normalizedDesired[slot] = null
      continue
    }
    const targetId = String(promoId)
    const found = byId.get(targetId)
    if (!found) {
      throw new PromoPlacementError(
        `Promotion "${targetId}" was not found for placement "${slot}".`,
        404
      )
    }
    if (!isManualEligiblePromo(found)) {
      throw new PromoPlacementError(
        `Promotion "${found.code || targetId}" is not eligible for storefront promo code placements. Only manual non-shipping promotion codes can be assigned.`,
        400
      )
    }
    normalizedDesired[slot] = targetId
  }

  const slotsByPromoId = new Map<string, PromoPlacementSlot[]>()
  for (const slot of PROMO_PLACEMENT_SLOTS) {
    const assignedId = normalizedDesired[slot]
    if (!assignedId) continue
    const list = slotsByPromoId.get(assignedId) || []
    list.push(slot)
    slotsByPromoId.set(assignedId, list)
  }

  const updates: PromotionMetadataUpdate[] = []
  const previousStates: PromotionMetadataSnapshot[] = []

  for (const promo of allPromos || []) {
    if (!isManualEligiblePromo(promo)) continue
    const promoId = String(promo.id)
    const nextSlots = slotsByPromoId.get(promoId) || []
    const existingSlots = extractPromoPlacementSlots(promo)
    const rawExisting = promo?.metadata?.storefront_placements
    const hasCleanArray =
      Array.isArray(rawExisting) &&
      rawExisting.length === nextSlots.length &&
      slotArraysEqual(existingSlots, nextSlots)

    if (hasCleanArray) continue

    const currentMetadata =
      promo?.metadata && typeof promo.metadata === "object"
        ? { ...promo.metadata }
        : {}

    previousStates.push({
      id: promoId,
      metadata:
        promo?.metadata && typeof promo.metadata === "object"
          ? { ...promo.metadata }
          : null,
    })

    updates.push({
      id: promoId,
      metadata: {
        ...currentMetadata,
        storefront_placements: nextSlots,
      },
    })
  }

  return {
    updates,
    previousStates,
    placements: normalizedDesired,
  }
}

export function resolveStorefrontPromoPlacements(manualPromos: any[]): {
  promoPlacements: StorefrontPromoPlacements
  featuredPromo: FormattedManualPromo | null
  hasExplicitConfig: boolean
} {
  const eligible = sortByUpdatedDesc((manualPromos || []).filter(isManualEligiblePromo))
  const hasExplicitConfig = eligible.some((p) =>
    Array.isArray(p?.metadata?.storefront_placements)
  )
  const activePool = eligible.filter(
    (p) => p?.status === "active" && !isPromoExhausted(p)
  )

  const promoPlacements = emptyStorefrontPromoPlacements()

  if (!hasExplicitConfig) {
    const legacyPromo = activePool[0] ? formatManualPromo(activePool[0]) : null
    for (const slot of PROMO_PLACEMENT_SLOTS) {
      promoPlacements[slot] = legacyPromo
    }
    return {
      promoPlacements,
      featuredPromo: legacyPromo,
      hasExplicitConfig: false,
    }
  }

  for (const slot of PROMO_PLACEMENT_SLOTS) {
    const assigned = activePool.find((p) => {
      const slots = extractPromoPlacementSlots(p)
      return slots ? slots.includes(slot) : false
    })
    promoPlacements[slot] = assigned ? formatManualPromo(assigned) : null
  }

  return {
    promoPlacements,
    featuredPromo: promoPlacements.top_bar,
    hasExplicitConfig: true,
  }
}
