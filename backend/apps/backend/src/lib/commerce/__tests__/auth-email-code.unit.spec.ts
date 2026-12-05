import { Modules } from "@medusajs/framework/utils"
import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import { sendAuthEmailCode, verifyAuthEmailCode } from "../auth-otp"

const sentCodes: Array<{ to: string; code: string; purpose: string }> = []
const sendAuthCodeEmailMock = jest.fn(async (input: { to: string; code: string; purpose: string }) => {
  sentCodes.push(input)
  return { mocked: true }
})

jest.mock("../auth-email", () => ({
  __esModule: true,
  sendAuthCodeEmail: (...args: any[]) => (sendAuthCodeEmailMock as any)(...args),
}))

const createCustomerRunMock = jest.fn()
jest.mock("@medusajs/medusa/core-flows", () => ({
  __esModule: true,
  createCustomerAccountWorkflow: () => ({
    run: (...args: any[]) => createCustomerRunMock(...args),
  }),
}))

function createMockContainer() {
  const records = new Map<string, any>()
  const customers = new Map<string, any>()
  const providerIdentities = new Map<string, any>()
  const authIdentities = new Map<string, any>()

  const ledger = {
    async get(id: string) {
      return records.get(id) || null
    },
    async create(rec: any) {
      records.set(rec.id, { ...rec, data: { ...rec.data } })
      return records.get(rec.id)
    },
    async save(rec: any) {
      records.set(rec.id, { ...rec, data: { ...rec.data } })
      return records.get(rec.id)
    },
    async locked(_key: string, work: () => Promise<any>) {
      return work()
    },
  }

  const customerModule = {
    async listCustomers(filters: any) {
      const email = String(filters?.email || "").toLowerCase()
      return Array.from(customers.values()).filter(
        (c) => c.email === email && (filters.has_account === undefined || c.has_account === filters.has_account)
      )
    },
    async retrieveCustomer(id: string) {
      return customers.get(id) || null
    },
  }

  const authModule = {
    updateProvider: jest.fn(async (_provider: string, data: any) => {
      const pi = providerIdentities.get(data.entity_id)
      if (!pi) return { success: false, error: "Not found" }
      const ai = authIdentities.get(pi.auth_identity_id)
      return { success: true, authIdentity: ai }
    }),
    register: jest.fn(async (_provider: string, data: any) => {
      const email = data.body.email
      const id = `au_${authIdentities.size + 1}`
      const ai = { id, app_metadata: {} }
      authIdentities.set(id, ai)
      providerIdentities.set(email, {
        id: `pi_${providerIdentities.size + 1}`,
        provider: "emailpass",
        entity_id: email,
        auth_identity_id: id,
      })
      return { success: true, authIdentity: ai }
    }),
    async listProviderIdentities(filters: any) {
      const pi = providerIdentities.get(filters.entity_id)
      return pi ? [pi] : []
    },
    async retrieveAuthIdentity(id: string) {
      return authIdentities.get(id) || null
    },
    async updateAuthIdentities(update: any) {
      const cur = authIdentities.get(update.id)
      if (!cur) return null
      cur.app_metadata = update.app_metadata
      return cur
    },
  }

  const configModule = {
    projectConfig: {
      http: {
        jwtSecret: "test-jwt-signing-secret-at-least-32-chars",
        jwtExpiresIn: "1d",
        jwtOptions: {},
      },
    },
  }

  const container = {
    resolve(key: any) {
      if (key === "peptechCommerce") return ledger
      if (key === Modules.AUTH) return authModule
      if (key === Modules.CUSTOMER) return customerModule
      return configModule
    },
  }

  return { container, records, customers, providerIdentities, authIdentities, authModule }
}

