"use client"

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react"
import { usePathname } from "next/navigation"
import { getShippingOptionsWithConfig, type ShippingOption, type ShippingRatesConfig } from "@/lib/shipping-options"
import { getBackendUrl, PUBLISHABLE_KEY } from "@/lib/customer-api"
import { fetchCountryOptions, findCountryByName, type CountryOption } from "@/lib/regions"
import { fetchRegionVariantPrices } from "@/lib/region-pricing"

export interface CartItemOption {
  label: string
  value: string
}

export interface AppliedPromotion {
  id: string
  code: string
  title: string
  discountType: "percentage" | "fixed"
  discountValue: number
  discountAmount: number
  currencyCode: string
}

export interface AutoSavingsConfig {
  id: string
  code: string
  isAutomatic: boolean
  discountType: "percentage" | "fixed"
  discountValue: number
  currencyCode: string
  text: string
  fullText: string
  badgeText: string
  saveText: string
}

export const DEFAULT_AUTO_SAVINGS: AutoSavingsConfig = {
  id: "promo_01AUTODISAUTOPEPT",
  code: "AUTODIS",
  isAutomatic: true,
  discountType: "percentage",
  discountValue: 10,
  currencyCode: "gbp",
  text: "10% auto-savings",
  fullText: "Every 28 days · 10% auto-savings",
  badgeText: "10% Off",
  saveText: "Save 10%",
}

export interface FeaturedPromoConfig {
  id: string
  code: string
  title: string
  isAutomatic: boolean
  discountType: "percentage" | "fixed"
  discountValue: number
  currencyCode: string
  badgeText: string
  saveText: string
  announcement: string
}

export interface PromoPlacements {
  top_bar: FeaturedPromoConfig | null
  cart: FeaturedPromoConfig | null
  checkout: FeaturedPromoConfig | null
  review_reward: FeaturedPromoConfig | null
}

export const EMPTY_PROMO_PLACEMENTS: PromoPlacements = {
  top_bar: null,
  cart: null,
  checkout: null,
  review_reward: null,
}

function normalizeFeaturedPromo(raw: any): FeaturedPromoConfig | null {
  if (!raw || typeof raw !== "object" || !raw.code) return null
  return {
    id: String(raw.id || ""),
    code: String(raw.code),
    title: String(raw.title || `Promo Code ${raw.code}`),
    isAutomatic: false,
    discountType:
      raw.discount_type === "fixed" || raw.discountType === "fixed"
        ? "fixed"
        : "percentage",
    discountValue: Number(raw.discount_value ?? raw.discountValue ?? 10),
    currencyCode: String(raw.currency_code || raw.currencyCode || "gbp"),
    badgeText: String(raw.badge_text || raw.badgeText || "10% Off"),
    saveText: String(raw.save_text || raw.saveText || "Save 10%"),
    announcement: String(
      raw.announcement || `Use code ${raw.code} for discount on one-time orders`
    ),
  }
}

export interface FreeShippingConfig {
  enabled: boolean
  threshold: number
  title: string
  code: string
  delivery_method?: string
  has_target_rules?: boolean
  eligible_types?: string[]
  eligible_type_ids?: string[]
  eligible_option_ids?: string[]
}

export const DEFAULT_FREE_SHIPPING: FreeShippingConfig = {
  enabled: true,
  threshold: 150,
  title: "Free Tracked 24 Shipping over £150",
  code: "FREESHIP150",
  delivery_method: "Royal Mail Tracked 24",
  has_target_rules: true,
  eligible_types: ["standard"],
  eligible_type_ids: ["sotype_01M2AQBJF36KA7QFAXD9C4VYWQ"],
  eligible_option_ids: [],
}

/**
 * Checks whether a shipping option is eligible for free delivery based on
 * the Medusa promotion configuration.
 *
 * Rules:
 * 1. Subtotal must meet the promotion threshold.
 * 2. If the promotion in Medusa Admin has NO target rules configured, free shipping
 *    applies to all shipping methods as a fallback.
 * 3. If target rules ARE configured, only matching shipping options are eligible
 *    (matched by shipping option ID, shipping option type ID, or shipping type code).
 */
