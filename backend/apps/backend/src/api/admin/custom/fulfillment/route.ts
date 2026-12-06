import type { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { operator } from "../../../../lib/commerce/http"
import {
  fetchRoyalMailServices,
  generateClickAndDropLabel,
  resolveIsoCountry,
} from "../../../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "../../../../workflows/steps/royal-mail-order-helpers"
import { createRoyalMailShipmentWorkflow } from "../../../../workflows/create-royal-mail-shipment"
import { applyRoyalMailPostageWorkflow } from "../../../../workflows/apply-royal-mail-postage"
import { generateRoyalMailLabelWorkflow } from "../../../../workflows/generate-royal-mail-label"
import { cancelRoyalMailShipmentWorkflow } from "../../../../workflows/cancel-royal-mail-shipment"
import { syncRoyalMailShipmentWorkflow } from "../../../../workflows/sync-royal-mail-shipment"
import { despatchRoyalMailShipmentWorkflow } from "../../../../workflows/despatch-royal-mail-shipment"

function handleRouteError(res: MedusaResponse, err: any, fallbackMessage: string) {
  const status =
    err?.type === MedusaError.Types.NOT_FOUND
      ? 404
      : err?.type === MedusaError.Types.CONFLICT
        ? 409
        : err?.type === MedusaError.Types.NOT_ALLOWED ||
            err?.type === MedusaError.Types.INVALID_DATA
          ? 400
          : err?.status || 500
  return res.status(status).json({
    message: err?.message || fallbackMessage,
    ...(err?.details ? { details: err.details } : {}),
  })
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const {
      action,
      orderId,
      orderIdentifier,
      packageFormatIdentifier,
      weightInGrams,
      documentType = "postageLabel",
      format = "json",
    } = (req.query || {}) as any

    // 1. Live Royal Mail OBA service lookup scoped to destination + Packaging Profile
    if (action === "services" || (!orderIdentifier && format !== "pdf" && action !== "label")) {
      let countryCode: string | undefined
      let postcode: string | undefined

      if (orderId) {
        const order: any = await fetchOrderWithPaymentDetails(req.scope, String(orderId))
        countryCode = order.shipping_address?.country_code
        postcode = order.shipping_address?.postal_code
      }

      const { services, shippingAccountName } = await fetchRoyalMailServices({
        countryCode,
        postcode,
        packageFormatIdentifier: packageFormatIdentifier
          ? String(packageFormatIdentifier)
          : undefined,
        weightInGrams: weightInGrams !== undefined ? Number(weightInGrams) : undefined,
      })

      return res.status(200).json({
        carrier: "Royal Mail",
        shipping_account_name: shippingAccountName,
        services,
      })
    }

    // 2. Retrieve stored or generated PDF document for an existing Click & Drop order
    let labelBase64 = ""
    let isUk = true

    if (orderId) {
      const order: any = await fetchOrderWithPaymentDetails(req.scope, String(orderId))
      const fuls: any[] = Array.isArray(order.metadata?.fulfillments)
        ? order.metadata.fulfillments
        : []
      const matched = orderIdentifier
        ? fuls.find((f) => String(f.order_identifier) === String(orderIdentifier))
        : fuls[fuls.length - 1]
      if (documentType === "postageLabel") {
        labelBase64 = matched?.shipping_label_pdf || order.metadata?.shipping_label_pdf || ""
      }
      const country = order.shipping_address?.country_code || "GB"
      isUk = resolveIsoCountry(country).alpha3 === "GBR"
    }

    if (!labelBase64 && orderIdentifier && documentType !== "postageLabel") {
      const fetched = await generateClickAndDropLabel(orderIdentifier, {
        documentType: String(documentType) as any,
        includeReturnsLabel: false,
        includeCN: !isUk,
      })
      labelBase64 = fetched.labelBase64
    }

    if (!labelBase64) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "No generated shipping label found for this shipment. Complete Step 3 (Create Label) first."
      )
    }

    if (format === "pdf") {
      const cleanBase64 = labelBase64.replace(/^data:application\/pdf;base64,/, "").trim()
      const buf = Buffer.from(cleanBase64, "base64")
      res.setHeader("Content-Type", "application/pdf")
      res.setHeader(
        "Content-Disposition",
        `inline; filename="RM-Label-${orderIdentifier || orderId}.pdf"`
      )
      return res.status(200).send(buf)
    }

    return res.status(200).json({
      success: true,
      orderId,
      orderIdentifier,
      documentType,
      labelBase64,
    })
  } catch (err: any) {
    return handleRouteError(res, err, "Failed to process Royal Mail fulfillment request.")
  }
}

