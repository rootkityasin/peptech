import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { cancelOrderFulfillmentWorkflow } from "@medusajs/core-flows"
import { deleteClickAndDropOrder } from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type CancelRoyalMailShipmentStepInput = {
  orderId: string
  fulfillmentId?: string
  orderIdentifier?: string | number
  orderReference?: string
}

export const cancelRoyalMailShipmentStep = createStep(
  "cancel-royal-mail-shipment",
  async (input: CancelRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []

    const targetFulfillment =
      existingFulfillments.find(
        (f: any) =>
          (input.fulfillmentId &&
            (f.id === input.fulfillmentId || f.tracking_number === input.fulfillmentId)) ||
          (input.orderIdentifier &&
            String(f.order_identifier) === String(input.orderIdentifier))
      ) ||
      existingFulfillments[0] ||
      null

    const resolvedOrderIdentifier =
      input.orderIdentifier ||
      targetFulfillment?.order_identifier ||
      order.metadata?.royal_mail_order_identifier

    const resolvedOrderRef =
      input.orderReference ||
      targetFulfillment?.order_reference ||
      (order.display_id ? `PEP-${order.display_id}` : String(order.id))

    const lookupKey =
      resolvedOrderIdentifier && /^\d+$/.test(String(resolvedOrderIdentifier))
        ? resolvedOrderIdentifier
        : resolvedOrderRef || resolvedOrderIdentifier

    let deletedRoyalMailOrders: any[] = []
    if (lookupKey) {
      const delResult = await deleteClickAndDropOrder(lookupKey)
      deletedRoyalMailOrders = delResult.deletedOrders
    }

    const resolvedFulfillmentId = input.fulfillmentId || targetFulfillment?.id
    const nativeFulfillment = (order.fulfillments || []).find(
      (nf: any) => nf.id === resolvedFulfillmentId && !nf.canceled_at
    )

    if (nativeFulfillment) {
      await cancelOrderFulfillmentWorkflow(container).run({
        input: {
          order_id: order.id,
          fulfillment_id: nativeFulfillment.id,
        },
      })
    }

    const remainingFulfillments = existingFulfillments.filter(
      (f: any) =>
        f.id !== resolvedFulfillmentId &&
        String(f.order_identifier) !== String(resolvedOrderIdentifier)
    )

    const latestFul =
      remainingFulfillments.length > 0
        ? remainingFulfillments[remainingFulfillments.length - 1]
        : null

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillments: remainingFulfillments,
        fulfillment_status: latestFul ? latestFul.status : "not_fulfilled",
        tracking_number: latestFul ? latestFul.tracking_number : null,
        tracking_url: latestFul ? latestFul.tracking_url : null,
        shipping_carrier: latestFul ? latestFul.carrier : null,
        shipping_service_code: latestFul ? latestFul.service_code : null,
        shipping_label_pdf: latestFul ? latestFul.shipping_label_pdf : null,
        royal_mail_order_identifier: latestFul ? latestFul.order_identifier : null,
        is_official_carrier_label: latestFul ? latestFul.is_official_carrier_label : null,
        label_errors: null,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      deletedFulfillmentId: resolvedFulfillmentId,
      deletedRoyalMailOrders,
    })
  }
)
