import type { PaymentGatewayAdapter, GatewayCheckoutInput, GatewayCheckoutResult } from "./types"
import type { LedgerRecord } from "../../../modules/peptech-commerce/service"
import { fail } from "../policy"
import { SQUARE_RECURRING_MESSAGE, buildQuickPayPayload, squareConfig, squareRequest } from "../square"

export class SquareGatewayAdapter implements PaymentGatewayAdapter {
  id = "square"
  name = "Debit / Credit Card"

  isConfigured(): boolean {
    return Boolean(squareConfig())
  }

  async createCheckoutSession(input: GatewayCheckoutInput): Promise<GatewayCheckoutResult> {
    if (input.quote.lines.some((l) => l.recurring)) fail(SQUARE_RECURRING_MESSAGE, 400)

    const config = squareConfig()
    if (!config) fail("Card payment is temporarily unavailable. Please retry or use UK Faster Payments (Bank Transfer).", 503)
    if (!input.orderNumber || !input.returnToken) fail("Checkout reference missing", 500)

    const origin = input.origin.replace(/\/$/, "")
    if (config.environment === "production" && !origin.startsWith("https://")) {
      fail("Storefront return URL needs configuration", 503)
    }

    const redirectUrl = `${origin}/checkout/verify?txn_ref=${encodeURIComponent(input.returnToken)}&oid=${encodeURIComponent(input.attemptId)}`
    const payload = buildQuickPayPayload({
      attemptId: input.attemptId,
      orderNumber: input.orderNumber,
      amountMinor: input.quote.total_minor,
      currency: input.quote.currency,
      locationId: config.locationId,
      labelPrefix: config.labelPrefix,
      redirectUrl,
    })

    const data = await squareRequest("/v2/online-checkout/payment-links", { method: "POST", body: payload })
    const link = data?.payment_link
    if (!link?.id || !link?.url || !link?.order_id) {
      fail("Card payment is temporarily unavailable. Please retry or use UK Faster Payments (Bank Transfer).", 503)
    }

    return {
      sessionId: link.id,
      checkoutUrl: link.url,
      providerOrderId: link.order_id,
      expiresAt: Math.floor(Date.now() / 1000) + 86400,
      state: "open",
    }
  }

  async reconcileSession(sessionId: string): Promise<any> {
    return squareRequest(`/v2/online-checkout/payment-links/${encodeURIComponent(sessionId)}`)
  }

  async refundPayment(_receipt: LedgerRecord, _amountMinor: number, _note: string): Promise<any> {
    fail("Card refunds for this rail must be issued from the Square Dashboard and recorded in the order notes.", 409)
  }
}
