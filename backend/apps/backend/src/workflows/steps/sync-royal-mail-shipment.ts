import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  fetchClickAndDropLabel,
  fetchClickAndDropOrderDetails,
  isClickAndDropConfigured,
} from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type SyncRoyalMailShipmentStepInput = {
  orderId: string
  orderIdentifier?: string | number
}

export const syncRoyalMailShipmentStep = createStep(
  "sync-royal-mail-shipment",
  async (input: SyncRoyalMailShipmentStepInput, { container }) => {
    if (!isClickAndDropConfigured()) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured"
      )
    }

    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order '${input.orderId}' not found`)
    }

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []

    const targetId =
      input.orderIdentifier ||
      order.metadata?.royal_mail_order_identifier ||
      existingFulfillments[existingFulfillments.length - 1]?.order_identifier

    if (!targetId) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail Click & Drop order identifier found on this order"
      )
    }

    const remoteOrder = await fetchClickAndDropOrderDetails(targetId)
    if (!remoteOrder) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Order '${targetId}' was not found in Royal Mail Click & Drop`
      )
    }

    const shipping = order.shipping_address || {}
    const countryCode = String(
      shipping.country_code || order.metadata?.shipping_country_code || "GB"
    ).toUpperCase()
    const isUk = countryCode === "GB"

    const trackingNumber =
      remoteOrder.trackingNumber ||
      remoteOrder.packages?.[0]?.trackingNumber ||
      order.metadata?.tracking_number ||
      ""
    const trackingUrl = trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${trackingNumber}`
      : order.metadata?.tracking_url

    let labelBase64 = order.metadata?.shipping_label_pdf || ""
    let isOfficialLabel = Boolean(order.metadata?.is_official_carrier_label)
    if (!labelBase64) {
      const labelResp = await fetchClickAndDropLabel(targetId, {
        documentType: "postageLabel",
        includeReturnsLabel: false,
        includeCN: !isUk,
      })
      if (labelResp.labelBase64) {
        labelBase64 = labelResp.labelBase64
        isOfficialLabel = true
      }
    }

    const remoteStatus = remoteOrder.manifestedOn
      ? "manifested"
      : remoteOrder.shippedOn
        ? "despatched"
        : remoteOrder.printedOn
          ? "label_generated"
          : "fulfilled"

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (String(f.order_identifier) !== String(targetId)) return f
      return {
        ...f,
        tracking_number: trackingNumber || f.tracking_number,
        tracking_url: trackingUrl || f.tracking_url,
        shipping_label_pdf: labelBase64 || f.shipping_label_pdf,
        is_official_carrier_label: isOfficialLabel || f.is_official_carrier_label,
        printed_on: remoteOrder.printedOn || f.printed_on,
        manifested_on: remoteOrder.manifestedOn || f.manifested_on,
        shipped_on: remoteOrder.shippedOn || f.shipped_on,
        status: remoteStatus,
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        tracking_number: trackingNumber || order.metadata?.tracking_number || null,
        tracking_url: trackingUrl || order.metadata?.tracking_url || null,
        shipping_label_pdf: labelBase64 || order.metadata?.shipping_label_pdf || null,
        is_official_carrier_label: isOfficialLabel,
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
      hasLabel: Boolean(labelBase64),
    })
  }
)
