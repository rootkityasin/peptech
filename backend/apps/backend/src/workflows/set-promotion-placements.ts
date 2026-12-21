import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  setPromotionPlacementsStep,
  type SetPromotionPlacementsInput,
} from "./steps/set-promotion-placements"

export const setPromotionPlacementsWorkflow = createWorkflow(
  "set-promotion-placements",
  function (input: SetPromotionPlacementsInput) {
    const result = setPromotionPlacementsStep(input)
    return new WorkflowResponse(result)
  }
)
