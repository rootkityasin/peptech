import { createHmac } from "node:crypto"
import { buildQuickPayPayload, squareOrderLabel, verifySquareSignature } from "../square"
import { SQUARE_RECURRING_MESSAGE } from "../square"
import { SquareGatewayAdapter } from "../gateways/square-adapter"

const quote = {
  currency: "gbp",
  total_minor: 1234,
  renewal_minor: 0,
  lines: [{ name: "BPC-157 5mg", sku: "PEP-BPC-5", quantity: 1, recurring: false, unit_minor: 1234 }],
} as any

const recurringQuote = {
  ...quote,
  lines: [{ name: "BPC-157 5mg", sku: "PEP-BPC-5", quantity: 1, recurring: true, unit_minor: 1234 }],
} as any

const payloadInput = {
  attemptId: "attempt_1",
  orderNumber: "PEP-123456",
  amountMinor: 1234,
  currency: "gbp",
  locationId: "LOC1",
  labelPrefix: "PTGroup - Order #",
  redirectUrl: "https://peptech.bio/checkout/verify?txn_ref=tok&oid=attempt_1",
}

describe("squareOrderLabel", () => {
  it("strips non digits from the order number", () => {
    expect(squareOrderLabel("PTGroup - Order #", "PEP-123456")).toBe("PTGroup - Order #123456")
  })
})

describe("buildQuickPayPayload", () => {
  it("builds the exact quick pay payload", () => {
    const payload = buildQuickPayPayload(payloadInput)
    expect(payload).toEqual({
      idempotency_key: "attempt_1",
      quick_pay: {
        name: "PTGroup - Order #123456",
        price_money: { amount: 1234, currency: "GBP" },
        location_id: "LOC1",
      },
      checkout_options: { redirect_url: "https://peptech.bio/checkout/verify?txn_ref=tok&oid=attempt_1" },
    })
    expect(Object.keys(payload)).toEqual(["idempotency_key", "quick_pay", "checkout_options"])
    expect(Object.keys(payload.quick_pay)).toEqual(["name", "price_money", "location_id"])
  })

  it("does not leak product names or skus", () => {
    const serialized = JSON.stringify(buildQuickPayPayload(payloadInput))
    expect(serialized).not.toContain("BPC-157")
    expect(serialized).not.toContain("PEP-BPC-5")
    expect(serialized).not.toContain("PEP-")
  })

  it("rejects zero and non integer amounts", () => {
    expect(() => buildQuickPayPayload({ ...payloadInput, amountMinor: 0 })).toThrow("Invalid order total")
    expect(() => buildQuickPayPayload({ ...payloadInput, amountMinor: 12.5 })).toThrow("Invalid order total")
  })
})

describe("SquareGatewayAdapter", () => {
  const originalFetch = global.fetch
  let fetchMock: jest.Mock

  beforeEach(() => {
    process.env.SQUARE_ENVIRONMENT = "sandbox"
    process.env.SQUARE_ACCESS_TOKEN = "test-token"
    process.env.SQUARE_LOCATION_ID = "LOC1"
    process.env.SQUARE_ITEM_LABEL_PREFIX = "PTGroup - Order #"
    process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = "test-key"
    process.env.SQUARE_STOREFRONT_URL = "https://peptech.bio"
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ payment_link: { id: "pl_1", url: "https://square.link/u/abc", order_id: "sq_order_1" } }),
    })
    global.fetch = fetchMock as any
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("creates a hosted payment link on the sandbox base url", async () => {
    const adapter = new SquareGatewayAdapter()
    const result = await adapter.createCheckoutSession({
      attemptId: "attempt_1",
      customer: { id: "cus_1", email: "lab@example.com" },
      quote,
      revision: "rev-1",
      origin: "http://localhost:3000",
      orderNumber: "PEP-123456",
      returnToken: "tok",
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://connect.squareupsandbox.com/v2/online-checkout/payment-links")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body)).toEqual(
      buildQuickPayPayload({
        attemptId: "attempt_1",
        orderNumber: "PEP-123456",
        amountMinor: 1234,
        currency: "gbp",
        locationId: "LOC1",
        labelPrefix: "PTGroup - Order #",
        redirectUrl: "http://localhost:3000/checkout/verify?txn_ref=tok&oid=attempt_1",
      })
    )
    expect(JSON.parse(init.body).checkout_options.redirect_url).toBe(
      "http://localhost:3000/checkout/verify?txn_ref=tok&oid=attempt_1"
    )
    expect(result.checkoutUrl).toBe("https://square.link/u/abc")
    expect(result.providerOrderId).toBe("sq_order_1")
  })

  it("rejects recurring lines", async () => {
    const adapter = new SquareGatewayAdapter()
    await expect(
      adapter.createCheckoutSession({
        attemptId: "attempt_1",
        customer: { id: "cus_1", email: "lab@example.com" },
        quote: recurringQuote,
        revision: "rev-1",
        origin: "http://localhost:3000",
        orderNumber: "PEP-123456",
        returnToken: "tok",
      })
    ).rejects.toThrow(SQUARE_RECURRING_MESSAGE)
  })
})

describe("verifySquareSignature", () => {
  const key = "test-key"
  const url = "https://peptech.bio/api/webhooks/square?env=sandbox"
  const body = JSON.stringify({ event_id: "evt_1", type: "payment.updated" })
  const sign = (payload: string, notificationUrl = url) =>
    createHmac("sha256", key).update(notificationUrl + payload, "utf8").digest("base64")

  it("accepts a correct signature", () => {
    expect(verifySquareSignature(Buffer.from(body), sign(body), url, key)).toBe(true)
  })

  it("rejects a tampered body", () => {
    expect(verifySquareSignature(Buffer.from(body + " "), sign(body), url, key)).toBe(false)
  })

  it("rejects a different notification url", () => {
    expect(verifySquareSignature(Buffer.from(body), sign(body), "https://peptech.bio/api/webhooks/square", key)).toBe(false)
  })

  it("rejects a wrong length signature", () => {
    expect(verifySquareSignature(Buffer.from(body), "short", url, key)).toBe(false)
  })
})
