import { randomInt } from "node:crypto"
import type { AuthContext } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import type CommerceService from "../../modules/peptech-commerce/service"
import { fail } from "./policy"

export type CompleteGoogleCustomerAuthResult = {
  token: string
  customer: any
  created: boolean
}

function normalizeGoogleNames(userMetadata: Record<string, unknown>) {
  const given = typeof userMetadata.given_name === "string" ? userMetadata.given_name.trim() : ""
  const family = typeof userMetadata.family_name === "string" ? userMetadata.family_name.trim() : ""
  if (given || family) {
    return {
      firstName: given,
      lastName: family,
    }
  }

  const fullName = typeof userMetadata.name === "string" ? userMetadata.name.trim() : ""
  if (!fullName) {
    return { firstName: "", lastName: "" }
  }

  const parts = fullName.split(/\s+/).filter(Boolean)
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" "),
  }
}

function normalizeGoogleAvatar(rawPicture: unknown): string | undefined {
  if (typeof rawPicture !== "string") return undefined
  const trimmed = rawPicture.trim()
  if (!trimmed.startsWith("https://")) return undefined
  return trimmed.slice(0, 500)
}

function formatMemberSince(now = new Date()): string {
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return `${monthNames[now.getMonth()]} ${now.getFullYear()}`
}

export async function completeGoogleCustomerAuth(
  scope: { resolve: (key: any) => any },
  authContext?: Partial<AuthContext> | null
): Promise<CompleteGoogleCustomerAuthResult> {
  if (!authContext?.auth_identity_id) {
    fail("Google authentication session required.", 401)
  }

  if (authContext.auth_provider && authContext.auth_provider !== "google") {
    fail("Google authentication token required.", 403)
  }

  const authModule = scope.resolve(Modules.AUTH)
  const customerModule = scope.resolve(Modules.CUSTOMER)
  const configModule = scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const ledger = scope.resolve("peptechCommerce") as CommerceService

  let authIdentity = await authModule
    .retrieveAuthIdentity(authContext.auth_identity_id, {
      relations: ["provider_identities"],
    })
    .catch(() => null)

  if (!authIdentity) {
    fail("Google authentication identity could not be found.", 401)
  }

  const providerIdentities = Array.isArray(authIdentity.provider_identities)
    ? authIdentity.provider_identities
    : []
  const googleProviderIdentity = providerIdentities.find(
    (identity: any) => identity?.provider === "google"
  )

  if (providerIdentities.length > 0 && !googleProviderIdentity) {
    fail("Google identity is not attached to this session.", 403)
  }

  if (!googleProviderIdentity && authContext.auth_provider !== "google") {
    fail("Google authentication token required.", 403)
  }

  const googleUserMetadata: Record<string, unknown> = {
    ...(authContext.user_metadata ?? {}),
    ...(googleProviderIdentity?.user_metadata ?? {}),
  }

  const rawEmail = typeof googleUserMetadata.email === "string" ? googleUserMetadata.email.trim().toLowerCase() : ""
  if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    fail("Google did not return a valid verified email address.", 400)
  }

  const { firstName, lastName } = normalizeGoogleNames(googleUserMetadata)
  const avatarUrl = normalizeGoogleAvatar(googleUserMetadata.picture)

  return ledger.locked(`auth-google:${rawEmail}`, async (): Promise<CompleteGoogleCustomerAuthResult> => {
    let customer: any = null
    let created = false

    const linkedCustomerId =
      (authContext.actor_id ? String(authContext.actor_id) : "") ||
      (authIdentity?.app_metadata?.customer_id ? String(authIdentity.app_metadata.customer_id) : "")

    if (linkedCustomerId) {
      customer = await customerModule
        .retrieveCustomer(linkedCustomerId, { relations: ["addresses"] })
        .catch(() => null)
    }

    if (!customer) {
      const existingByEmail = await customerModule.listCustomers(
        { email: rawEmail, has_account: true },
        { relations: ["addresses"] }
      )
      customer = existingByEmail?.[0] || null
    }

    if (customer) {
      const profilePatch: Record<string, any> = {}
      if (!customer.first_name && firstName) {
        profilePatch.first_name = firstName
      }
      if (!customer.last_name && lastName) {
        profilePatch.last_name = lastName
      }

      const existingMeta = (customer.metadata && typeof customer.metadata === "object" ? customer.metadata : {}) as Record<string, any>
      const metaPatch: Record<string, any> = { ...existingMeta }
      let metaChanged = false

      if (!metaPatch.role) {
        metaPatch.role = "Customer Account"
        metaChanged = true
      }
      if (
        avatarUrl &&
        (!metaPatch.avatar_url ||
          (typeof metaPatch.avatar_url === "string" &&
            metaPatch.avatar_url.includes("googleusercontent.com") &&
            metaPatch.avatar_url !== avatarUrl))
      ) {
        metaPatch.avatar_url = avatarUrl
        metaChanged = true
      }

      if (metaChanged) {
        profilePatch.metadata = metaPatch
      }

      if (Object.keys(profilePatch).length > 0) {
        await customerModule.updateCustomers(customer.id, profilePatch).catch(() => null)
      }
    } else {
      const { result: createdCustomer } = await createCustomerAccountWorkflow(scope as any).run({
        input: {
          authIdentityId: authIdentity.id,
          customerData: {
            email: rawEmail,
            first_name: firstName,
            last_name: lastName,
            metadata: {
              role: "Customer Account",
              member_since: formatMemberSince(),
              customer_id_code: `#PEP-CUST-${randomInt(1000, 10000)}`,
              registered_via: "Google",
              ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
            },
          },
        },
      })

      customer = createdCustomer
      created = true
      authIdentity =
        (await authModule
          .retrieveAuthIdentity(authIdentity.id, {
            relations: ["provider_identities"],
          })
          .catch(() => authIdentity)) || authIdentity
    }

    if (!customer?.id) {
      fail("Could not resolve customer profile after Google sign-in.", 500)
    }

    if (authIdentity.app_metadata?.customer_id !== customer.id) {
      authIdentity = await authModule.updateAuthIdentities({
        id: authIdentity.id,
        app_metadata: {
          ...(authIdentity.app_metadata ?? {}),
          customer_id: customer.id,
        },
      })
    }

    const refreshedCustomer =
      (await customerModule
        .retrieveCustomer(customer.id, { relations: ["addresses"] })
        .catch(() => customer)) || customer

    const { http } = configModule.projectConfig
    const token = generateJwtToken(
      {
        actor_id: refreshedCustomer.id,
        actor_type: "customer",
        auth_identity_id: authIdentity.id,
        auth_provider: "google",
        mfa_enabled: false,
        mfa_challenge_completed_at: null,
        app_metadata: {
          ...(authIdentity.app_metadata ?? {}),
          customer_id: refreshedCustomer.id,
        },
        user_metadata: googleUserMetadata,
      },
      {
        secret: http.jwtSecret,
        expiresIn: http.jwtExpiresIn,
        jwtOptions: http.jwtOptions,
      }
    )

    return {
      token,
      customer: refreshedCustomer,
      created,
    }
  })
}
