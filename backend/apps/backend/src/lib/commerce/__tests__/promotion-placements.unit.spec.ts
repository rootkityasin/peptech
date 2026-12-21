import {
  PromoPlacementError,
  computePlacementMetadataUpdates,
  extractCurrentPlacements,
  resolveStorefrontPromoPlacements,
} from "../promotion-placements"

function makePromo(overrides: Record<string, any> = {}) {
  return {
    id: overrides.id || "promo_1",
    code: overrides.code || "PEP10",
    status: overrides.status || "active",
    is_automatic: overrides.is_automatic ?? false,
    limit: overrides.limit ?? null,
    used: overrides.used ?? 0,
    updated_at: overrides.updated_at || "2026-12-20T10:00:00.000Z",
    metadata: overrides.metadata ?? null,
    application_method: overrides.application_method || {
      type: "percentage",
      value: 10,
      target_type: "items",
      currency_code: "gbp",
    },
  }
}

describe("promotion-placements", () => {
  const freeship = makePromo({
    id: "promo_freeship",
    code: "FREESHIP150",
    is_automatic: true,
    application_method: {
      type: "percentage",
      value: 100,
      target_type: "shipping_methods",
      currency_code: "gbp",
    },
  })

  const manualShipping = makePromo({
    id: "promo_manual_ship",
    code: "SHIPFREE",
    is_automatic: false,
    application_method: {
      type: "percentage",
      value: 100,
      target_type: "shipping_methods",
      currency_code: "gbp",
    },
  })

  const pep50 = makePromo({
    id: "promo_pep50",
    code: "PEP50",
    updated_at: "2026-12-20T12:00:00.000Z",
    metadata: { campaign: "launch", note: "keep-me" },
    application_method: {
      type: "percentage",
      value: 50,
      target_type: "items",
      currency_code: "gbp",
    },
  })

  const reta25 = makePromo({
    id: "promo_reta25",
    code: "RETA25",
    updated_at: "2026-12-20T11:00:00.000Z",
    metadata: { storefront_placements: ["top_bar", "cart"] },
    application_method: {
      type: "fixed",
      value: 25,
      target_type: "items",
      currency_code: "gbp",
    },
  })

  const pep10 = makePromo({
    id: "promo_pep10",
    code: "PEP10",
    updated_at: "2026-12-20T09:00:00.000Z",
    metadata: { storefront_placements: ["checkout", "review_reward"] },
    application_method: {
      type: "percentage",
      value: 10,
      target_type: "items",
      currency_code: "gbp",
    },
  })

  describe("computePlacementMetadataUpdates", () => {
    it("assigns slots across manual promos, clears previous owners, and preserves metadata", () => {
      const { updates, previousStates, placements } =
        computePlacementMetadataUpdates([freeship, manualShipping, pep50, reta25, pep10], {
          top_bar: "promo_pep50",
          cart: "promo_pep50",
          checkout: null,
          review_reward: "promo_pep10",
        })

      expect(placements).toEqual({
        top_bar: "promo_pep50",
        cart: "promo_pep50",
        checkout: null,
        review_reward: "promo_pep10",
      })

      const updateById = new Map(updates.map((u) => [u.id, u.metadata]))
      expect(updateById.get("promo_pep50")).toEqual({
        campaign: "launch",
        note: "keep-me",
        storefront_placements: ["top_bar", "cart"],
      })
      expect(updateById.get("promo_reta25")).toEqual({
        storefront_placements: [],
      })
      expect(updateById.get("promo_pep10")).toEqual({
        storefront_placements: ["review_reward"],
      })
      expect(updateById.has("promo_freeship")).toBe(false)
      expect(updateById.has("promo_manual_ship")).toBe(false)

      const prevById = new Map(previousStates.map((p) => [p.id, p.metadata]))
      expect(prevById.get("promo_pep50")).toEqual({
        campaign: "launch",
        note: "keep-me",
      })
      expect(prevById.get("promo_reta25")).toEqual({
        storefront_placements: ["top_bar", "cart"],
      })
    })

    it("writes empty storefront_placements arrays when all slots are cleared to None", () => {
      const { updates } = computePlacementMetadataUpdates(
        [
          makePromo({ id: "p1", code: "PEP50", metadata: null }),
          makePromo({ id: "p2", code: "PEP10", metadata: { storefront_placements: ["top_bar"] } }),
        ],
        {
          top_bar: null,
          cart: null,
          checkout: null,
          review_reward: null,
        }
      )

      expect(updates).toEqual([
        { id: "p1", metadata: { storefront_placements: [] } },
        { id: "p2", metadata: { storefront_placements: [] } },
      ])
    })

    it("rejects automatic promotions like FREESHIP150", () => {
      expect(() =>
        computePlacementMetadataUpdates([freeship, pep50], {
          top_bar: "promo_freeship",
          cart: null,
          checkout: null,
          review_reward: null,
        })
      ).toThrow(PromoPlacementError)
    })

    it("rejects manual shipping-method promotions", () => {
      expect(() =>
        computePlacementMetadataUpdates([manualShipping, pep50], {
          top_bar: null,
          cart: "promo_manual_ship",
          checkout: null,
          review_reward: null,
        })
      ).toThrow(PromoPlacementError)
    })

    it("rejects unknown promotion IDs with 404 statusCode", () => {
      let caught: any = null
      try {
        computePlacementMetadataUpdates([pep50], {
          top_bar: "promo_missing",
          cart: null,
          checkout: null,
          review_reward: null,
        })
      } catch (err: any) {
        caught = err
      }
      expect(caught).toBeInstanceOf(PromoPlacementError)
      expect(caught?.statusCode).toBe(404)
    })
  })

  describe("resolveStorefrontPromoPlacements", () => {
    it("resolves explicit per-slot placements and hides unassigned slots", () => {
      const { promoPlacements, featuredPromo, hasExplicitConfig } =
        resolveStorefrontPromoPlacements([
          makePromo({
            id: "promo_pep50",
            code: "PEP50",
            metadata: { storefront_placements: ["top_bar"] },
            application_method: { type: "percentage", value: 50, target_type: "items", currency_code: "gbp" },
          }),
          makePromo({
            id: "promo_reta25",
            code: "RETA25",
            metadata: { storefront_placements: [] },
            application_method: { type: "fixed", value: 25, target_type: "items", currency_code: "gbp" },
          }),
          makePromo({
            id: "promo_pep10",
            code: "PEP10",
            metadata: { storefront_placements: ["review_reward"] },
            application_method: { type: "percentage", value: 10, target_type: "items", currency_code: "gbp" },
          }),
        ])

      expect(hasExplicitConfig).toBe(true)
      expect(promoPlacements.top_bar?.code).toBe("PEP50")
      expect(promoPlacements.top_bar?.badge_text).toBe("50% Off")
      expect(featuredPromo?.code).toBe("PEP50")
      expect(promoPlacements.cart).toBeNull()
      expect(promoPlacements.checkout).toBeNull()
      expect(promoPlacements.review_reward?.code).toBe("PEP10")
    })

    it("returns null for disabled assigned promo even when it is the only promo with placement metadata", () => {
      const { promoPlacements, featuredPromo, hasExplicitConfig } =
        resolveStorefrontPromoPlacements([
          makePromo({
            id: "promo_pep50",
            code: "PEP50",
            status: "inactive",
            metadata: { storefront_placements: ["top_bar"] },
          }),
          makePromo({
            id: "promo_reta25",
            code: "RETA25",
            status: "active",
            metadata: null,
          }),
        ])

      expect(hasExplicitConfig).toBe(true)
      expect(promoPlacements.top_bar).toBeNull()
      expect(promoPlacements.cart).toBeNull()
      expect(promoPlacements.checkout).toBeNull()
      expect(promoPlacements.review_reward).toBeNull()
      expect(featuredPromo).toBeNull()
    })

    it("returns null for exhausted assigned promo", () => {
      const { promoPlacements, featuredPromo } = resolveStorefrontPromoPlacements([
        makePromo({
          id: "promo_pep50",
          code: "PEP50",
          limit: 5,
          used: 5,
          metadata: { storefront_placements: ["top_bar", "cart"] },
        }),
        makePromo({
          id: "promo_pep10",
          code: "PEP10",
          metadata: { storefront_placements: ["review_reward"] },
        }),
      ])

      expect(promoPlacements.top_bar).toBeNull()
      expect(promoPlacements.cart).toBeNull()
      expect(featuredPromo).toBeNull()
      expect(promoPlacements.review_reward?.code).toBe("PEP10")
    })

    it("falls back to most recently updated active non-exhausted promo when unconfigured", () => {
      const { promoPlacements, featuredPromo, hasExplicitConfig } =
        resolveStorefrontPromoPlacements([
          makePromo({
            id: "promo_old",
            code: "PEP10",
            updated_at: "2026-12-19T10:00:00.000Z",
            metadata: null,
          }),
          makePromo({
            id: "promo_exhausted",
            code: "EXHAUSTED",
            limit: 1,
            used: 1,
            updated_at: "2026-12-20T15:00:00.000Z",
            metadata: null,
          }),
          makePromo({
            id: "promo_latest",
            code: "RETA25",
            updated_at: "2026-12-20T12:00:00.000Z",
            metadata: null,
          }),
          freeship,
        ])

      expect(hasExplicitConfig).toBe(false)
      expect(featuredPromo?.code).toBe("RETA25")
      expect(promoPlacements.top_bar?.code).toBe("RETA25")
      expect(promoPlacements.cart?.code).toBe("RETA25")
      expect(promoPlacements.checkout?.code).toBe("RETA25")
      expect(promoPlacements.review_reward?.code).toBe("RETA25")
    })

    it("returns null across all slots when no active manual promos exist (no RESEARCH10 leak)", () => {
      const { promoPlacements, featuredPromo } = resolveStorefrontPromoPlacements([
        makePromo({ id: "p1", code: "PEP50", status: "inactive" }),
        freeship,
      ])

      expect(featuredPromo).toBeNull()
      expect(promoPlacements).toEqual({
        top_bar: null,
        cart: null,
        checkout: null,
        review_reward: null,
      })
    })
  })

  describe("extractCurrentPlacements", () => {
    it("prefers active non-exhausted promo when duplicate slot metadata exists", () => {
      const placements = extractCurrentPlacements([
        makePromo({
          id: "inactive_owner",
          code: "OLD",
          status: "inactive",
          updated_at: "2026-12-20T12:00:00.000Z",
          metadata: { storefront_placements: ["top_bar"] },
        }),
        makePromo({
          id: "active_owner",
          code: "NEW",
          status: "active",
          updated_at: "2026-12-20T10:00:00.000Z",
          metadata: { storefront_placements: ["top_bar"] },
        }),
      ])

      expect(placements.top_bar).toBe("active_owner")
    })
  })
})
