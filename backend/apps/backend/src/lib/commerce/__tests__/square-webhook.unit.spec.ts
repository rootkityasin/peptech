import { createHmac } from "node:crypto"
import { POST } from "../../../api/hooks/peptech-square/route"
import { recordId } from "../../../modules/peptech-commerce/service"
import { commerceTick } from "../worker"

const settleReceiptMock = jest.fn().mockResolvedValue({ id: "rcpt_1", state: "confirmed" })
jest.mock("../settlement", () => ({
  __esModule: true,
  settleReceipt: (...args: any[]) => settleReceiptMock(...args),
}))

const NOTIFICATION_URL = "https://peptech.bio/api/webhooks/square?env=sandbox"
const SIGNATURE_KEY = "test-key"

function sign(body: string, url = NOTIFICATION_URL) {
  return createHmac("sha256", SIGNATURE_KEY).update(url + body, "utf8").digest("base64")
}

function createLedger() {
  const records = new Map<string, any>()
  const ledger: any = {
    records,
    listCalls: 0,
    async get(id: string) {
      return records.get(id) || null
    },
    async create(record: any) {
      if (records.has(record.id)) return records.get(record.id)
      const stored = { ...record, data: { ...record.data } }
      records.set(record.id, stored)
      return stored
    },
    async save(record: any) {
      records.set(record.id, record)
      return record
    },
    async patch(id: string, data: any, state?: string) {
      const record = records.get(id)
      if (record) {
        record.data = { ...record.data, ...data }
        if (state) record.state = state
      }
      return record
    },
    async list() {
      ledger.listCalls += 1
      return []
    },
    async locked(_key: string, work: any) {
      return work()
    },
    async audit() {},
  }
  return ledger
}

function createRes() {
  const res: any = { statusCode: 200, body: null }
  res.status = (code: number) => {
    res.statusCode = code
    return res
  }
  res.json = (payload: any) => {
    res.body = payload
    return res
  }
  return res
}

function createReq(ledger: any, body: string, signature?: string) {
  return {
    rawBody: Buffer.from(body),
    headers: signature === undefined ? {} : { "x-square-hmacsha256-signature": signature },
    query: { env: "sandbox" },
    scope: { resolve: (key: string) => (key === "peptechCommerce" ? ledger : undefined) },
  } as any
}

function paymentEvent(eventId: string, type = "payment.updated") {
  return JSON.stringify({
    event_id: eventId,
    type,
    created_at: "2026-12-02T09:00:00Z",
    data: { object: { payment: { id: "pay_1", order_id: "sq_order_1", location_id: "LOC1", status: "COMPLETED" } } },
  })
}

describe("peptech-square webhook", () => {
  const originalFetch = global.fetch
  let fetchMock: jest.Mock

  beforeEach(() => {
    settleReceiptMock.mockClear()
    process.env.SQUARE_ENVIRONMENT = "sandbox"
    process.env.SQUARE_ACCESS_TOKEN = "test-token"
    process.env.SQUARE_LOCATION_ID = "LOC1"
    process.env.SQUARE_ITEM_LABEL_PREFIX = "PTGroup - Order #"
    process.env.SQUARE_WEBHOOK_SIGNATURE_KEY = SIGNATURE_KEY
    process.env.SQUARE_WEBHOOK_NOTIFICATION_URL = ""
    process.env.SQUARE_STOREFRONT_URL = "https://peptech.bio"
    fetchMock = jest.fn()
    global.fetch = fetchMock as any
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("stores an unmatched event and does not call the provider", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_1")
    const res = createRes()
    await POST(createReq(ledger, body, sign(body)), res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ received: true })
    const record = ledger.records.get(recordId("event", "square:v1", "evt_1"))
    expect(record.state).toBe("done")
    expect(record.data.unmatched).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("treats a redelivered event as a duplicate", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_2")
    await POST(createReq(ledger, body, sign(body)), createRes())
    const listCallsAfterFirst = ledger.listCalls

    const res = createRes()
    await POST(createReq(ledger, body, sign(body)), res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ received: true, duplicate: true })
    expect(ledger.listCalls).toBe(listCallsAfterFirst)
  })

  it("rejects a bad signature", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_3")
    const res = createRes()
    await POST(createReq(ledger, body, "not-a-valid-signature"), res)
    expect(res.statusCode).toBe(400)
    expect(ledger.records.size).toBe(0)
  })

  it("rejects a missing signature", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_4")
    const res = createRes()
    await POST(createReq(ledger, body), res)
    expect(res.statusCode).toBe(400)
    expect(ledger.records.size).toBe(0)
  })

  it("rejects a signature computed without the env query string", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_5")
    const res = createRes()
    await POST(createReq(ledger, body, sign(body, "https://peptech.bio/api/webhooks/square")), res)
    expect(res.statusCode).toBe(400)
    expect(ledger.records.size).toBe(0)
  })

  it("ignores unrelated event types", async () => {
    const ledger = createLedger()
    const body = paymentEvent("evt_6", "refund.updated")
    const res = createRes()
    await POST(createReq(ledger, body, sign(body)), res)
    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ received: true })
    expect(ledger.records.size).toBe(0)
  })

  it("verifies and settles a matched attempt using SQUARE_WEBHOOK_NOTIFICATION_URL", async () => {
    const directUrl = "https://api.peptech.bio/hooks/peptech-square"
    process.env.SQUARE_WEBHOOK_NOTIFICATION_URL = directUrl
    const ledger = createLedger()
    const attempt = {
      id: "att_matched",
      kind: "attempt",
      profile: "square:v1",
      state: "open",
      created_at: new Date(),
      data: {
        payment_method: "square",
        square_order_id: "sq_order_1",
        quote: { currency: "gbp", total_minor: 1234, lines: [] },
      },
    }
    ledger.records.set(attempt.id, attempt)
    ledger.list = async (kind: string, opts: any) => {
      ledger.listCalls += 1
      if (kind === "attempt" && opts?.data?.square_order_id === "sq_order_1") return [attempt]
      return []
    }
    fetchMock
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
      })

    const body = paymentEvent("evt_7")
    const req = {
      rawBody: Buffer.from(body),
      headers: { "x-square-hmacsha256-signature": sign(body, directUrl) },
      query: {},
      scope: { resolve: (key: string) => (key === "peptechCommerce" ? ledger : undefined) },
    } as any
    const res = createRes()
    await POST(req, res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ received: true })
    expect(settleReceiptMock).toHaveBeenCalledTimes(1)
    expect(ledger.records.get(recordId("event", "square:v1", "evt_7")).state).toBe("done")
  })

  it("processes pending square:v1 email operations in commerceTick", async () => {
    const ledger = createLedger()
    const emailOp = {
      id: "op_sq_email",
      kind: "operation",
      profile: "square:v1",
      state: "pending",
      data: { type: "email", template: "order-confirmed", to: "lab@example.com", order_id: "ord_1" },
    }
    ledger.records.set(emailOp.id, emailOp)
    ledger.list = async (kind: string, opts: any) => {
      if (kind === "operation" && opts?.profile === "square:v1" && opts?.state === "pending") return [emailOp]
      return []
    }
    delete process.env.STRIPE_EMAIL_HOST
    const logger = { info: jest.fn(), error: jest.fn() }
    const scope = {
      resolve: (key: string) => {
        if (key === "peptechCommerce") return ledger
        if (key === "logger") return logger
        return undefined
      },
    }

    await commerceTick(scope)
    expect(emailOp.state).toBe("done")
  })
})
