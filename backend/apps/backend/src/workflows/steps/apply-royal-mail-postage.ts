import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { applyClickAndDropPostage } from "../../lib/commerce/royal-mail"
import {
  fetchOrderWithPaymentDetails,
  resolveConfiguredPackageFormat,
} from "./royal-mail-order-helpers"

export type ApplyRoyalMailPostageStepInput = {
  orderId: string
  orderIdentifier?: string | number
  fulfillmentId?: string
  serviceCode: string
  serviceRegisterCode?: string
  shippingAccountName?: string
  packageFormatIdentifier?: string
}

/**
 * STEP 2 Workflow Step:
 * Verifies OBA service eligibility against Royal Mail GET /services,
 * applies postage to the Step 1 Click & Drop order, and verifies the postaged
 * order record on Royal Mail via GET /orders/{orderIdentifier}.
 */
export const applyRoyalMailPostageStep = createStep(
  "apply-royal-mail-postage",
  async (input: ApplyRoyalMailPostageStepInput, { container }) => {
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

    if (!targetFul) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No Royal Mail order found on this order. Complete Step 1 (Create Order on Royal Mail) first."
      )
    }

    if (
      targetFul.status === "label_generated" ||
      targetFul.status === "despatched" ||
      targetFul.status === "manifested" ||
      Boolean(targetFul.shipping_label_pdf)
    ) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Cannot modify postage after a Royal Mail label has already been generated."
      )
    }

    const pkg = await resolveConfiguredPackageFormat(
      container,
      input.packageFormatIdentifier || targetFul.package_format
    )

    const orderReference =
      targetFul.order_reference ||
      (order.display_id ? `PEP-${order.display_id}` : String(order.id))

    let postaged: Awaited<ReturnType<typeof applyClickAndDropPostage>>
    try {
      postaged = await applyClickAndDropPostage({
        order,
        orderReference,
        existingOrderIdentifier: targetFul.order_identifier,
        serviceCode: input.serviceCode,
        serviceRegisterCode: input.serviceRegisterCode,
        shippingAccountName: input.shippingAccountName,
        packageFormatIdentifier: pkg.packageFormatIdentifier,
        weightInGrams: pkg.weightInGrams,
        dimensions: pkg.dimensions,
      })
    } catch (err: any) {
      if (err?.restoredOrderIdentifier) {
        const restoredId = Number(err.restoredOrderIdentifier)
        const syncedFulfillments = existingFulfillments.map((f: any) =>
          f.id === targetFul.id || String(f.order_identifier) === String(targetFul.order_identifier)
            ? { ...f, order_identifier: restoredId }
            : f
        )
        await orderModule
          .updateOrders(order.id, {
            metadata: {
              ...(order.metadata || {}),
              royal_mail_order_identifier: restoredId,
              fulfillments: syncedFulfillments,
            },
          })
          .catch(() => {})
      }
      throw err
    }

    const carrierDisplay = `${postaged.shippingAccountName} — ${postaged.serviceName} (${postaged.serviceCode})`
    const trackingUrl = postaged.trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${postaged.trackingNumber}`
      : null

    const updatedFulfillments = existingFulfillments.map((f: any) => {
      if (f.id !== targetFul.id && String(f.order_identifier) !== String(targetFul.order_identifier)) {
        return f
      }
      return {
        ...f,
        order_identifier: postaged.orderIdentifier,
        order_reference: postaged.orderReference,
        carrier: carrierDisplay,
        shipping_account_name: postaged.shippingAccountName,
        service_code: postaged.serviceCode,
        package_format: pkg.packageFormatIdentifier,
        package_format_label: pkg.label,
        weight_in_grams: pkg.weightInGrams,
        dimensions: pkg.dimensions,
        tracking_number: postaged.trackingNumber,
        tracking_url: trackingUrl,
        step1_verified_at: f.step1_verified_at || postaged.verifiedAt,
        step2_verified_at: postaged.verifiedAt,
        label_errors: null,
        status: "postage_applied",
      }
    })

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "postage_applied",
        shipping_carrier: carrierDisplay,
        shipping_service_code: postaged.serviceCode,
        royal_mail_order_identifier: postaged.orderIdentifier,
        tracking_number: postaged.trackingNumber || null,
        tracking_url: trackingUrl,
        label_errors: null,
        fulfillments: updatedFulfillments,
      },
    })

    return new StepResponse({
      success: true,
      orderId: order.id,
      fulfillmentId: targetFul.id,
      orderIdentifier: postaged.orderIdentifier,
      orderReference: postaged.orderReference,
      carrier: carrierDisplay,
      serviceCode: postaged.serviceCode,
      serviceName: postaged.serviceName,
      packageFormatIdentifier: pkg.packageFormatIdentifier,
      packageFormatLabel: pkg.label,
      weightInGrams: pkg.weightInGrams,
      trackingNumber: postaged.trackingNumber,
      verifiedAt: postaged.verifiedAt,
      status: "postage_applied",
    })
  }
)
