import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendAuthEmailCodeWorkflow } from "../../../../../../workflows/send-auth-email-code"
import { endpoint } from "../../../../../../lib/commerce/http"
import type { SendAuthEmailCodeSchema } from "../../middlewares"

export async function POST(
  req: MedusaRequest<SendAuthEmailCodeSchema>,
  res: MedusaResponse
) {
  res.setHeader("Cache-Control", "no-store")
  return endpoint(res, async () => {
    const { email, purpose } = req.validatedBody
    const { result } = await sendAuthEmailCodeWorkflow(req.scope).run({
      input: {
        email,
        purpose: purpose || "login",
      },
    })
    return result
  })
}