export function isShippingOptionEligibleForFree(
  option: ShippingOption | null | undefined,
  freeShipping: FreeShippingConfig | null | undefined,
  finalSubtotal: number
): boolean {
  if (!option || !freeShipping || !freeShipping.enabled) return false
  if (finalSubtotal < (freeShipping.threshold || 150)) return false

  // Global Free Shipping: Royal Mail Domestic Tracked and Royal Mail Worldwide Tracked both qualify at £150+ net
  if (/royal\s*mail/i.test(option.name) || (option.code || "").toLowerCase() === "standard") {
    return true
  }

  const hasSpecificRules =
    Boolean(freeShipping.has_target_rules) ||
    Boolean(freeShipping.eligible_types?.length) ||
    Boolean(freeShipping.eligible_type_ids?.length) ||
    Boolean(freeShipping.eligible_option_ids?.length)

  // Fallback: If no target rules are specified, apply free shipping to all methods
  if (!hasSpecificRules) {
    return true
  }

  // 1. Direct match on shipping option ID
  if (freeShipping.eligible_option_ids?.length && freeShipping.eligible_option_ids.includes(option.id)) {
    return true
  }

  // 2. Match on shipping option type ID
  const optTypeId = option.type_id || option.shipping_option_type_id
  if (optTypeId && freeShipping.eligible_type_ids?.length && freeShipping.eligible_type_ids.includes(optTypeId)) {
    return true
  }

  // 3. Match on shipping option type code (e.g. 'standard')
  const optCode = (option.code || "").toLowerCase()
  if (optCode && freeShipping.eligible_types?.length && freeShipping.eligible_types.map((t) => t.toLowerCase()).includes(optCode)) {
    return true
  }

  // 4. Safe fallback for Standard Royal Mail if configured
  if (freeShipping.eligible_types?.includes("standard") && /royal\s*mail/i.test(option.name)) {
    return true
  }

  return false
}


export interface CartItem {
  variantId?: string
  productHandle?: string
  id: string
  title: string
  format: "pen-set" | "refill" | "vial"
  strength: string
  price: number
  quantity: number
  isSubscription: boolean
  subscriptionIntervalDays?: number
  discountPercent?: number
  sku: string
  batch?: string
  image?: string
  options?: CartItemOption[]
}

/**
 * Resolves the dynamic subtitle and included package specifications for any cart item.
 * Unified across Side Panel Cart, Main Cart Page, and Checkout.
 */
export function getItemSubtitle(item: CartItem): string {
  const cartridgeOpt = item.options?.find((o) =>
    o.label.toLowerCase().includes("cartridge")
  )

  if (item.format === "pen-set") {
    return cartridgeOpt?.value
      ? `Included: ${cartridgeOpt.value} • Reusable Pen Kit`
      : "Reusable Precision Pen System • Complete Kit"
  }

  if (item.format === "refill") {
    return item.strength
      ? `${item.strength} • Borosilicate Glass Cartridge`
      : "Pre-filled 1.5 mL Borosilicate Glass Cartridge"
  }

  return item.strength
    ? `${item.strength} • Freeze-Dried Vial`
    : "Vacuum Freeze-Dried Vial"
}

export interface CartConflict {
  existingItem: CartItem
  message: string
  actionLabel: string
  existingType: "one-time" | "subscription"
  candidateType: "one-time" | "subscription"
}

export interface AddItemResult {
  success: boolean
  conflict?: CartConflict
}

export function findCartConflict(
  items: CartItem[],
  candidate: {
    id?: string
    variantId?: string
    productHandle?: string
    format?: string
    sku?: string
    title?: string
    isSubscription: boolean
  }
): CartConflict | null {
  const format = candidate.format
  if (format !== "refill" && format !== "vial") {
    return null
  }

  const existing = items.find((item) => {
    if (item.format !== format) return false
    if (item.isSubscription === candidate.isSubscription) return false

    if (candidate.variantId && item.variantId && candidate.variantId === item.variantId) {
      return true
    }
    if (
      candidate.productHandle &&
      item.productHandle &&
      candidate.productHandle !== "pen-system" &&
      item.productHandle !== "pen-system" &&
      candidate.productHandle === item.productHandle
    ) {
      return true
    }
    if (candidate.sku && item.sku && candidate.sku === item.sku) {
      return true
    }
    if (candidate.title && item.title) {
      const clean = (s: string) =>
        s.toLowerCase().replace(/refill|cartridge|freeze-dried|vial|\s+/g, " ").trim()
      const cTitle = clean(candidate.title)
      const eTitle = clean(item.title)
      if (cTitle && eTitle && (cTitle === eTitle || cTitle.includes(eTitle) || eTitle.includes(cTitle))) {
        return true
      }
    }

    return false
  })

  if (!existing) return null

  const itemNoun = format === "refill" ? "cartridge" : "vial"

  if (candidate.isSubscription) {
    return {
      existingItem: existing,
      existingType: "one-time",
      candidateType: "subscription",
      message: `This ${itemNoun} is already in your basket as a One-Time Purchase. You cannot combine One-Time and Subscription orders for the same product. To subscribe, switch below or remove the one-time item first.`,
      actionLabel: "Switch to 28-Day Subscription",
    }
  } else {
    return {
      existingItem: existing,
      existingType: "subscription",
      candidateType: "one-time",
      message: `This ${itemNoun} is already in your basket as a 28-Day Subscription. You cannot combine Subscription and One-Time orders for the same product. To purchase one-time, switch below or remove the subscription item first.`,
      actionLabel: "Switch to One-Time Purchase",
    }
  }
}

