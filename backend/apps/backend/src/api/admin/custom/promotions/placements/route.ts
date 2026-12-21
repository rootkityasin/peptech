import type {
  AuthenticatedMedusaRequest,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { operator } from "../../../../../lib/commerce/http"
import {
  PromoPlacementError,
  extractCurrentPlacements,
  formatAdminPromoOption,
  isManualEligiblePromo,
} from "../../../../../lib/commerce/promotion-placements"
import { setPromotionPlacementsWorkflow } from "../../../../../workflows/set-promotion-placements"

export const SetPromotionPlacementsSchema = z.object({
  placements: z.object({
    top_bar: z.string().min(1).nullable(),
    cart: z.string().min(1).nullable(),
    checkout: z.string().min(1).nullable(),
    review_reward: z.string().min(1).nullable(),
  }),
})

export type SetPromotionPlacementsBody = z.infer<typeof SetPromotionPlacementsSchema>

// GET /admin/custom/promotions/placements
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const query =
      req.scope.resolve(ContainerRegistrationKeys.QUERY) ||
      req.scope.resolve("query")

    const { data: promotions = [] } = await query.graph({
      entity: "promotion",
      fields: [
        "id",
        "code",
        "type",
        "status",
        "is_automatic",
        "limit",
        "used",
        "metadata",
        "updated_at",
        "application_method.*",
      ],
      filters: {
        is_automatic: false,
      },
      pagination: {
        order: { updated_at: "DESC" },
      },
    })

    const eligiblePromotions = (promotions || []).filter(isManualEligiblePromo)
    const hasExplicitConfig = eligiblePromotions.some((p: any) =>
      Array.isArray(p?.metadata?.storefront_placements)
    )
    const placements = extractCurrentPlacements(eligiblePromotions)
    const formatted = eligiblePromotions.map(formatAdminPromoOption)

    return res.status(200).json({
      success: true,
      has_explicit_config: hasExplicitConfig,
      placements,
      eligible_promotions: formatted,
    })
  } catch (err: any) {
    console.error("[PEPTECH PROMO PLACEMENTS GET ERROR]:", err)
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to load storefront promo placements.",
    })
  }
}

// POST /admin/custom/promotions/placements
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)

    const parsed = SetPromotionPlacementsSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid promo placement payload.",
        issues: parsed.error.issues,
      })
    }

    const { result } = await setPromotionPlacementsWorkflow(req.scope).run({
      input: parsed.data,
    })

    return res.status(200).json({
      success: true,
      placements: result.placements,
      updated_count: result.updated_count,
    })
  } catch (err: any) {
    const statusCode =
      err instanceof PromoPlacementError
        ? err.statusCode
        : typeof err?.statusCode === "number"
        ? err.statusCode
        : typeof err?.status === "number"
        ? err.status
        : 500
    if (statusCode >= 500) {
      console.error("[PEPTECH PROMO PLACEMENTS POST ERROR]:", err)
    }
    return res.status(statusCode).json({
      success: false,
      message: err?.message || "Failed to save storefront promo placements.",
    })
  }
}
