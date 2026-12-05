import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { sendAuthEmailCodeStep, type SendAuthEmailCodeInput } from "./steps/send-auth-email-code"

export const sendAuthEmailCodeWorkflow = createWorkflow(
  "send-auth-email-code",
  function (input: SendAuthEmailCodeInput) {
    const result = sendAuthEmailCodeStep(input)
    return new WorkflowResponse(result)
  }
)
