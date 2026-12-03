import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { endpoint } from "../../../../lib/commerce/http"
import { isCardGatewayActive, listAvailableGateways } from "../../../../lib/commerce/gateways/registry"

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  return endpoint(res, async () => {
    return {
      gateways: listAvailableGateways(),
      card_gateway_active: isCardGatewayActive(),
    }
  })
}

