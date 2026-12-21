import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  computePlacementMetadataUpdates,
  type PromoPlacementsMap,
  type PromotionMetadataSnapshot,
} from "../../lib/commerce/promotion-placements"

export interface SetPromotionPlacementsInput {
  placements: PromoPlacementsMap
}

export interface SetPromotionPlacementsOutput {
  placements: PromoPlacementsMap
  updated_count: number
}

export const setPromotionPlacementsStep = createStep(
  "set-promotion-placements",
  async (input: SetPromotionPlacementsInput, { container }) => {
    const query =
      container.resolve(ContainerRegistrationKeys.QUERY) ||
      container.resolve("query")
    const promotionModule = container.resolve(Modules.PROMOTION) as any

    const { data: promotions = [] } = await query.graph({
      entity: "promotion",
      fields: [
        "id",
        "code",
        "status",
        "is_automatic",
        "limit",
        "used",
        "metadata",
        "updated_at",
        "application_method.id",
        "application_method.target_type",
      ],
    })

    const { updates, previousStates, placements } = computePlacementMetadataUpdates(
      promotions,
      input.placements
    )

    if (updates.length > 0) {
      await promotionModule.updatePromotions(updates)
    }

    const output: SetPromotionPlacementsOutput = {
      placements,
      updated_count: updates.length,
    }

    return new StepResponse(output, previousStates)
  },
  async (previousStates: PromotionMetadataSnapshot[] | undefined, { container }) => {
    if (!previousStates || previousStates.length === 0) return
    const promotionModule = container.resolve(Modules.PROMOTION) as any
    await promotionModule.updatePromotions(previousStates)
  }
)
