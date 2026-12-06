import type { AuthContext } from "@medusajs/framework/http"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { completeGoogleCustomerAuth } from "../../lib/commerce/auth-google"

export type CompleteGoogleAuthInput = {
  authContext?: Partial<AuthContext> | null
}

export const completeGoogleAuthStep = createStep(
  "complete-google-auth-step",
  async (input: CompleteGoogleAuthInput, { container }) => {
    const result = await completeGoogleCustomerAuth(container, input.authContext)
    return new StepResponse(result)
  }
)
