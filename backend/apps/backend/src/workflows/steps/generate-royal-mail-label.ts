import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  fetchClickAndDropOrderDetails,
  generateClickAndDropLabel,
  resolveIsoCountry,
} from "../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "./royal-mail-order-helpers"

export type GenerateRoyalMailLabelStepInput = {
  orderId: string
  orderIdentifier?: string | number
  fulfillmentId?: string
  includeCN?: boolean
  includeReturnsLabel?: boolean
  includeCommercialInvoice?: boolean
}

/**
 * STEP 3 Workflow Step:
 * Verifies Step 2 ('postage_applied') is complete, generates the 6x4 OBA PDF label
 * (`GET /orders/{orderIdentifier}/label`), verifies `%PDF-` signature, and verifies
 * Royal Mail recorded `printedOn` / tracking via `GET /orders/{orderIdentifier}`.
 */
export const generateRoyalMailLabelStep = createStep(
  "generate-royal-mail-label",
  async (input: GenerateRoyalMailLabelStepInput, { container }) => {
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

    if (!targetFul?.order_identifier) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail Click & Drop order found. Complete Step 1 (Create Order) and Step 2 (Apply Postage) first."
      )
    }

    if (
      targetFul.status !== "postage_applied" &&
      targetFul.status !== "label_generated" &&
      targetFul.status !== "despatched" &&
      targetFul.status !== "manifested"
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Complete Step 2 (Apply Postage) before creating the Royal Mail label."
      )
    }

    const resolvedId = targetFul.order_identifier
    const countryCode = String(order.shipping_address?.country_code || "GB")
    const { alpha3 } = resolveIsoCountry(countryCode)
    const isUk = alpha3 === "GBR"

    const { labelBase64 } = await generateClickAndDropLabel(resolvedId, {
      documentType: "postageLabel",
      includeReturnsLabel: Boolean(input.includeReturnsLabel),
      includeCN: input.includeCN !== undefined ? Boolean(input.includeCN) : !isUk,
      includeCommercialInvoice: Boolean(input.includeCommercialInvoice),
    })

    // Verify Step 3 on Royal Mail Click & Drop (`printedOn` + `trackingNumber`)
    const remoteOrder = await fetchClickAndDropOrderDetails(resolvedId)
    if (!remoteOrder?.printedOn && !remoteOrder?.trackingNumber && !remoteOrder?.packages?.[0]?.trackingNumber) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Royal Mail Step 3 verification failed: order did not transition to Label Generated (`printedOn` missing)."
      )
    }

    const verifiedAt = new Date().toISOString()
    const trackingNumber = String(
      remoteOrder?.trackingNumber ||
        remoteOrder?.packages?.[0]?.trackingNumber ||
        targetFul?.tracking_number ||
        ""
    ).trim()
    const trackingUrl = trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${trackingNumber}`
      : null
    const printedOn = String(remoteOrder.printedOn || verifiedAt)

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (String(f.order_identifier) !== String(resolvedId)) return f
      return {
        ...f,
        shipping_label_pdf: labelBase64,
        tracking_number: trackingNumber,
        tracking_url: trackingUrl,
        printed_on: printedOn,
        step3_verified_at: verifiedAt,
        is_official_carrier_label: true,
        label_errors: null,
        status: f.status === "despatched" || f.status === "manifested" ? f.status : "label_generated",
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "label_generated",
        shipping_label_pdf: labelBase64,
        tracking_number: trackingNumber || null,
        tracking_url: trackingUrl,
        printed_on: printedOn,
        is_official_carrier_label: true,
        label_errors: null,
        fulfillments: updatedFulfillments,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      orderIdentifier: resolvedId,
      fulfillmentId: targetFul.id,
      labelBase64,
      trackingNumber,
      trackingUrl,
      printedOn,
      verifiedAt,
      status: "label_generated",
    })
  }
)
