import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { verifyAuthEmailCodeStep, type VerifyAuthEmailCodeInput } from "./steps/verify-auth-email-code"

export const verifyAuthEmailCodeWorkflow = createWorkflow(
  "verify-auth-email-code",
  function (input: VerifyAuthEmailCodeInput) {
    const result = verifyAuthEmailCodeStep(input)
    return new WorkflowResponse(result)
  }
)
