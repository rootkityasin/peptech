import { createHmac } from "node:crypto"
import {
  buildQuickPayPayload,
  reconcileSquareAttempt,
  squareConfig,
  squareNotificationUrl,
  squareOrderLabel,
  verifySquareSignature,
  SQUARE_PROFILE,
  SQUARE_RECURRING_MESSAGE,
} from "../square"
import { SquareGatewayAdapter } from "../gateways/square-adapter"
import { getPaymentGateway, isCardGatewayActive, listAvailableGateways } from "../gateways/registry"

const settleReceiptMock = jest.fn().mockResolvedValue({ id: "rcpt_1", state: "confirmed" })
jest.mock("../settlement", () => ({
  __esModule: true,
  settleReceipt: (...args: any[]) => settleReceiptMock(...args),
}))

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

describe("squareConfig and squareNotificationUrl", () => {
  it("normalizes SQUARE_DESCRIPTOR_PREFIX fallback", () => {
    const cfg = squareConfig({
      SQUARE_ENVIRONMENT: "sandbox",
      SQUARE_ACCESS_TOKEN: "tok",
      SQUARE_LOCATION_ID: "LOC1",
      SQUARE_DESCRIPTOR_PREFIX: "PTGroup",
    })
    expect(cfg?.labelPrefix).toBe("PTGroup - Order #")
  })

  it("prefers SQUARE_WEBHOOK_NOTIFICATION_URL over SQUARE_STOREFRONT_URL", () => {
    const env = {
      SQUARE_WEBHOOK_NOTIFICATION_URL: "https://api.peptech.bio/hooks/peptech-square",
      SQUARE_STOREFRONT_URL: "https://peptech.bio",
    }
    expect(squareNotificationUrl(undefined, env)).toBe("https://api.peptech.bio/hooks/peptech-square")
    expect(squareNotificationUrl("sandbox", env)).toBe("https://api.peptech.bio/hooks/peptech-square?env=sandbox")
  })

  it("falls back to SQUARE_STOREFRONT_URL when explicit notification url is blank", () => {
    const env = {
      SQUARE_WEBHOOK_NOTIFICATION_URL: "",
      SQUARE_STOREFRONT_URL: "https://peptech.bio",
    }
    expect(squareNotificationUrl(undefined, env)).toBe("https://peptech.bio/api/webhooks/square")
    expect(squareNotificationUrl("sandbox", env)).toBe("https://peptech.bio/api/webhooks/square?env=sandbox")
  })
})

describe("ACTIVE_PAYMENT_GATEWAY registry routing", () => {
  const savedEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...savedEnv }
  })

  it("exposes square and suppresses stripe when ACTIVE_PAYMENT_GATEWAY=square", () => {
    process.env.ACTIVE_PAYMENT_GATEWAY = "square"
    process.env.COMMERCE_ENABLE_STRIPE_CHECKOUT = "true"
    process.env.SQUARE_ENVIRONMENT = "sandbox"
    process.env.SQUARE_ACCESS_TOKEN = "tok"
    process.env.SQUARE_LOCATION_ID = "LOC1"
    process.env.SQUARE_ITEM_LABEL_PREFIX = "PTGroup - Order #"

    expect(isCardGatewayActive()).toBe(false)
    expect(listAvailableGateways()).toEqual([
      { id: "bank_transfer", name: "UK Faster Payments (Bank Transfer)" },
      { id: "square", name: "Debit / Credit Card" },
    ])
    expect(getPaymentGateway("square").id).toBe("square")
    expect(() => getPaymentGateway("card")).toThrow("temporarily unavailable")
  })
})

describe("reconcileSquareAttempt", () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    settleReceiptMock.mockClear()
    process.env.SQUARE_ENVIRONMENT = "sandbox"
    process.env.SQUARE_ACCESS_TOKEN = "test-token"
    process.env.SQUARE_LOCATION_ID = "LOC1"
    process.env.SQUARE_ITEM_LABEL_PREFIX = "PTGroup - Order #"
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  function makeLedger(attempt: any) {
    const records = new Map<string, any>([[attempt.id, attempt]])
    return {
      records,
      async get(id: string) {
        return records.get(id) || null
      },
      async patch(id: string, data: any, state?: string) {
        const cur = records.get(id)
        if (cur) {
          cur.data = { ...cur.data, ...data }
          if (state) cur.state = state
        }
        return cur
      },
    } as any
  }

  it("transitions an open attempt to processing when payment is APPROVED", async () => {
    const attempt = {
      id: "att_1",
      profile: SQUARE_PROFILE,
      state: "open",
      data: { payment_method: "square", square_order_id: "sq_order_1", quote },
    }
    const ledger = makeLedger(attempt)
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ order: { id: "sq_order_1", location_id: "LOC1", tenders: [{ payment_id: "pay_1" }] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payment: { id: "pay_1", order_id: "sq_order_1", location_id: "LOC1", status: "APPROVED", amount_money: { amount: 1234, currency: "GBP" } },
        }),
      }) as any

    await reconcileSquareAttempt({}, ledger, "att_1")
    expect(attempt.state).toBe("processing")
    expect(settleReceiptMock).not.toHaveBeenCalled()
  })

  it("rejects mismatched payment amount with 409", async () => {
    const attempt = {
      id: "att_2",
      profile: SQUARE_PROFILE,
      state: "open",
      data: { payment_method: "square", square_order_id: "sq_order_1", quote },
    }
    const ledger = makeLedger(attempt)
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ order: { id: "sq_order_1", location_id: "LOC1", tenders: [{ payment_id: "pay_1" }] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payment: { id: "pay_1", order_id: "sq_order_1", location_id: "LOC1", status: "COMPLETED", amount_money: { amount: 9999, currency: "GBP" } },
        }),
      }) as any

    await expect(reconcileSquareAttempt({}, ledger, "att_2")).rejects.toThrow("reconciliation")
    expect(settleReceiptMock).not.toHaveBeenCalled()
  })

  it("settles a COMPLETED payment matching quote total and currency", async () => {
    const attempt = {
      id: "att_3",
      profile: SQUARE_PROFILE,
      state: "open",
      data: { payment_method: "square", square_order_id: "sq_order_1", quote },
    }
    const ledger = makeLedger(attempt)
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ order: { id: "sq_order_1", location_id: "LOC1", tenders: [{ payment_id: "pay_1" }] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          payment: { id: "pay_1", order_id: "sq_order_1", location_id: "LOC1", status: "COMPLETED", amount_money: { amount: 1234, currency: "GBP" } },
        }),
      }) as any

    await reconcileSquareAttempt({}, ledger, "att_3")
    expect(settleReceiptMock).toHaveBeenCalledTimes(1)
    expect(settleReceiptMock.mock.calls[0][3]).toEqual({
      reference: "pay_1",
      amount: 1234,
      currency: "gbp",
      payment_intent_id: null,
      source: "square",
      verified_by: "Square Hosted Checkout",
      receipt_url: null,
    })
  })
})
