import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  sendAuthEmailCode,
  type SendAuthEmailCodeInput,
} from "../../lib/commerce/auth-otp"

export type { SendAuthEmailCodeInput }

export const sendAuthEmailCodeStep = createStep(
  "send-auth-email-code-step",
  async (input: SendAuthEmailCodeInput, { container }) => {
    const result = await sendAuthEmailCode(container, input)
    return new StepResponse(result)
  }
)
