import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { completeGoogleAuthStep, type CompleteGoogleAuthInput } from "./steps/complete-google-auth"

export const completeGoogleAuthWorkflow = createWorkflow(
  "complete-google-auth",
  function (input: CompleteGoogleAuthInput) {
    const result = completeGoogleAuthStep(input)
    return new WorkflowResponse(result)
  }
)
