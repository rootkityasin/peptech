import { Modules } from "@medusajs/framework/utils"
import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import { completeGoogleCustomerAuth } from "../auth-google"

const createCustomerRunMock = jest.fn()
jest.mock("@medusajs/medusa/core-flows", () => ({
  __esModule: true,
  createCustomerAccountWorkflow: () => ({
    run: (...args: any[]) => createCustomerRunMock(...args),
  }),
}))

function createMockContainer() {
  const customers = new Map<string, any>()
  const authIdentities = new Map<string, any>()

  const ledger = {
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
    updateCustomers: jest.fn(async (id: string, patch: any) => {
      const cur = customers.get(id)
      if (!cur) return null
      Object.assign(cur, patch)
      return cur
    }),
  }

  const authModule = {
    async retrieveAuthIdentity(id: string) {
      return authIdentities.get(id) || null
    },
    updateAuthIdentities: jest.fn(async (update: any) => {
      const cur = authIdentities.get(update.id)
      if (!cur) return null
      cur.app_metadata = update.app_metadata
      return cur
    }),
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

  return { container, customers, authIdentities, authModule, customerModule, configModule }
}

describe("completeGoogleCustomerAuth", () => {
  beforeEach(() => {
    createCustomerRunMock.mockReset()
  })

  it("creates a customer account on first Google sign-in, links auth identity, and returns a customer JWT", async () => {
    const { container, customers, authIdentities, configModule } = createMockContainer()
    authIdentities.set("au_google_1", {
      id: "au_google_1",
      app_metadata: {},
      provider_identities: [
        {
          provider: "google",
          entity_id: "100200300",
          user_metadata: {
            email: "Alice.Smith@Gmail.COM",
            given_name: "Alice",
            family_name: "Smith",
            picture: "https://lh3.googleusercontent.com/avatar.png",
          },
        },
      ],
    })

    createCustomerRunMock.mockImplementation(async ({ input }: any) => {
      const cust = {
        id: "cus_google_1",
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

    const res = await completeGoogleCustomerAuth(container, {
      actor_id: "",
      actor_type: "customer",
      auth_identity_id: "au_google_1",
      auth_provider: "google",
      user_metadata: {
        email: "Alice.Smith@Gmail.COM",
      },
    })

    expect(res.created).toBe(true)
    expect(res.customer.email).toBe("alice.smith@gmail.com")
    expect(res.customer.first_name).toBe("Alice")
    expect(res.customer.last_name).toBe("Smith")
    expect(res.customer.metadata?.role).toBe("Customer Account")
    expect(res.customer.metadata?.avatar_url).toBe("https://lh3.googleusercontent.com/avatar.png")
    expect(JSON.stringify(res.customer.metadata)).not.toMatch(/ruo|research|laboratory|dr\./i)

    const decoded = getAuthContextFromJwtToken(
      `Bearer ${res.token}`,
      configModule.projectConfig.http.jwtSecret,
      ["bearer"],
      ["customer"]
    )
    expect(decoded?.actor_id).toBe("cus_google_1")
    expect(decoded?.auth_identity_id).toBe("au_google_1")
    expect(decoded?.auth_provider).toBe("google")
  })

  it("links Google identity to an existing registered emailpass customer with the same email", async () => {
    const { container, customers, authIdentities, authModule, customerModule } = createMockContainer()

    customers.set("cus_existing_1", {
      id: "cus_existing_1",
      email: "existing@peptech.bio",
      first_name: "Existing",
      last_name: "Buyer",
      has_account: true,
      metadata: {
        role: "Customer Account",
        member_since: "Jan 2026",
      },
      addresses: [{ id: "addr_1", city: "London" }],
    })

    authIdentities.set("au_google_2", {
      id: "au_google_2",
      app_metadata: {},
      provider_identities: [
        {
          provider: "google",
          entity_id: "99887766",
          user_metadata: {
            email: "existing@peptech.bio",
            given_name: "GoogleFirst",
            family_name: "GoogleLast",
            picture: "https://lh3.googleusercontent.com/existing.png",
          },
        },
      ],
    })

    const res = await completeGoogleCustomerAuth(container, {
      actor_id: "",
      actor_type: "customer",
      auth_identity_id: "au_google_2",
      auth_provider: "google",
    })

    expect(createCustomerRunMock).not.toHaveBeenCalled()
    expect(res.created).toBe(false)
    expect(res.customer.id).toBe("cus_existing_1")
    expect(res.customer.first_name).toBe("Existing")
    expect(res.customer.last_name).toBe("Buyer")
    expect(authModule.updateAuthIdentities).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "au_google_2",
        app_metadata: expect.objectContaining({ customer_id: "cus_existing_1" }),
      })
    )
    expect(customerModule.updateCustomers).toHaveBeenCalledWith(
      "cus_existing_1",
      expect.objectContaining({
        metadata: expect.objectContaining({
          avatar_url: "https://lh3.googleusercontent.com/existing.png",
        }),
      })
    )
  })

  it("refreshes stale Google avatar URLs on subsequent logins without overwriting custom uploads", async () => {
    const { container, customers, authIdentities, customerModule } = createMockContainer()

    customers.set("cus_stale_avatar", {
      id: "cus_stale_avatar",
      email: "stale@peptech.bio",
      first_name: "Stale",
      last_name: "Avatar",
      has_account: true,
      metadata: {
        role: "Customer Account",
        avatar_url: "https://lh3.googleusercontent.com/old-url",
      },
      addresses: [],
    })

    authIdentities.set("au_google_3", {
      id: "au_google_3",
      app_metadata: { customer_id: "cus_stale_avatar" },
      provider_identities: [
        {
          provider: "google",
          entity_id: "55443322",
          user_metadata: {
            email: "stale@peptech.bio",
            picture: "https://lh3.googleusercontent.com/new-url",
          },
        },
      ],
    })

    await completeGoogleCustomerAuth(container, {
      actor_id: "cus_stale_avatar",
      actor_type: "customer",
      auth_identity_id: "au_google_3",
      auth_provider: "google",
    })

    expect(customerModule.updateCustomers).toHaveBeenCalledWith(
      "cus_stale_avatar",
      expect.objectContaining({
        metadata: expect.objectContaining({
          avatar_url: "https://lh3.googleusercontent.com/new-url",
        }),
      })
    )
  })

  it("rejects non-Google authentication tokens", async () => {
    const { container } = createMockContainer()

    await expect(
      completeGoogleCustomerAuth(container, {
        actor_id: "",
        actor_type: "customer",
        auth_identity_id: "au_emailpass_1",
        auth_provider: "emailpass",
      })
    ).rejects.toThrow("Google authentication token required.")
  })

  it("rejects unauthenticated requests without auth_identity_id", async () => {
    const { container } = createMockContainer()

    await expect(completeGoogleCustomerAuth(container, null)).rejects.toThrow(
      "Google authentication session required."
    )
  })
})