describe("auth email-code OTP flow", () => {
  beforeEach(() => {
    sentCodes.length = 0
    sendAuthCodeEmailMock.mockClear()
    createCustomerRunMock.mockReset()
  })

  it("sends a 6-digit login code, auto-creates a new customer on verify, rejects replay, and mints a valid customer JWT", async () => {
    const { container, customers, authIdentities } = createMockContainer()

    createCustomerRunMock.mockImplementation(async ({ input }: any) => {
      const cust = {
        id: "cus_new_1",
        email: input.customerData.email,
        first_name: input.customerData.first_name,
        last_name: input.customerData.last_name,
        has_account: true,
        metadata: input.customerData.metadata,
        addresses: [],
      }
      customers.set(cust.id, cust)
      const ai = authIdentities.get(input.authIdentityId)
      if (ai) ai.app_metadata = { customer_id: cust.id }
      return { result: cust }
    })

    const sendRes = await sendAuthEmailCode(container, {
      email: "NewUser@Example.COM",
      purpose: "login",
    })
    expect(sendRes.ok).toBe(true)
    expect(sendAuthCodeEmailMock).toHaveBeenCalledTimes(1)
    expect(sentCodes[0].code).toMatch(/^\d{6}$/)

    // Enforce 30s resend cooldown
    await expect(
      sendAuthEmailCode(container, { email: "newuser@example.com", purpose: "login" })
    ).rejects.toThrow("Please wait")

    // Verify with wrong code returns 401
    await expect(
      verifyAuthEmailCode(container, { email: "newuser@example.com", code: "000000", purpose: "login" })
    ).rejects.toThrow("Invalid verification code")

    // Verify with valid code succeeds and returns valid JWT
    const verifyRes = await verifyAuthEmailCode(container, {
      email: "newuser@example.com",
      code: sentCodes[0].code,
      purpose: "login",
    })
    expect(verifyRes.created).toBe(true)
    expect(verifyRes.customer.id).toBe("cus_new_1")

    const decoded = getAuthContextFromJwtToken(
      `Bearer ${verifyRes.token}`,
      "test-jwt-signing-secret-at-least-32-chars",
      ["bearer"],
      ["customer"],
      undefined,
      {}
    )
    expect(decoded?.actor_id).toBe("cus_new_1")
    expect(decoded?.app_metadata?.customer_id).toBe("cus_new_1")

    // Replaying the same OTP fails
    await expect(
      verifyAuthEmailCode(container, {
        email: "newuser@example.com",
        code: sentCodes[0].code,
        purpose: "login",
      })
    ).rejects.toThrow("Invalid or expired")
  })

  it("suppresses reset email for non-existent accounts and allows password reset + sign-in for existing accounts", async () => {
    const { container, customers, authIdentities, providerIdentities, authModule } = createMockContainer()

    const noAccountReset = await sendAuthEmailCode(container, {
      email: "nobody@example.com",
      purpose: "reset",
    })
    expect(noAccountReset.ok).toBe(true)
    expect(sendAuthCodeEmailMock).not.toHaveBeenCalled()

    customers.set("cus_existing", {
      id: "cus_existing",
      email: "researcher@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      has_account: true,
      metadata: { compliance_ack: true },
      addresses: [],
    })
    authIdentities.set("au_existing", {
      id: "au_existing",
      app_metadata: { customer_id: "cus_existing" },
    })
    providerIdentities.set("researcher@example.com", {
      id: "pi_existing",
      provider: "emailpass",
      entity_id: "researcher@example.com",
      auth_identity_id: "au_existing",
    })

    await sendAuthEmailCode(container, { email: "researcher@example.com", purpose: "reset" })
    expect(sendAuthCodeEmailMock).toHaveBeenCalledTimes(1)

    const res = await verifyAuthEmailCode(container, {
      email: "researcher@example.com",
      code: sentCodes[0].code,
      purpose: "reset",
      new_password: "newpassword123",
    })
    expect(authModule.updateProvider).toHaveBeenCalledWith("emailpass", {
      entity_id: "researcher@example.com",
      password: "newpassword123",
    })
    expect(res.customer.id).toBe("cus_existing")
    expect(res.token).toBeTruthy()
  })

  it("locks verification after 5 consecutive incorrect attempts", async () => {
    const { container } = createMockContainer()
    await sendAuthEmailCode(container, { email: "lock@example.com", purpose: "login" })

    const wrong = sentCodes[0].code === "111111" ? "222222" : "111111"
    for (let i = 0; i < 4; i++) {
      await expect(
        verifyAuthEmailCode(container, { email: "lock@example.com", code: wrong, purpose: "login" })
      ).rejects.toThrow("Invalid verification code")
    }
    await expect(
      verifyAuthEmailCode(container, { email: "lock@example.com", code: wrong, purpose: "login" })
    ).rejects.toThrow("Too many incorrect code attempts")
    await expect(
      verifyAuthEmailCode(container, { email: "lock@example.com", code: sentCodes[0].code, purpose: "login" })
    ).rejects.toThrow("Invalid or expired")
  })

  it("rejects expired OTPs cleanly", async () => {
    const { container } = createMockContainer()
    const nowSpy = jest.spyOn(Date, "now")
    const baseMs = 1_700_000_000_000
    try {
      nowSpy.mockReturnValue(baseMs)
      await sendAuthEmailCode(container, { email: "expire@example.com", purpose: "login" })

      // Advance past 10-minute TTL
      nowSpy.mockReturnValue(baseMs + 601_000)
      await expect(
        verifyAuthEmailCode(container, {
          email: "expire@example.com",
          code: sentCodes[0].code,
          purpose: "login",
        })
      ).rejects.toThrow("Invalid or expired verification code")
    } finally {
      nowSpy.mockRestore()
    }
  })

  it("enforces 6-send hourly limit, invalidates prior code on resend, and keeps OTP usable if reset password fails length check", async () => {
    const { container, customers, authIdentities } = createMockContainer()
    customers.set("cus_rate", {
      id: "cus_rate",
      email: "rate@example.com",
      first_name: "Rate",
      last_name: "Test",
      has_account: true,
      metadata: { compliance_ack: true },
      addresses: [],
    })

    const nowSpy = jest.spyOn(Date, "now")
    let t = 1_700_100_000_000
    try {
      for (let i = 0; i < 6; i++) {
        nowSpy.mockReturnValue(t)
        await sendAuthEmailCode(container, { email: "rate@example.com", purpose: "reset" })
        t += 31_000
      }

      nowSpy.mockReturnValue(t)
      await expect(
        sendAuthEmailCode(container, { email: "rate@example.com", purpose: "reset" })
      ).rejects.toThrow("Too many verification codes requested")

      // Old code #1 is replaced by latest code #6
      await expect(
        verifyAuthEmailCode(container, {
          email: "rate@example.com",
          code: sentCodes[0].code === sentCodes[5].code ? "000000" : sentCodes[0].code,
          purpose: "reset",
          new_password: "validpassword123",
        })
      ).rejects.toThrow("Invalid verification code")

      // Short new_password rejects BEFORE consuming code #6
      await expect(
        verifyAuthEmailCode(container, {
          email: "rate@example.com",
          code: sentCodes[5].code,
          purpose: "reset",
          new_password: "short",
        })
      ).rejects.toThrow("at least 8 characters")

      // Existing customer without emailpass identity gets linked & signed in cleanly on retry
      const resetOk = await verifyAuthEmailCode(container, {
        email: "rate@example.com",
        code: sentCodes[5].code,
        purpose: "reset",
        new_password: "validpassword123",
      })
      expect(resetOk.customer.id).toBe("cus_rate")
      expect(authIdentities.size).toBe(1)
      expect(Array.from(authIdentities.values())[0].app_metadata.customer_id).toBe("cus_rate")
    } finally {
      nowSpy.mockRestore()
    }
  })

  it("upgrades a pre-existing guest email into a full registered account on login OTP verify", async () => {
    const { container, customers, authIdentities } = createMockContainer()
    customers.set("cus_guest", {
      id: "cus_guest",
      email: "guest@example.com",
      first_name: "Guest",
      last_name: "Buyer",
      has_account: false,
      metadata: {},
      addresses: [],
    })

    createCustomerRunMock.mockImplementation(async ({ input }: any) => {
      const cust = {
        id: "cus_registered",
        email: input.customerData.email,
        first_name: input.customerData.first_name,
        last_name: input.customerData.last_name,
        has_account: true,
        metadata: input.customerData.metadata,
        addresses: [],
      }
      customers.set(cust.id, cust)
      const ai = authIdentities.get(input.authIdentityId)
      if (ai) ai.app_metadata = { customer_id: cust.id }
      return { result: cust }
    })

    await sendAuthEmailCode(container, { email: "guest@example.com", purpose: "login" })
    const res = await verifyAuthEmailCode(container, {
      email: "guest@example.com",
      code: sentCodes[0].code,
      purpose: "login",
    })
    expect(res.created).toBe(true)
    expect(res.customer.id).toBe("cus_registered")
  })
})