interface CartContextType {

  items: CartItem[]
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => AddItemResult
  checkCartConflict: (candidate: {
    id?: string
    variantId?: string
    productHandle?: string
    format?: string
    sku?: string
    title?: string
    isSubscription: boolean
  }) => CartConflict | null
  switchItemSubscription: (
    existingItem: CartItem,
    newItem: Omit<CartItem, "quantity">,
    quantity?: number
  ) => void
  convertSubscriptionsToOneTime: () => void
  removeItem: (id: string, isSubscription: boolean) => void
  updateQuantity: (id: string, isSubscription: boolean, delta: number) => void
  clearCart: () => void
  clearCartIfUnchanged: (snapshot: string) => void
  isDrawerOpen: boolean
  setIsDrawerOpen: (open: boolean) => void
  itemCount: number
  subtotal: number
  oneTimeSubtotal: number
  subscriptionSubtotal: number
  subscriptionSavings: number
  promoDiscount: number
  totalSavings: number
  finalSubtotal: number
  appliedPromo: AppliedPromotion | null
  applyPromoCode: (code: string) => Promise<{ success: boolean; message?: string }>
  removePromoCode: () => void
  autoSavings: AutoSavingsConfig
  featuredPromo: FeaturedPromoConfig | null
  promoPlacements: PromoPlacements
  freeShipping: FreeShippingConfig
  isFreeShippingUnlocked: boolean
  isOptionEligibleForFree: (option: ShippingOption | null | undefined) => boolean
  shippingCost: number
  total: number
  destination: "UK" | "INTL"
  setDestination: (dest: "UK" | "INTL") => void
  country: string
  setCountry: (country: string) => void
  countryCode: string
  regionId: string | null
  countryOptions: CountryOption[]
  currency: "GBP" | "USD" | "EUR"
  shippingOptions: ShippingOption[]
  shippingOptionId: string | null
  setShippingOptionId: (id: string) => void
  selectedShippingOption: ShippingOption | null
  shippingAvailable: boolean
  shippingReady: boolean
}


const CartContext = createContext<CartContextType | undefined>(undefined)

export const DEFAULT_CART_ITEMS: CartItem[] = []

