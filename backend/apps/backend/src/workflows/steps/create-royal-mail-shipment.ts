import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
} from "@medusajs/core-flows"
import {
  createClickAndDropOrder,
  deleteClickAndDropOrder,
  fetchClickAndDropLabel,
  isClickAndDropConfigured,
  normalizeRoyalMailServiceCode,
  resolveCarrierName,
} from "../../lib/commerce/royal-mail"
import {
  fetchOrderWithPaymentDetails,
  getOrderPaymentStatusDisplay,
  isOrderPaymentSuccessful,
} from "./royal-mail-order-helpers"

export type CreateRoyalMailShipmentStepInput = {
  orderId: string
  serviceCode?: string
  weightInGrams?: number
  packageFormatIdentifier?: string
  dimensions?: {
    heightInMms?: number
    widthInMms?: number
    depthInMms?: number
  }
  includeLabelInResponse?: boolean
  locationId?: string
  shippingOptionId?: string
  items?: Array<{ id: string; quantity: number }>
  quantity?: Record<string, number>
  noNotification?: boolean
}

export const createRoyalMailShipmentStep = createStep(
  "create-royal-mail-shipment",
  async (input: CreateRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order '${input.orderId}' not found`)
    }

    if (!isOrderPaymentSuccessful(order)) {
      const currentStatus = getOrderPaymentStatusDisplay(order)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order payment status is '${currentStatus}'. Payment must be captured, authorized, or marked as paid before generating a shipping fulfillment label.`
      )
    }

    const shipping: any = order.shipping_address || {}
    const countryCode = String(
      shipping.country_code || order.metadata?.shipping_country_code || "GB"
    )
      .trim()
      .toUpperCase()
    const isUk = countryCode === "GB"

    const requestedServiceCode = normalizeRoyalMailServiceCode(input.serviceCode || "AUTO")
    const weightInGrams = Math.max(1, Number(input.weightInGrams || 240))
    const packageFormatIdentifier = input.packageFormatIdentifier || "smallParcel"
    const includeLabelInResponse = input.includeLabelInResponse !== false

    const baseOrderRef = order.display_id ? `PEP-${order.display_id}` : String(order.id)
    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []
    const orderRef =
      existingFulfillments.length === 0
        ? baseOrderRef
        : `${baseOrderRef}-${existingFulfillments.length + 1}`

    let trackingNumber = ""
    let orderIdentifier: number | string = ""
    let labelBase64 = ""
    let labelErrors: any[] = []
    let officialCarrierLabelReceived = false
    let effectiveServiceCode = requestedServiceCode

    if (isClickAndDropConfigured()) {
      const cndResult = await createClickAndDropOrder({
        order,
        orderReference: orderRef,
        serviceCode: requestedServiceCode,
        weightInGrams,
        packageFormatIdentifier,
        dimensions: input.dimensions,
        includeLabelInResponse,
      })

      effectiveServiceCode = cndResult.effectiveServiceCode
      const createdOrder = cndResult.createdOrder
      orderIdentifier = createdOrder?.orderIdentifier || `RM-ORD-${Date.now()}`
      trackingNumber =
        createdOrder?.trackingNumber ||
        createdOrder?.packages?.[0]?.trackingNumber ||
        ""
      labelBase64 = createdOrder?.label || ""
      labelErrors = Array.isArray(createdOrder?.labelErrors) ? [...createdOrder.labelErrors] : []
      officialCarrierLabelReceived = Boolean(createdOrder?.label)

      if (includeLabelInResponse && !labelBase64 && orderIdentifier) {
        const fetchedLabel = await fetchClickAndDropLabel(orderIdentifier, {
          documentType: "postageLabel",
          includeReturnsLabel: false,
          includeCN: !isUk,
        })
        if (fetchedLabel.labelBase64) {
          labelBase64 = fetchedLabel.labelBase64
          officialCarrierLabelReceived = true
        }
        if (fetchedLabel.errors.length > 0) {
          labelErrors.push(...fetchedLabel.errors)
        }
      }

      if (!officialCarrierLabelReceived && labelErrors.length === 0 && includeLabelInResponse) {
        labelErrors.push({
          code: "OBA_REQUIRED",
          message:
            "Royal Mail API label printing requires an active OBA account. Order was saved to Click & Drop.",
        })
      }
    }

    if (!orderIdentifier) {
      orderIdentifier = Math.floor(10000000 + Math.random() * 90000000)
    }

    const carrierName = resolveCarrierName(effectiveServiceCode, isUk)
    const trackingUrl = trackingNumber
      ? `https://www.royalmail.com/track-your-item#/tracking-results/${trackingNumber}`
      : undefined

    const isOfficialLabel = officialCarrierLabelReceived
    if (!isOfficialLabel) {
      labelBase64 = ""
    }

    let itemsToFulfill: Array<{ id: string; quantity: number }> = []
    if (Array.isArray(input.items) && input.items.length > 0) {
      itemsToFulfill = input.items.map((it) => ({
        id: String(it.id),
        quantity: Math.max(1, Number(it.quantity || 1)),
      }))
    } else if (input.quantity && typeof input.quantity === "object") {
      itemsToFulfill = Object.entries(input.quantity)
        .map(([id, quantity]) => ({ id, quantity: Number(quantity) }))
        .filter((it) => it.quantity > 0)
    } else {
      itemsToFulfill = (order.items || [])
        .map((it: any) => {
          const qty = Number(it.quantity || 1)
          const fulfilled = Number(it.detail?.fulfilled_quantity || 0)
          return {
            id: it.id,
            quantity: Math.max(0, qty - fulfilled),
          }
        })
        .filter((it: any) => it.quantity > 0)
    }

    let locationId = input.locationId
    if (!locationId) {
      try {
        const stockLocationModule: any = container.resolve(Modules.STOCK_LOCATION)
        const [locations] = await stockLocationModule.listStockLocations({}, { take: 1 })
        if (locations?.id) {
          locationId = locations.id
        }
      } catch {
        locationId = undefined
      }
    }
    if (!locationId) {
      locationId = "sloc_01M2AQBJBGCFENNWHR7VJDHPCZ"
    }

    let shippingOptionId =
      input.shippingOptionId || order.shipping_methods?.[0]?.shipping_option_id
    if (!shippingOptionId) {
      try {
        const settings = await (container.resolve("peptechCommerce") as any).get("commerce_settings")
        shippingOptionId = settings?.data?.shipping_option_id || null
      } catch {
        shippingOptionId = null
      }
    }
    if (!shippingOptionId) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "No shipping option is recorded on this order. Set a default shipping option in Commerce settings before fulfilling."
      )
    }

    let createdFulfillment: any = null
    if (itemsToFulfill.length > 0) {
      try {
        const { result: fResult } = await createOrderFulfillmentWorkflow(container).run({
          input: {
            order_id: order.id,
            items: itemsToFulfill,
            location_id: locationId,
            shipping_option_id: shippingOptionId,
            no_notification: input.noNotification === true,
            metadata: {
              carrier: carrierName,
              service_code: effectiveServiceCode,
              tracking_number: trackingNumber,
              tracking_url: trackingUrl,
              royal_mail_order_identifier: orderIdentifier,
              shipping_label_pdf: labelBase64,
              is_official_carrier_label: isOfficialLabel,
            },
          },
        })
        createdFulfillment = fResult

        if (createdFulfillment?.id) {
          try {
            await createOrderShipmentWorkflow(container).run({
              input: {
                order_id: order.id,
                fulfillment_id: createdFulfillment.id,
                items: itemsToFulfill,
                labels: trackingNumber
                  ? [
                      {
                        tracking_number: trackingNumber,
                        tracking_url: trackingUrl || "",
                        label_url: labelBase64
                          ? `/admin/custom/fulfillment?orderIdentifier=${orderIdentifier}&format=pdf`
                          : trackingUrl || "",
                      },
                    ]
                  : [],
                no_notification: input.noNotification === true,
                metadata: {
                  carrier: carrierName,
                  service_code: effectiveServiceCode,
                  royal_mail_order_identifier: orderIdentifier,
                  shipping_label_pdf: labelBase64,
                },
              },
            })
          } catch (shipErr: any) {
            console.warn("[FULFILLMENT SHIPMENT STEP WARN]:", shipErr.message)
          }
        }
      } catch (flowErr: any) {
        console.warn("[MEDUSA FULFILLMENT WORKFLOW WARN]:", flowErr.message)
      }
    }

    const shippedAt = new Date().toISOString()
    const newFulfillmentObj = {
      id:
        createdFulfillment?.id ||
        `${order.display_id || order.id}-RM${existingFulfillments.length + 1}`,
      order_reference: orderRef,
      carrier: carrierName,
      service_code: effectiveServiceCode,
      tracking_number: trackingNumber,
      tracking_url: trackingUrl,
      order_identifier: orderIdentifier,
      weight_in_grams: weightInGrams,
      package_format: packageFormatIdentifier,
      shipping_label_pdf: labelBase64,
      shipped_at: shippedAt,
      status: "fulfilled",
      is_official_carrier_label: isOfficialLabel,
      label_errors: labelErrors.length > 0 ? labelErrors : undefined,
    }

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "fulfilled",
        tracking_number: trackingNumber,
        tracking_url: trackingUrl,
        shipping_carrier: carrierName,
        shipping_service_code: effectiveServiceCode,
        shipping_label_pdf: labelBase64,
        royal_mail_order_identifier: orderIdentifier,
        is_official_carrier_label: isOfficialLabel,
        label_errors: labelErrors.length > 0 ? labelErrors : undefined,
        fulfillments: [...existingFulfillments, newFulfillmentObj],
      },
    })

    return new StepResponse(
      {
        success: true,
        orderId: order.id,
        fulfillmentId: createdFulfillment?.id,
        orderReference: orderRef,
        carrier: carrierName,
        serviceCode: effectiveServiceCode,
        trackingNumber,
        trackingUrl,
        labelBase64,
        orderIdentifier,
        shippedAt,
        isOfficialCarrierLabel: isOfficialLabel,
        labelErrors: labelErrors.length > 0 ? labelErrors : undefined,
        portalUrl: "https://business.parcel.royalmail.com/orders",
      },
      {
        orderId: order.id,
        orderIdentifier: isClickAndDropConfigured() ? orderIdentifier : undefined,
      }
    )
  },
  async (compensation) => {
    if (compensation?.orderIdentifier) {
      await deleteClickAndDropOrder(compensation.orderIdentifier).catch(() => {})
    }
  }
)
