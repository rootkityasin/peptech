import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { completeGoogleAuthWorkflow } from "../../../../../../workflows/complete-google-auth"
import { endpoint } from "../../../../../../lib/commerce/http"

export async function POST(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) {
  res.setHeader("Cache-Control", "no-store")
  return endpoint(res, async () => {
    const { result } = await completeGoogleAuthWorkflow(req.scope).run({
      input: {
        authContext: req.auth_context,
      },
    })
    return result
  })
}
