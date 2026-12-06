import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { updateClickAndDropOrderStatus } from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type DespatchRoyalMailShipmentStepInput = {
  orderId: string
  orderIdentifier?: string | number
  trackingNumber?: string
}

export const despatchRoyalMailShipmentStep = createStep(
  "despatch-royal-mail-shipment",
  async (input: DespatchRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order '${input.orderId}' not found`)
    }

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []

    const targetFul =
      existingFulfillments.find(
        (f: any) =>
          input.orderIdentifier &&
          String(f.order_identifier) === String(input.orderIdentifier)
      ) || existingFulfillments[existingFulfillments.length - 1]

    const resolvedId =
      input.orderIdentifier ||
      targetFul?.order_identifier ||
      order.metadata?.royal_mail_order_identifier

    if (!resolvedId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail Click & Drop order identifier found on this order"
      )
    }

    const despatchDate = new Date().toISOString()
    const numericId = /^\d+$/.test(String(resolvedId)) ? Number(resolvedId) : undefined

    const cndResp = await updateClickAndDropOrderStatus([
      {
        ...(numericId ? { orderIdentifier: numericId } : { orderReference: String(resolvedId) }),
        status: "despatched",
        despatchDate,
        ...(input.trackingNumber || targetFul?.tracking_number
          ? { trackingNumber: input.trackingNumber || targetFul?.tracking_number }
          : {}),
      },
    ])

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (String(f.order_identifier) !== String(resolvedId)) return f
      return {
        ...f,
        status: "despatched",
        shipped_on: despatchDate,
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "shipped",
        shipped_on: despatchDate,
        fulfillments: updatedFulfillments,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      orderIdentifier: resolvedId,
      despatchDate,
      clickAndDrop: cndResp,
    })
  }
)
