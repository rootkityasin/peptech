import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createOrderShipmentWorkflow } from "@medusajs/core-flows"
import {
  fetchClickAndDropOrderDetails,
  updateClickAndDropOrderStatus,
} from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type DespatchRoyalMailShipmentStepInput = {
  orderId: string
  orderIdentifier?: string | number
  fulfillmentId?: string
  trackingNumber?: string
  noNotification?: boolean
}

export const despatchRoyalMailShipmentStep = createStep(
  "despatch-royal-mail-shipment",
  async (input: DespatchRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []

    const targetFul =
      existingFulfillments.find(
        (f: any) =>
          (input.orderIdentifier &&
            String(f.order_identifier) === String(input.orderIdentifier)) ||
          (input.fulfillmentId && f.id === input.fulfillmentId)
      ) || existingFulfillments[existingFulfillments.length - 1]

    const resolvedId =
      input.orderIdentifier ||
      targetFul?.order_identifier ||
      order.metadata?.royal_mail_order_identifier

    if (!resolvedId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail Click & Drop order identifier found on this order."
      )
    }

    const hasGeneratedLabel =
      targetFul?.status === "label_generated" ||
      Boolean(targetFul?.shipping_label_pdf) ||
      Boolean(order.metadata?.shipping_label_pdf)

    if (!hasGeneratedLabel) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Complete Step 3 (Create Label) before marking the shipment as despatched."
      )
    }

    const despatchDate = new Date().toISOString()
    const numericId = /^\d+$/.test(String(resolvedId)) ? Number(resolvedId) : undefined
    const trackingNumber = String(
      input.trackingNumber || targetFul?.tracking_number || order.metadata?.tracking_number || ""
    ).trim()
    const trackingUrl = trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${trackingNumber}`
      : ""

    const cndResp = await updateClickAndDropOrderStatus([
      {
        ...(numericId ? { orderIdentifier: numericId } : { orderReference: String(resolvedId) }),
        status: "despatched",
        despatchDate,
        ...(trackingNumber ? { trackingNumber } : {}),
      },
    ])

    // Verify despatch status on Royal Mail Click & Drop
    const verifiedRemote = await fetchClickAndDropOrderDetails(resolvedId)
    const confirmedShippedOn = String(verifiedRemote?.shippedOn || despatchDate)

    const resolvedFulfillmentId = input.fulfillmentId || targetFul?.id
    const nativeFulfillment = (order.fulfillments || []).find(
      (nf: any) => nf.id === resolvedFulfillmentId && !nf.canceled_at
    )

    if (nativeFulfillment && !nativeFulfillment.shipped_at) {
      const shipmentItems = (order.items || []).map((it: any) => ({
        id: it.id,
        quantity: Math.max(1, Number(it.quantity || 1)),
      }))

      await createOrderShipmentWorkflow(container).run({
        input: {
          order_id: order.id,
          fulfillment_id: nativeFulfillment.id,
          items: shipmentItems,
          labels: trackingNumber
            ? [
                {
                  tracking_number: trackingNumber,
                  tracking_url: trackingUrl,
                  label_url: `/admin/custom/fulfillment?orderId=${encodeURIComponent(order.id)}&orderIdentifier=${encodeURIComponent(String(resolvedId))}&format=pdf`,
                },
              ]
            : [],
          no_notification: Boolean(input.noNotification),
          metadata: {
            carrier: targetFul?.carrier || order.metadata?.shipping_carrier,
            service_code: targetFul?.service_code || order.metadata?.shipping_service_code,
            royal_mail_order_identifier: resolvedId,
            shipped_on: confirmedShippedOn,
          },
        },
      })
    }

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (String(f.order_identifier) !== String(resolvedId)) return f
      return {
        ...f,
        tracking_number: trackingNumber || f.tracking_number,
        tracking_url: trackingUrl || f.tracking_url,
        status: "despatched",
        shipped_on: confirmedShippedOn,
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "despatched",
        tracking_number: trackingNumber || order.metadata?.tracking_number || null,
        tracking_url: trackingUrl || order.metadata?.tracking_url || null,
        shipped_on: confirmedShippedOn,
        fulfillments: updatedFulfillments,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      orderIdentifier: resolvedId,
      trackingNumber,
      despatchDate: confirmedShippedOn,
      status: "despatched",
      clickAndDrop: cndResp,
    })
  }
)
