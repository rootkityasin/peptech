import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { verifyAuthEmailCodeWorkflow } from "../../../../../../workflows/verify-auth-email-code"
import { endpoint } from "../../../../../../lib/commerce/http"
import type { VerifyAuthEmailCodeSchema } from "../../middlewares"

export async function POST(
  req: MedusaRequest<VerifyAuthEmailCodeSchema>,
  res: MedusaResponse
) {
  res.setHeader("Cache-Control", "no-store")
  return endpoint(res, async () => {
    const { result } = await verifyAuthEmailCodeWorkflow(req.scope).run({
      input: req.validatedBody,
    })
    return result
  })
}
