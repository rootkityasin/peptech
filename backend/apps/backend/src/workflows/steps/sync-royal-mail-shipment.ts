import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { fetchClickAndDropOrderDetails } from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type SyncRoyalMailShipmentStepInput = {
  orderId: string
  orderIdentifier?: string | number
}

export const syncRoyalMailShipmentStep = createStep(
  "sync-royal-mail-shipment",
  async (input: SyncRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []

    const targetFul =
      existingFulfillments.find(
        (f: any) =>
          input.orderIdentifier &&
          String(f.order_identifier) === String(input.orderIdentifier)
      ) || existingFulfillments[existingFulfillments.length - 1]

    const targetId =
      input.orderIdentifier ||
      targetFul?.order_identifier ||
      order.metadata?.royal_mail_order_identifier

    if (!targetId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail Click & Drop order identifier found on this order."
      )
    }

    const remoteOrder = await fetchClickAndDropOrderDetails(targetId)

    const trackingNumber = String(
      remoteOrder.trackingNumber ||
        remoteOrder.packages?.[0]?.trackingNumber ||
        targetFul?.tracking_number ||
        order.metadata?.tracking_number ||
        ""
    ).trim()
    const trackingUrl = trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${trackingNumber}`
      : targetFul?.tracking_url || order.metadata?.tracking_url || null

    const remoteStatus = remoteOrder.manifestedOn
      ? "manifested"
      : remoteOrder.shippedOn
        ? "despatched"
        : remoteOrder.printedOn
          ? "label_generated"
          : targetFul?.status || "order_created"

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (String(f.order_identifier) !== String(targetId)) return f
      return {
        ...f,
        tracking_number: trackingNumber || f.tracking_number,
        tracking_url: trackingUrl || f.tracking_url,
        printed_on: remoteOrder.printedOn || f.printed_on,
        manifested_on: remoteOrder.manifestedOn || f.manifested_on,
        shipped_on: remoteOrder.shippedOn || f.shipped_on,
        status: remoteStatus,
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: remoteStatus,
        tracking_number: trackingNumber || order.metadata?.tracking_number || null,
        tracking_url: trackingUrl,
        printed_on: remoteOrder.printedOn || order.metadata?.printed_on || null,
        manifested_on: remoteOrder.manifestedOn || order.metadata?.manifested_on || null,
        shipped_on: remoteOrder.shippedOn || order.metadata?.shipped_on || null,
        fulfillments: updatedFulfillments,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      orderIdentifier: targetId,
      trackingNumber,
      trackingUrl,
      status: remoteStatus,
      printedOn: remoteOrder.printedOn || null,
      manifestedOn: remoteOrder.manifestedOn || null,
      shippedOn: remoteOrder.shippedOn || null,
    })
  }
)