export function CartProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [items, setItems] = useState<CartItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [idleReady, setIdleReady] = useState(false)
  const [country, setCountry] = useState<string>("United Kingdom")
  const [countryOptions, setCountryOptions] = useState<CountryOption[]>([])
  const [destination, setDestinationState] = useState<"UK" | "INTL">("UK")
  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([])
  const [shippingOptionId, setShippingOptionIdState] = useState<string | null>(null)
  const [shippingLoaded, setShippingLoaded] = useState(false)
  const [shippingRatesConfig, setShippingRatesConfig] = useState<ShippingRatesConfig>({
    pen_set_uk_minor: 495,
    pen_set_intl_minor: 1800,
    refill_uk_minor: 395,
    refill_intl_minor: 1000,
    vial_uk_minor: 395,
    vial_intl_minor: 1000,
  })
  const [subscriptionFirstOrderFree, setSubscriptionFirstOrderFree] = useState<boolean>(true)
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromotion | null>(null)
  const [autoSavings, setAutoSavings] = useState<AutoSavingsConfig>(DEFAULT_AUTO_SAVINGS)
  const [featuredPromo, setFeaturedPromo] = useState<FeaturedPromoConfig | null>(null)
  const [promoPlacements, setPromoPlacements] = useState<PromoPlacements>(EMPTY_PROMO_PLACEMENTS)
  const [freeShipping, setFreeShipping] = useState<FreeShippingConfig>(DEFAULT_FREE_SHIPPING)

  const setDestination = (dest: "UK" | "INTL") => {
    setDestinationState(dest)
    if (dest === "UK") {
      const gb = countryOptions.find((option) => option.code === "GB")
      setCountry(gb?.name || "United Kingdom")
    } else if (country === "United Kingdom") {
      const intl = countryOptions.find((option) => option.code !== "GB")
      if (intl) setCountry(intl.name)
    }
  }

  const handleSetCountry = useCallback((newCountry: string) => {
    setCountry(newCountry)
    const selected = findCountryByName(countryOptions, newCountry)
    setDestinationState(selected?.code === "GB" || newCountry === "United Kingdom" ? "UK" : "INTL")
  }, [countryOptions])

  const shouldLoadCartMetadataImmediately = Boolean(
    isDrawerOpen || pathname?.startsWith("/checkout") || pathname?.startsWith("/cart")
  )
  const cartMetaReady = shouldLoadCartMetadataImmediately || idleReady

  useEffect(() => {
    if (cartMetaReady) return

    let idleId: number | null = null
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    const markReady = () => setIdleReady(true)

    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(markReady, { timeout: 1500 })
    } else {
      timeoutId = setTimeout(markReady, 1200)
    }

    return () => {
      if (idleId !== null && typeof window !== "undefined" && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId)
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId)
      }
    }
  }, [cartMetaReady])

  useEffect(() => {
    if (!cartMetaReady) return
    let cancelled = false
    fetchCountryOptions()
      .then((options) => {
        if (cancelled) return
        setCountryOptions(options)
        setCountry((current) => {
          if (options.length === 0 || options.some((option) => option.name === current)) return current
          const gb = options.find((option) => option.code === "GB")
          return (gb || options[0]).name
        })
      })
      .catch((err) => {
        console.warn("[PEPTECH REGIONS] Unable to load Medusa regions for country selection:", err)
      })
    return () => {
      cancelled = true
    }
  }, [cartMetaReady])

  // Load from local storage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("peptech_cart")
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setItems(parsed)
        }
      }
      const savedPromo = localStorage.getItem("peptech_applied_promo")
      if (savedPromo) {
        setAppliedPromo(JSON.parse(savedPromo))
      }
      const savedAutoSavings = localStorage.getItem("peptech_auto_savings")
      if (savedAutoSavings) {
        const parsedAuto = JSON.parse(savedAutoSavings)
        if (parsedAuto && parsedAuto.text) {
          setAutoSavings(parsedAuto)
        }
      }
      const savedFeatured = localStorage.getItem("peptech_featured_promo")
      let hydratedFeatured: FeaturedPromoConfig | null = null
      if (savedFeatured) {
        hydratedFeatured = normalizeFeaturedPromo(JSON.parse(savedFeatured))
        if (hydratedFeatured) {
          setFeaturedPromo(hydratedFeatured)
        }
      }
      const savedPlacements = localStorage.getItem("peptech_promo_placements")
      if (savedPlacements) {
        const parsedPlacements = JSON.parse(savedPlacements)
        if (parsedPlacements && typeof parsedPlacements === "object") {
          setPromoPlacements({
            top_bar: normalizeFeaturedPromo(parsedPlacements.top_bar),
            cart: normalizeFeaturedPromo(parsedPlacements.cart),
            checkout: normalizeFeaturedPromo(parsedPlacements.checkout),
            review_reward: normalizeFeaturedPromo(parsedPlacements.review_reward),
          })
        }
      } else if (hydratedFeatured) {
        setPromoPlacements({
          top_bar: hydratedFeatured,
          cart: hydratedFeatured,
          checkout: hydratedFeatured,
          review_reward: hydratedFeatured,
        })
      }
      const savedFreeShipping = localStorage.getItem("peptech_free_shipping")
      if (savedFreeShipping) {
        const parsedFree = JSON.parse(savedFreeShipping)
        if (parsedFree && parsedFree.threshold !== undefined) {
          setFreeShipping(parsedFree)
        }
      }
    } catch {
      // ignore
    }
    setLoaded(true)
  }, [])

  // Fetch dynamic automatic and manual promotions from backend after idle/cart interaction
  useEffect(() => {
    if (!cartMetaReady) return
    let cancelled = false
    const fetchPromotions = async () => {
      try {
        const base = getBackendUrl()
        const pubKey = PUBLISHABLE_KEY
        const headers: Record<string, string> = {}
        if (pubKey) {
          headers["x-publishable-api-key"] = pubKey
        }

        let res: Response | null = null
        try {
          res = await fetch(`${base}/store/custom/promotions/active`, { headers })
        } catch (directErr) {
          if (base) {
            try {
              res = await fetch("/store/custom/promotions/active", { headers })
            } catch {
              try {
                res = await fetch(`${base}/store/custom/promotions/auto-savings`, { headers })
              } catch {}
            }
          }
        }

        if (res && res.ok && !cancelled) {
          const data = await res.json()
          if (data?.success && data?.auto_savings) {
            const freshAuto: AutoSavingsConfig = {
              id: data.auto_savings.id || "promo_default",
              code: data.auto_savings.code || "AUTODIS",
              isAutomatic: Boolean(data.auto_savings.is_automatic),
              discountType: data.auto_savings.discount_type || "percentage",
              discountValue: Number(data.auto_savings.discount_value || 10),
              currencyCode: data.auto_savings.currency_code || "gbp",
              text: data.auto_savings.text || "10% auto-savings",
              fullText: data.auto_savings.full_text || "Every 28 days · 10% auto-savings",
              badgeText: data.auto_savings.badge_text || "10% Off",
              saveText: data.auto_savings.save_text || "Save 10%",
            }
            setAutoSavings(freshAuto)
            try {
              localStorage.setItem("peptech_auto_savings", JSON.stringify(freshAuto))
            } catch {}
          }

          if (data?.success && data?.promo_placements && typeof data.promo_placements === "object") {
            const freshPlacements: PromoPlacements = {
              top_bar: normalizeFeaturedPromo(data.promo_placements.top_bar),
              cart: normalizeFeaturedPromo(data.promo_placements.cart),
              checkout: normalizeFeaturedPromo(data.promo_placements.checkout),
              review_reward: normalizeFeaturedPromo(data.promo_placements.review_reward),
            }
            setPromoPlacements(freshPlacements)
            setFeaturedPromo(freshPlacements.top_bar)
            try {
              localStorage.setItem("peptech_promo_placements", JSON.stringify(freshPlacements))
              if (freshPlacements.top_bar) {
                localStorage.setItem("peptech_featured_promo", JSON.stringify(freshPlacements.top_bar))
              } else {
                localStorage.removeItem("peptech_featured_promo")
              }
            } catch {}
          } else if (data?.success && data?.featured_promo) {
            const freshFeatured = normalizeFeaturedPromo(data.featured_promo)
            setFeaturedPromo(freshFeatured)
            const legacyPlacements: PromoPlacements = {
              top_bar: freshFeatured,
              cart: freshFeatured,
              checkout: freshFeatured,
              review_reward: freshFeatured,
            }
            setPromoPlacements(legacyPlacements)
            try {
              if (freshFeatured) {
                localStorage.setItem("peptech_featured_promo", JSON.stringify(freshFeatured))
                localStorage.setItem("peptech_promo_placements", JSON.stringify(legacyPlacements))
              }
            } catch {}
          } else if (data?.success && data?.featured_promo === null) {
            setFeaturedPromo(null)
            setPromoPlacements(EMPTY_PROMO_PLACEMENTS)
            try {
              localStorage.removeItem("peptech_featured_promo")
              localStorage.removeItem("peptech_promo_placements")
            } catch {}
          }

          if (data?.success && data?.free_shipping) {
            const freshFreeShipping: FreeShippingConfig = {
              enabled: Boolean(data.free_shipping.enabled),
              threshold: Number(data.free_shipping.threshold || 150),
              title: data.free_shipping.title || "Free Tracked 24 Shipping",
              code: data.free_shipping.code || "FREESHIP150",
              delivery_method: data.free_shipping.delivery_method || "Royal Mail Tracked 24",
              has_target_rules: data.free_shipping.has_target_rules,
              eligible_types: data.free_shipping.eligible_types || [],
              eligible_type_ids: data.free_shipping.eligible_type_ids || [],
              eligible_option_ids: data.free_shipping.eligible_option_ids || [],
            }
            setFreeShipping(freshFreeShipping)
            try {
              localStorage.setItem("peptech_free_shipping", JSON.stringify(freshFreeShipping))
            } catch {}
          }

        }
      } catch {
        // Keep existing configurations on fetch failure
      }
    }

    fetchPromotions()
    return () => {
      cancelled = true
    }
  }, [cartMetaReady])

  // Save to local storage
  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem("peptech_cart", JSON.stringify(items))
    } catch {
      // ignore
    }
  }, [items, loaded])

  // Clear manual promo when the user empties a non-empty cart, while still letting
  // visitors click 'Apply Code →' in the header before adding their first item.
  const hadItemsRef = useRef(false)
  useEffect(() => {
    if (!loaded) return
    if (items.length > 0) {
      hadItemsRef.current = true
      return
    }
    if (hadItemsRef.current && appliedPromo) {
      hadItemsRef.current = false
      setAppliedPromo(null)
      try {
        localStorage.removeItem("peptech_applied_promo")
      } catch {}
    } else {
      hadItemsRef.current = false
    }
  }, [loaded, items.length, appliedPromo])

  const resolvedShippingCountryCode = (
    findCountryByName(countryOptions, country)?.code || "GB"
  ).toLowerCase()

  // Resolve the shipping options Medusa serves for the chosen destination.
  useEffect(() => {
    if (!loaded || !cartMetaReady) return
    let cancelled = false
    setShippingLoaded(false)
    getShippingOptionsWithConfig(resolvedShippingCountryCode).then((res) => {
      if (cancelled) return
      setShippingOptions(res.options)
      if (res.shipping_rates) setShippingRatesConfig(res.shipping_rates)
      if (res.subscription_first_order_free !== undefined) {
        setSubscriptionFirstOrderFree(res.subscription_first_order_free)
      }
      setShippingOptionIdState((current) =>
        current && res.options.some((option) => option.id === current)
          ? current
          : res.options[0]?.id || null
      )
      setShippingLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [resolvedShippingCountryCode, loaded, cartMetaReady])

  const selectedCountry = findCountryByName(countryOptions, country)
  const countryCode = selectedCountry?.code || "GB"
  const regionId = selectedCountry?.regionId || null
  const currency = (selectedCountry?.currencyCode || "GBP") as "GBP" | "USD" | "EUR"
  const itemPricingKey = items.map((item) => `${item.variantId || item.id}:${item.isSubscription ? "sub" : "once"}`).join("|")

  useEffect(() => {
    if (!loaded || !regionId || items.length === 0) return

    let cancelled = false
    fetchRegionVariantPrices(regionId, currency)
      .then((pricesByVariant) => {
        if (cancelled || pricesByVariant.size === 0) return
        setItems((current) =>
          current.map((item) => {
            const basePrice = item.variantId ? pricesByVariant.get(item.variantId) : undefined
            if (typeof basePrice !== "number") return item

            const nextPrice = item.isSubscription
              ? Number((basePrice * (1 - (item.discountPercent || 10) / 100)).toFixed(2))
              : basePrice

            return item.price === nextPrice ? item : { ...item, price: nextPrice }
          })
        )
      })
      .catch((err) => {
        console.warn("[PEPTECH PRICING] Unable to sync Medusa region prices:", err)
      })

    return () => {
      cancelled = true
    }
  }, [regionId, currency, loaded, itemPricingKey])

  const setShippingOptionId = (id: string) => {
    setShippingOptionIdState(id)
  }

  const checkCartConflict = useCallback(
    (candidate: {
      id?: string
      variantId?: string
      productHandle?: string
      format?: string
      sku?: string
      title?: string
      isSubscription: boolean
    }) => {
      return findCartConflict(items, candidate)
    },
    [items]
  )

  const addItem = (itemData: Omit<CartItem, "quantity">, quantity = 1): AddItemResult => {
    const conflict = findCartConflict(items, itemData)
    if (conflict) {
      return { success: false, conflict }
    }

    setItems((prev) => {
      const existingIndex = prev.findIndex(
        (i) => i.id === itemData.id && i.isSubscription === itemData.isSubscription
      )
      if (existingIndex > -1) {
        const next = [...prev]
        next[existingIndex].quantity += quantity
        return next
      }
      return [...prev, { ...itemData, quantity }]
    })
    setIsDrawerOpen(true)
    return { success: true }
  }

  const switchItemSubscription = (
    existingItem: CartItem,
    newItem: Omit<CartItem, "quantity">,
    quantity = 1
  ) => {
    setItems((prev) => {
      const filtered = prev.filter(
        (i) => !(i.id === existingItem.id && i.isSubscription === existingItem.isSubscription)
      )
      const existingNewIndex = filtered.findIndex(
        (i) => i.id === newItem.id && i.isSubscription === newItem.isSubscription
      )
      if (existingNewIndex > -1) {
        const next = [...filtered]
        next[existingNewIndex].quantity += quantity
        return next
      }
      return [...filtered, { ...newItem, quantity }]
    })
    setIsDrawerOpen(true)
  }

  const convertSubscriptionsToOneTime = () => {
    setItems((prev) => {
      const next: CartItem[] = []
      for (const item of prev) {
        if (!item.isSubscription) {
          const existing = next.find((x) => x.id === item.id && !x.isSubscription)
          if (existing) {
            existing.quantity += item.quantity
          } else {
            next.push({ ...item })
          }
          continue
        }

        const discountPct =
          item.discountPercent ||
          (autoSavings.discountType === "percentage" ? autoSavings.discountValue : 10)
        const restoredPrice =
          discountPct > 0 && discountPct < 100
            ? Number((item.price / (1 - discountPct / 100)).toFixed(2))
            : item.price
        const convertedId = item.id.replace(/-subscription\b/i, "-one-time")
        const updatedOptions = item.options?.map((opt) =>
          opt.label?.toLowerCase() === "purchase type"
            ? { ...opt, value: "One-Time Order" }
            : opt
        )
        const convertedItem: CartItem = {
          ...item,
          id: convertedId,
          price: restoredPrice,
          isSubscription: false,
          subscriptionIntervalDays: undefined,
          ...(updatedOptions ? { options: updatedOptions } : {}),
        }

        const existing = next.find(
          (x) =>
            !x.isSubscription &&
            (x.id === convertedItem.id ||
              (x.variantId && convertedItem.variantId && x.variantId === convertedItem.variantId))
        )
        if (existing) {
          existing.quantity += convertedItem.quantity
        } else {
          next.push(convertedItem)
        }
      }
      return next
    })
  }

  const removeItem = (id: string, isSubscription: boolean) => {
    setItems((prev) => prev.filter((i) => !(i.id === id && i.isSubscription === isSubscription)))
  }

  const updateQuantity = (id: string, isSubscription: boolean, delta: number) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.id === id && i.isSubscription === isSubscription) {
          const nextQty = Math.max(1, i.quantity + delta)
          return { ...i, quantity: nextQty }
        }
        return i
      })
    )
  }

  const clearCart = () => {
    setItems([])
    setAppliedPromo(null)
    try {
      localStorage.removeItem("peptech_cart")
      localStorage.removeItem("peptech_applied_promo")
    } catch {}
  }

  const clearCartIfUnchanged = (snapshot: string) => {
    setItems((current) => {
      // Preserve additions/changes from another tab or a later basket revision.
      if (JSON.stringify(current) !== snapshot || localStorage.getItem("peptech_cart") !== snapshot) return current
      localStorage.removeItem("peptech_cart")
      localStorage.removeItem("peptech_applied_promo")
      setAppliedPromo(null)
      return []
    })
  }

  const itemCount = items.reduce((acc, i) => acc + i.quantity, 0)
  const subtotal = items.reduce((acc, i) => acc + i.price * i.quantity, 0)

  // Explicit separation: One-time items vs Subscription items
  const oneTimeSubtotal = items
    .filter((i) => !i.isSubscription)
    .reduce((acc, i) => acc + i.price * i.quantity, 0)

  const subscriptionSubtotal = items
    .filter((i) => i.isSubscription)
    .reduce((acc, i) => acc + i.price * i.quantity, 0)

  // Compute exact Subscribe & Save automatic discount amount from base catalog price
  const subscriptionSavings = items
    .filter((i) => i.isSubscription)
    .reduce((acc, i) => {
      const discountPct = i.discountPercent || (autoSavings.discountType === "percentage" ? autoSavings.discountValue : 10)
      if (discountPct > 0 && discountPct < 100) {
        const fullPrice = i.price / (1 - discountPct / 100)
        return acc + (fullPrice - i.price) * i.quantity
      }
      return acc
    }, 0)

  // Calculate promotional discount strictly applied to one-time purchase items
  const promoDiscount = React.useMemo(() => {
    if (!appliedPromo) return 0
    if (oneTimeSubtotal <= 0) return 0

    if (appliedPromo.discountType === "percentage") {
      return Number(((oneTimeSubtotal * appliedPromo.discountValue) / 100).toFixed(2))
    }
    if (appliedPromo.discountType === "fixed") {
      return Math.min(appliedPromo.discountValue, oneTimeSubtotal)
    }
    return 0
  }, [oneTimeSubtotal, appliedPromo])

  const totalSavings = Number((subscriptionSavings + promoDiscount).toFixed(2))
  const finalSubtotal = Math.max(0, subtotal - promoDiscount)

  const applyPromoCode = async (code: string): Promise<{ success: boolean; message?: string }> => {
    if (!code || !code.trim()) {
      return { success: false, message: "Please enter a promotional code." }
    }
    const pubKey = PUBLISHABLE_KEY
    const payload = JSON.stringify({
      code: code.trim(),
      subtotal,
      one_time_subtotal: oneTimeSubtotal,
      has_subscription_items: items.some((i) => i.isSubscription),
      currency_code: "gbp",
    })

    const requestPromo = async (endpoint: string) => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      }
      if (pubKey) {
        headers["x-publishable-api-key"] = pubKey
      }
      return await fetch(endpoint, {
        method: "POST",
        headers,
        body: payload,
      })
    }

    try {
      const base = getBackendUrl()
      let res: Response
      try {
        res = await requestPromo(`${base}/store/custom/promotions/validate`)
      } catch (directErr) {
        // If direct cross-origin fetch encountered a network or CORS issue, fall back to same-origin proxy
        if (base) {
          console.warn("[PEPTECH PROMO] Direct fetch failed, trying same-origin proxy:", directErr)
          res = await requestPromo("/store/custom/promotions/validate")
        } else {
          throw directErr
        }
      }

      const data = await res.json()
      if (!res.ok || !data.valid) {
        return { success: false, message: data.message || "Invalid promotional code." }
      }
      const promo: AppliedPromotion = {
        id: data.promotion.id,
        code: data.promotion.code,
        title: data.promotion.title,
        discountType: data.promotion.discount_type,
        discountValue: data.promotion.discount_value,
        discountAmount: data.promotion.discount_amount,
        currencyCode: data.promotion.currency_code,
      }
      setAppliedPromo(promo)
      try {
        localStorage.setItem("peptech_applied_promo", JSON.stringify(promo))
      } catch {}
      return { success: true }
    } catch (err: any) {
      return { success: false, message: err.message || "Failed to connect to promo verification service." }
    }
  }

  const removePromoCode = () => {
    setAppliedPromo(null)
    try {
      localStorage.removeItem("peptech_applied_promo")
    } catch {}
  }