/**
 * POST /admin/custom/fulfillment -> STEP 1: Create Order on Royal Mail ('New' status + verification)
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const body = (req.body || {}) as any

    if (!body.orderId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "orderId is required.")
    }

    const { result } = await createRoyalMailShipmentWorkflow(req.scope).run({
      input: {
        orderId: String(body.orderId),
        packageFormatIdentifier: body.packageFormatIdentifier
          ? String(body.packageFormatIdentifier)
          : undefined,
        locationId: body.location_id,
        shippingOptionId: body.shipping_option_id,
        items: body.items,
        quantity: body.quantity,
        noNotification: body.no_notification,
      },
    })

    return res.status(200).json(result)
  } catch (err: any) {
    console.error("[PEPTECH FULFILLMENT STEP 1 ERROR]:", err)
    return handleRouteError(res, err, "Failed to create order on Royal Mail.")
  }
}

/**
 * PATCH /admin/custom/fulfillment ->
 *   action = "apply_postage"  (STEP 2: Apply OBA Postage + verification)
 *   action = "generate_label" (STEP 3: Create 6x4 PDF Label + verification)
 *   action = "despatch"       (Mark Despatched & Create Medusa Shipment + verification)
 *   action = "sync"           (Sync remote status from Click & Drop)
 */
export async function PATCH(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const body = (req.body || {}) as any
    const {
      action = "sync",
      orderId,
      orderIdentifier,
      fulfillmentId,
      serviceCode,
      serviceRegisterCode,
      shippingAccountName,
      packageFormatIdentifier,
      trackingNumber,
      includeCN,
      includeReturnsLabel,
      includeCommercialInvoice,
      noNotification,
    } = body

    if (!orderId) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "orderId is required.")
    }

    if (action === "apply_postage") {
      if (!serviceCode) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "serviceCode is required to apply Royal Mail postage."
        )
      }
      const { result } = await applyRoyalMailPostageWorkflow(req.scope).run({
        input: {
          orderId: String(orderId),
          orderIdentifier,
          fulfillmentId,
          serviceCode: String(serviceCode),
          serviceRegisterCode: serviceRegisterCode ? String(serviceRegisterCode) : undefined,
          shippingAccountName: shippingAccountName ? String(shippingAccountName) : undefined,
          packageFormatIdentifier: packageFormatIdentifier
            ? String(packageFormatIdentifier)
            : undefined,
        },
      })
      return res.status(200).json(result)
    }

    if (action === "generate_label") {
      const { result } = await generateRoyalMailLabelWorkflow(req.scope).run({
        input: {
          orderId: String(orderId),
          orderIdentifier,
          fulfillmentId,
          includeCN: includeCN !== undefined ? Boolean(includeCN) : undefined,
          includeReturnsLabel: Boolean(includeReturnsLabel),
          includeCommercialInvoice: Boolean(includeCommercialInvoice),
        },
      })
      return res.status(200).json(result)
    }

    if (action === "despatch") {
      const { result } = await despatchRoyalMailShipmentWorkflow(req.scope).run({
        input: {
          orderId: String(orderId),
          orderIdentifier,
          fulfillmentId,
          trackingNumber,
          noNotification,
        },
      })
      return res.status(200).json(result)
    }

    const { result } = await syncRoyalMailShipmentWorkflow(req.scope).run({
      input: { orderId: String(orderId), orderIdentifier },
    })
    return res.status(200).json(result)
  } catch (err: any) {
    console.error("[PEPTECH FULFILLMENT PATCH ERROR]:", err)
    return handleRouteError(res, err, "Failed to update Royal Mail fulfillment.")
  }
}

/**
 * DELETE /admin/custom/fulfillment -> Cancel & Delete Click & Drop Order + Medusa Fulfillment
 */
export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const { orderId, fulfillmentId, orderIdentifier, orderReference } = {
      ...(req.query || {}),
      ...(req.body || {}),
    } as any

    if (!orderId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "orderId is required to delete fulfillment."
      )
    }

    const { result } = await cancelRoyalMailShipmentWorkflow(req.scope).run({
      input: {
        orderId: String(orderId),
        fulfillmentId,
        orderIdentifier,
        orderReference,
      },
    })

    return res.status(200).json(result)
  } catch (err: any) {
    console.error("[PEPTECH DELETE FULFILLMENT ERROR]:", err)
    return handleRouteError(res, err, "Failed to delete Royal Mail fulfillment.")
  }
}
