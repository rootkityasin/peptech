import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  applyRoyalMailPostageStep,
  type ApplyRoyalMailPostageStepInput,
} from "./steps/apply-royal-mail-postage"

export const applyRoyalMailPostageWorkflow = createWorkflow(
  "apply-royal-mail-postage",
  function (input: ApplyRoyalMailPostageStepInput) {
    const result = applyRoyalMailPostageStep(input)
    return new WorkflowResponse(result)
  }
)

export default applyRoyalMailPostageWorkflow