function getItemFormat(item: CartItem): "pen_set" | "refill" | "vial" {
  const candidate = String(
    item.format ||
    item.productHandle ||
    item.title ||
    ""
  ).toLowerCase()

  if (
    candidate.includes("pen") ||
    candidate.includes("device") ||
    candidate.includes("starter-set") ||
    candidate.includes("complete-pen")
  ) {
    return "pen_set"
  }
  if (candidate.includes("cartridge") || candidate.includes("refill")) {
    return "refill"
  }
  return "vial"
}

  // Authoritative rates come from Medusa; an empty list means no option is
  // configured for this destination and checkout will refuse to price it.
  const isUk = (countryCode || "gb").toLowerCase() === "gb"
  const isPureSubscription = items.length > 0 && items.every((i) => Boolean(i.isSubscription))
  const isSubscriptionFree = isPureSubscription && subscriptionFirstOrderFree

  const isFreeShippingUnlocked = (freeShipping?.enabled && finalSubtotal >= (freeShipping?.threshold || 150)) || isSubscriptionFree
  const isOptionEligibleForFree = (opt: ShippingOption | null | undefined) =>
    isSubscriptionFree || isShippingOptionEligibleForFree(opt, freeShipping, finalSubtotal)

  let dynamicRateMinor = isUk
    ? (shippingRatesConfig.pen_set_uk_minor ?? 495)
    : (shippingRatesConfig.pen_set_intl_minor ?? 1800)

  if (items.length > 0) {
    const hasPenSet = items.some((item) => getItemFormat(item) === "pen_set")
    const hasRefill = items.some((item) => getItemFormat(item) === "refill")

    if (hasPenSet) {
      dynamicRateMinor = isUk
        ? (shippingRatesConfig.pen_set_uk_minor ?? 495)
        : (shippingRatesConfig.pen_set_intl_minor ?? 1800)
    } else if (hasRefill) {
      dynamicRateMinor = isUk
        ? (shippingRatesConfig.refill_uk_minor ?? 395)
        : (shippingRatesConfig.refill_intl_minor ?? 1000)
    } else {
      dynamicRateMinor = isUk
        ? (shippingRatesConfig.vial_uk_minor ?? 395)
        : (shippingRatesConfig.vial_intl_minor ?? 1000)
    }
  }

  const dynamicRate = dynamicRateMinor / 100

  const adjustedShippingOptions: ShippingOption[] = shippingOptions.map((opt) => ({
    ...opt,
    amount: dynamicRate,
  }))

  const selectedShippingOption = adjustedShippingOptions.find((option) => option.id === shippingOptionId) || null
  const shippingAvailable = shippingLoaded && adjustedShippingOptions.length > 0

  const selectedIsFree = isOptionEligibleForFree(selectedShippingOption)
  const shippingCost = items.length > 0 && selectedShippingOption
    ? (selectedIsFree ? 0 : selectedShippingOption.amount)
    : 0
  const total = finalSubtotal + shippingCost

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        checkCartConflict,
        switchItemSubscription,
        convertSubscriptionsToOneTime,
        removeItem,
        updateQuantity,
        clearCart,
        clearCartIfUnchanged,
        isDrawerOpen,
        setIsDrawerOpen,
        itemCount,
        subtotal,
        oneTimeSubtotal,
        subscriptionSubtotal,
        subscriptionSavings,
        promoDiscount,
        totalSavings,
        finalSubtotal,
        appliedPromo,
        applyPromoCode,
        removePromoCode,
        autoSavings,
        featuredPromo,
        promoPlacements,
        freeShipping,
        isFreeShippingUnlocked,
        isOptionEligibleForFree,
        shippingCost,
        total,
        destination,
        setDestination,
        country,
        setCountry: handleSetCountry,
        countryCode,
        regionId,
        countryOptions,
        currency,
        shippingOptions: adjustedShippingOptions,
        shippingOptionId,
        setShippingOptionId,
        selectedShippingOption,
        shippingAvailable,
        shippingReady: shippingLoaded,
      }}
    >
      {children}
    </CartContext.Provider>
  )

}

export function useCart() {
  const context = useContext(CartContext)
  if (!context) throw new Error("useCart must be used within a CartProvider")
  return context
}
