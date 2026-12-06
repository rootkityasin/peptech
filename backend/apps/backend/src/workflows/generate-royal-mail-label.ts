import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  generateRoyalMailLabelStep,
  type GenerateRoyalMailLabelStepInput,
} from "./steps/generate-royal-mail-label"

export const generateRoyalMailLabelWorkflow = createWorkflow(
  "generate-royal-mail-label",
  function (input: GenerateRoyalMailLabelStepInput) {
    const result = generateRoyalMailLabelStep(input)
    return new WorkflowResponse(result)
  }
)

export default generateRoyalMailLabelWorkflow
