import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  cancelOrderFulfillmentWorkflow,
  createOrderFulfillmentWorkflow,
} from "@medusajs/core-flows"
import {
  createClickAndDropDraftOrder,
  deleteClickAndDropOrder,
} from "../../lib/commerce/royal-mail"
import {
  fetchOrderWithPaymentDetails,
  getOrderPaymentStatusDisplay,
  isOrderPaymentSuccessful,
  resolveConfiguredPackageFormat,
} from "./royal-mail-order-helpers"

export type CreateRoyalMailShipmentStepInput = {
  orderId: string
  packageFormatIdentifier?: string
  locationId?: string
  shippingOptionId?: string
  items?: Array<{ id: string; quantity: number }>
  quantity?: Record<string, number>
  noNotification?: boolean
}

/**
 * STEP 1 Workflow Step:
 * Creates the order on Royal Mail Click & Drop in 'New' status (without postageDetails),
 * verifies it via GET /orders/{orderIdentifier}, and creates the Medusa 2.0 Fulfillment.
 */
export const createRoyalMailShipmentStep = createStep(
  "create-royal-mail-shipment",
  async (input: CreateRoyalMailShipmentStepInput, { container }) => {
    const orderModule: any = container.resolve(Modules.ORDER)
    const order: any = await fetchOrderWithPaymentDetails(container, input.orderId)

    if (!isOrderPaymentSuccessful(order)) {
      const currentStatus = getOrderPaymentStatusDisplay(order)
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order payment status is '${currentStatus}'. Payment must be captured or paid before creating a Royal Mail order.`
      )
    }

    const pkg = await resolveConfiguredPackageFormat(container, input.packageFormatIdentifier)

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

    if (itemsToFulfill.length === 0) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "All items on this order are already fulfilled. Delete the existing fulfillment first if you need to recreate it."
      )
    }

    const ledger: any = container.resolve("peptechCommerce")
    const commerceSettings = await ledger.get("commerce_settings")

    let locationId = input.locationId || commerceSettings?.data?.location_id
    if (!locationId) {
      const stockLocationModule: any = container.resolve(Modules.STOCK_LOCATION)
      const [firstLoc] = await stockLocationModule.listStockLocations({}, { take: 1 })
      locationId = firstLoc?.id
    }
    if (!locationId) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "No stock location configured in Medusa. Create a Stock Location under Settings → Locations before fulfilling."
      )
    }

    const shippingOptionId =
      input.shippingOptionId ||
      order.shipping_methods?.[0]?.shipping_option_id ||
      commerceSettings?.data?.shipping_option_id
    if (!shippingOptionId) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "No shipping option is associated with this order."
      )
    }

    const existingFulfillments = Array.isArray(order.metadata?.fulfillments)
      ? [...order.metadata.fulfillments]
      : []
    const baseOrderRef = order.display_id ? `PEP-${order.display_id}` : String(order.id)
    const orderReference =
      existingFulfillments.length === 0
        ? baseOrderRef
        : `${baseOrderRef}-${existingFulfillments.length + 1}`

    const draft = await createClickAndDropDraftOrder({
      order,
      orderReference,
      packageFormatIdentifier: pkg.packageFormatIdentifier,
      weightInGrams: pkg.weightInGrams,
      dimensions: pkg.dimensions,
    })

    let createdFulfillment: any
    try {
      const { result: fResult } = await createOrderFulfillmentWorkflow(container).run({
        input: {
          order_id: order.id,
          items: itemsToFulfill,
          location_id: locationId,
          shipping_option_id: shippingOptionId,
          no_notification: input.noNotification !== false,
          metadata: {
            royal_mail_order_identifier: draft.orderIdentifier,
            order_reference: draft.orderReference,
            package_format: pkg.packageFormatIdentifier,
            package_format_label: pkg.label,
            weight_in_grams: pkg.weightInGrams,
            dimensions: pkg.dimensions,
            status: "order_created",
            step1_verified_at: draft.verifiedAt,
          },
        },
      })
      createdFulfillment = fResult
    } catch (err: any) {
      await deleteClickAndDropOrder(draft.orderIdentifier).catch(() => {})
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        err?.message || "Failed to create Medusa order fulfillment."
      )
    }

    const newFulfillmentObj = {
      id: createdFulfillment.id,
      order_reference: draft.orderReference,
      carrier: "Royal Mail Click & Drop (Awaiting Postage)",
      service_code: "",
      tracking_number: "",
      tracking_url: null,
      order_identifier: draft.orderIdentifier,
      package_format: pkg.packageFormatIdentifier,
      package_format_label: pkg.label,
      weight_in_grams: pkg.weightInGrams,
      dimensions: pkg.dimensions,
      shipping_label_pdf: "",
      created_at: draft.createdOn,
      step1_verified_at: draft.verifiedAt,
      status: "order_created",
      is_official_carrier_label: false,
    }

    await orderModule.updateOrders(order.id, {
      metadata: {
        ...(order.metadata || {}),
        fulfillment_status: "order_created",
        royal_mail_order_identifier: draft.orderIdentifier,
        label_errors: null,
        fulfillments: [...existingFulfillments, newFulfillmentObj],
      },
    })

    return new StepResponse(
      {
        success: true,
        orderId: order.id,
        fulfillmentId: createdFulfillment.id,
        orderReference: draft.orderReference,
        orderIdentifier: draft.orderIdentifier,
        packageFormatIdentifier: pkg.packageFormatIdentifier,
        packageFormatLabel: pkg.label,
        weightInGrams: pkg.weightInGrams,
        dimensions: pkg.dimensions,
        createdOn: draft.createdOn,
        verifiedAt: draft.verifiedAt,
        status: "order_created",
      },
      {
        orderId: order.id,
        fulfillmentId: createdFulfillment.id,
        orderIdentifier: draft.orderIdentifier,
      }
    )
  },
  async (compensation, { container }) => {
    if (!compensation) return
    if (compensation.orderIdentifier) {
      await deleteClickAndDropOrder(compensation.orderIdentifier).catch(() => {})
    }
    if (compensation.fulfillmentId && compensation.orderId) {
      await cancelOrderFulfillmentWorkflow(container)
        .run({
          input: {
            order_id: compensation.orderId,
            fulfillment_id: compensation.fulfillmentId,
          },
        })
        .catch(() => {})
    }
  }
)
