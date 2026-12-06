import type { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { operator } from "../../../../lib/commerce/http"
import {
  fetchClickAndDropLabel,
  fetchRoyalMailServices,
  isClickAndDropConfigured,
} from "../../../../lib/commerce/royal-mail"
import { fetchOrderWithPaymentDetails } from "../../../../workflows/steps/royal-mail-order-helpers"
import { createRoyalMailShipmentWorkflow } from "../../../../workflows/create-royal-mail-shipment"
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
      orderId,
      orderIdentifier,
      documentType = "postageLabel",
      format = "json",
      refresh = "false",
    } = (req.query || {}) as any

    if (orderId || orderIdentifier) {
      let labelBase64 = ""
      let isUk = true

      if (orderId) {
        const order: any = await fetchOrderWithPaymentDetails(req.scope, orderId)
        if (order) {
          labelBase64 = order.metadata?.shipping_label_pdf || ""
          const country =
            order.shipping_address?.country_code ||
            order.metadata?.shipping_country_code ||
            "GB"
          isUk = String(country).toUpperCase() === "GB"
        }
      }

      if (isClickAndDropConfigured() && orderIdentifier) {
        const fetched = await fetchClickAndDropLabel(orderIdentifier, {
          documentType: String(documentType),
          includeReturnsLabel: false,
          includeCN: !isUk,
        }).catch(() => ({ labelBase64: "", errors: [] }))
        if (fetched.labelBase64) {
          labelBase64 = fetched.labelBase64
        }
      }

      if (labelBase64) {
        if (format === "pdf") {
          const cleanBase64 = labelBase64
            .replace(/^data:application\/pdf;base64,/, "")
            .trim()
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
      }

      return res
        .status(404)
        .json({ message: "Shipping label not found for the requested order." })
    }

    const { services, shippingAccountName, live } = await fetchRoyalMailServices(
      process.env,
      refresh === "true"
    )

    return res.status(200).json({
      carrier: "Royal Mail",
      shipping_account_name: shippingAccountName,
      services,
      is_live_configured: isClickAndDropConfigured(),
      services_live: live,
    })
  } catch (err: any) {
    return handleRouteError(res, err, "Failed to process Royal Mail fulfillment request")
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const body = (req.body || {}) as any

    if (!body.orderId) {
      return res.status(400).json({ message: "orderId is required" })
    }

    const { result } = await createRoyalMailShipmentWorkflow(req.scope).run({
      input: {
        orderId: String(body.orderId),
        serviceCode: body.serviceCode,
        weightInGrams: body.weightInGrams,
        packageFormatIdentifier: body.packageFormatIdentifier,
        dimensions: body.dimensions,
        includeLabelInResponse: body.includeLabelInResponse,
        locationId: body.location_id,
        shippingOptionId: body.shipping_option_id,
        items: body.items,
        quantity: body.quantity,
        noNotification: body.no_notification,
      },
    })

    return res.status(200).json(result)
  } catch (err: any) {
    console.error("[PEPTECH FULFILLMENT ERROR]:", err)
    return handleRouteError(res, err, "Internal fulfillment error")
  }
}

export async function PATCH(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const body = (req.body || {}) as any
    const { action = "sync", orderId, orderIdentifier, trackingNumber } = body

    if (!orderId) {
      return res.status(400).json({ message: "orderId is required" })
    }

    if (action === "despatch") {
      const { result } = await despatchRoyalMailShipmentWorkflow(req.scope).run({
        input: { orderId, orderIdentifier, trackingNumber },
      })
      return res.status(200).json(result)
    }

    const { result } = await syncRoyalMailShipmentWorkflow(req.scope).run({
      input: { orderId, orderIdentifier },
    })
    return res.status(200).json(result)
  } catch (err: any) {
    console.error("[PEPTECH FULFILLMENT PATCH ERROR]:", err)
    return handleRouteError(res, err, "Failed to update Royal Mail fulfillment")
  }
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  try {
    operator(req as AuthenticatedMedusaRequest)
    const { orderId, fulfillmentId, orderIdentifier, orderReference } = {
      ...(req.query || {}),
      ...(req.body || {}),
    } as any

    if (!orderId) {
      return res
        .status(400)
        .json({ message: "orderId is required to delete fulfillment" })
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
    return handleRouteError(res, err, "Failed to delete fulfillment")
  }
}
