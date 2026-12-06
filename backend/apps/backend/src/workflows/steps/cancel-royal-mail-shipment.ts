import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { cancelOrderFulfillmentWorkflow } from "@medusajs/core-flows"
import { deleteClickAndDropOrder, isClickAndDropConfigured } from "../../lib/commerce/royal-mail"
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

    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order '${input.orderId}' not found`)
    }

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

    let cndDeletedOrders: any[] = []
    let cndErrors: any[] = []
    let cndCalled = false

    if (isClickAndDropConfigured() && (resolvedOrderIdentifier || resolvedOrderRef)) {
      try {
        const lookupKey =
          resolvedOrderIdentifier && /^\d+$/.test(String(resolvedOrderIdentifier))
            ? resolvedOrderIdentifier
            : resolvedOrderRef || resolvedOrderIdentifier
        const delResult = await deleteClickAndDropOrder(lookupKey)
        cndCalled = delResult.called
        cndDeletedOrders = delResult.deletedOrders
        cndErrors = delResult.errors
        if (!delResult.ok && delResult.status !== 404) {
          console.warn("[CLICK & DROP DELETE ERROR]:", delResult)
        }
      } catch (cndErr: any) {
        console.warn("[CLICK & DROP DELETE API CALL FAILED]:", cndErr.message)
      }
    }

    const resolvedFulfillmentId = input.fulfillmentId || targetFulfillment?.id
    if (resolvedFulfillmentId && !String(resolvedFulfillmentId).includes("-RM")) {
      try {
        await cancelOrderFulfillmentWorkflow(container).run({
          input: {
            order_id: order.id,
            fulfillment_id: resolvedFulfillmentId,
          },
        })
      } catch (flowErr: any) {
        console.warn("[MEDUSA CANCEL FULFILLMENT WORKFLOW WARN]:", flowErr.message)
        try {
          const fulfillmentModule: any = container.resolve(Modules.FULFILLMENT)
          if (fulfillmentModule?.cancelFulfillment) {
            await fulfillmentModule.cancelFulfillment(resolvedFulfillmentId)
          }
        } catch (fErr: any) {
          console.warn("[MEDUSA DIRECT CANCEL WARN]:", fErr.message)
        }
      }
    }

    const remainingFulfillments = existingFulfillments.filter(
      (f: any) =>
        f.id !== resolvedFulfillmentId &&
        f.order_identifier !== resolvedOrderIdentifier &&
        (input.fulfillmentId
          ? f.id !== input.fulfillmentId && f.tracking_number !== input.fulfillmentId
          : true)
    )

    const hasRemaining = remainingFulfillments.length > 0
    const latestFul = hasRemaining
      ? remainingFulfillments[remainingFulfillments.length - 1]
      : null

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillments: remainingFulfillments,
        fulfillment_status: hasRemaining ? "partially_fulfilled" : "not_fulfilled",
        tracking_number: latestFul ? latestFul.tracking_number : null,
        tracking_url: latestFul ? latestFul.tracking_url : null,
        shipping_carrier: latestFul ? latestFul.carrier : null,
        shipping_service_code: latestFul ? latestFul.service_code : null,
        shipping_label_pdf: latestFul ? latestFul.shipping_label_pdf : null,
        royal_mail_order_identifier: latestFul ? latestFul.order_identifier : null,
        is_official_carrier_label: latestFul ? latestFul.is_official_carrier_label : null,
      },
    })

    return new StepResponse({
      success: true,
      message: "Royal Mail Click & Drop fulfillment cancelled and deleted successfully.",
      orderId: order.id,
      deletedFulfillmentId: resolvedFulfillmentId,
      royalMailDeleted: cndCalled,
      deletedRoyalMailOrders: cndDeletedOrders,
      cndErrors: cndErrors.length > 0 ? cndErrors : undefined,
    })
  }
)
