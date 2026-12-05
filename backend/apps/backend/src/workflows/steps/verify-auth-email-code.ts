import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  verifyAuthEmailCode,
  type VerifyAuthEmailCodeInput,
} from "../../lib/commerce/auth-otp"

export type { VerifyAuthEmailCodeInput }

export const verifyAuthEmailCodeStep = createStep(
  "verify-auth-email-code-step",
  async (input: VerifyAuthEmailCodeInput, { container }) => {
    const result = await verifyAuthEmailCode(container, input)
    return new StepResponse(result)
  }
)
