import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import type CommerceService from "../../modules/peptech-commerce/service"
import { recordId } from "../../modules/peptech-commerce/service"
import { fail } from "./policy"
import { sendAuthCodeEmail, type AuthCodePurpose } from "./auth-email"

export type SendAuthEmailCodeInput = {
  email: string
  purpose: AuthCodePurpose
}

export type SendAuthEmailCodeResult = {
  ok: true
  cooldown_seconds: number
  expires_in_seconds: number
}

export type VerifyAuthEmailCodeInput = {
  email: string
  code: string
  purpose: AuthCodePurpose
  new_password?: string
  first_name?: string
  last_name?: string
  ruo_accepted?: boolean
}

export type VerifyAuthEmailCodeResult = {
  token: string
  customer: any
  created: boolean
}

const RESEND_COOLDOWN_SEC = 30
const HOURLY_WINDOW_SEC = 3600
const MAX_SENDS_PER_HOUR = 6
const CODE_TTL_SEC = 600
const MAX_VERIFY_ATTEMPTS = 5

export function hashAuthOtp(salt: string, code: string, email: string, purpose: AuthCodePurpose): string {
  return createHash("sha256").update(`${salt}:${code}:${email}:${purpose}`).digest("hex")
}

export async function sendAuthEmailCode(
  scope: { resolve: (key: any) => any },
  input: SendAuthEmailCodeInput
): Promise<SendAuthEmailCodeResult> {
  const email = input.email.trim().toLowerCase()
  const purpose = input.purpose
  const ledger = scope.resolve("peptechCommerce") as CommerceService
  const authModule = scope.resolve(Modules.AUTH)
  const customerModule = scope.resolve(Modules.CUSTOMER)

  const otpId = recordId("auth_otp", purpose, email)

  return ledger.locked(`auth-otp:${email}:${purpose}`, async (): Promise<SendAuthEmailCodeResult> => {
    const nowSec = Math.floor(Date.now() / 1000)
    const existing = await ledger.get(otpId)

    const prevSentAt = Number(existing?.data?.sent_at || 0)
    if (prevSentAt > 0 && nowSec - prevSentAt < RESEND_COOLDOWN_SEC) {
      const waitSec = RESEND_COOLDOWN_SEC - (nowSec - prevSentAt)
      fail(`Please wait ${waitSec}s before requesting another code.`, 429)
    }

    const prevWindowStart = Number(existing?.data?.window_started_at || 0)
    const withinWindow = prevWindowStart > 0 && nowSec - prevWindowStart < HOURLY_WINDOW_SEC
    const windowStartedAt = withinWindow ? prevWindowStart : nowSec
    const windowCount = withinWindow ? Number(existing?.data?.window_count || 0) : 0

    if (windowCount >= MAX_SENDS_PER_HOUR) {
      fail("Too many verification codes requested. Please try again later.", 429)
    }

    // For password resets, avoid sending reset emails to non-existent accounts while
    // returning the same uniform response so we never leak whether an email is registered.
    if (purpose === "reset") {
      const [registeredCustomers, providerIdentities] = await Promise.all([
        customerModule.listCustomers({ email, has_account: true }),
        authModule.listProviderIdentities({ entity_id: email, provider: "emailpass" }),
      ])
      if (!registeredCustomers.length && !providerIdentities.length) {
        return {
          ok: true,
          cooldown_seconds: RESEND_COOLDOWN_SEC,
          expires_in_seconds: CODE_TTL_SEC,
        }
      }
    }

    const code = randomInt(100000, 1000000).toString()
    const salt = randomBytes(16).toString("hex")
    const codeHash = hashAuthOtp(salt, code, email, purpose)

    const payload = {
      email,
      purpose,
      salt,
      code_hash: codeHash,
      expires_at: nowSec + CODE_TTL_SEC,
      verify_attempts: 0,
      sent_at: nowSec,
      window_started_at: windowStartedAt,
      window_count: windowCount + 1,
    }

    if (existing) {
      existing.state = "pending"
      existing.data = payload
      await ledger.save(existing)
    } else {
      await ledger.create({
        id: otpId,
        kind: "auth_otp",
        profile: "auth_otp:v1",
        owner_id: null,
        state: "pending",
        data: payload,
      })
    }

    await sendAuthCodeEmail({ to: email, code, purpose })

    return {
      ok: true,
      cooldown_seconds: RESEND_COOLDOWN_SEC,
      expires_in_seconds: CODE_TTL_SEC,
    }
  })
}

export async function verifyAuthEmailCode(
  scope: { resolve: (key: any) => any },
  input: VerifyAuthEmailCodeInput
): Promise<VerifyAuthEmailCodeResult> {
  const email = input.email.trim().toLowerCase()
  const code = input.code.trim()
  const purpose = input.purpose

  if (purpose === "reset" && (!input.new_password || input.new_password.length < 8)) {
    fail("New password must be at least 8 characters long.", 400)
  }

  const ledger = scope.resolve("peptechCommerce") as CommerceService
  const authModule = scope.resolve(Modules.AUTH)
  const customerModule = scope.resolve(Modules.CUSTOMER)
  const configModule = scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const otpId = recordId("auth_otp", purpose, email)

  return ledger.locked(`auth-otp:${email}:${purpose}`, async (): Promise<VerifyAuthEmailCodeResult> => {
    const nowSec = Math.floor(Date.now() / 1000)
    const existingOtp = await ledger.get(otpId)

    if (
      !existingOtp ||
      existingOtp.state !== "pending" ||
      Number(existingOtp.data?.expires_at || 0) <= nowSec
    ) {
      fail("Invalid or expired verification code. Please request a new code.", 401)
    }

    const attempts = Number(existingOtp.data?.verify_attempts || 0)
    if (attempts >= MAX_VERIFY_ATTEMPTS) {
      existingOtp.state = "locked"
      await ledger.save(existingOtp)
      fail("Too many incorrect code attempts. Please request a new code.", 429)
    }

    const expectedHash = String(existingOtp.data?.code_hash || "")
    const salt = String(existingOtp.data?.salt || "")
    const candidateHash = hashAuthOtp(salt, code, email, purpose)

    const hashesMatch =
      expectedHash.length === candidateHash.length &&
      timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(expectedHash, "hex"))

    if (!hashesMatch) {
      const nextAttempts = attempts + 1
      existingOtp.data = {
        ...existingOtp.data,
        verify_attempts: nextAttempts,
      }
      if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
        existingOtp.state = "locked"
      }
      await ledger.save(existingOtp)
      if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
        fail("Too many incorrect code attempts. Please request a new code.", 429)
      }
      fail("Invalid verification code. Please check the 6 digits and try again.", 401)
    }

    // Consume the OTP immediately so replay attempts cannot reuse it.
    existingOtp.state = "used"
    existingOtp.data = {
      ...existingOtp.data,
      used_at: new Date().toISOString(),
    }
    await ledger.save(existingOtp)

    const [registeredCustomers, providerIdentities] = await Promise.all([
      customerModule.listCustomers({ email, has_account: true }, { relations: ["addresses"] }),
      authModule.listProviderIdentities({ entity_id: email, provider: "emailpass" }),
    ])

    let customer: any = registeredCustomers[0] || null
    let authIdentity: any = null
    let created = false

    const existingProviderIdentity = providerIdentities[0]
    if (existingProviderIdentity?.auth_identity_id) {
      authIdentity = await authModule
        .retrieveAuthIdentity(existingProviderIdentity.auth_identity_id)
        .catch(() => null)
    }

    if (purpose === "reset") {
      if (!customer && !authIdentity) {
        fail("No account exists for that email address. Use Sign In with 6-Digit Code instead.", 400)
      }

      if (authIdentity) {
        const updated = await authModule.updateProvider("emailpass", {
          entity_id: email,
          password: input.new_password!,
        })
        if (!updated.success) {
          fail(updated.error || "Could not update password. Please try again.", 400)
        }
        authIdentity = updated.authIdentity || authIdentity
      } else {
        const registered = await authModule.register("emailpass", {
          body: { email, password: input.new_password! },
        })
        if (!registered.success || !registered.authIdentity) {
          fail(registered.error || "Could not initialize password login.", 400)
        }
        authIdentity = registered.authIdentity
      }

      if (!customer && authIdentity?.app_metadata?.customer_id) {
        customer = await customerModule
          .retrieveCustomer(String(authIdentity.app_metadata.customer_id), {
            relations: ["addresses"],
          })
          .catch(() => null)
      }

      if (!customer) {
        fail("Account profile could not be located. Please contact support@peptech.bio.", 400)
      }
    } else {
      if (customer) {
        if (!authIdentity) {
          const registered = await authModule.register("emailpass", {
            body: { email, password: randomBytes(24).toString("hex") },
          })
          if (!registered.success || !registered.authIdentity) {
            fail(registered.error || "Could not establish authentication session.", 500)
          }
          authIdentity = registered.authIdentity
        }
      } else {
        if (!authIdentity) {
          const registered = await authModule.register("emailpass", {
            body: { email, password: randomBytes(24).toString("hex") },
          })
          if (!registered.success || !registered.authIdentity) {
            fail(registered.error || "Could not create authentication identity.", 500)
          }
          authIdentity = registered.authIdentity
        }

        if (authIdentity?.app_metadata?.customer_id) {
          customer = await customerModule
            .retrieveCustomer(String(authIdentity.app_metadata.customer_id), {
              relations: ["addresses"],
            })
            .catch(() => null)
        }

        if (!customer) {
          const now = new Date()
          const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
          const memberSince = `${monthNames[now.getMonth()]} ${now.getFullYear()}`
          const customerIdCode = `#PEP-CUST-${Math.floor(1000 + Math.random() * 9000)}`

          const { result: createdCustomer } = await createCustomerAccountWorkflow(scope as any).run({
            input: {
              authIdentityId: authIdentity.id,
              customerData: {
                email,
                first_name: input.first_name?.trim() || "",
                last_name: input.last_name?.trim() || "",
                metadata: {
                  role: "Customer Account",
                  member_since: memberSince,
                  customer_id_code: customerIdCode,
                  compliance_ack: Boolean(input.ruo_accepted),
                  compliance_version: "otp-v1",
                  registered_via: "PEPTECH Email Verification Code",
                },
              },
            },
          })

          customer = createdCustomer
          created = true
          authIdentity = await authModule.retrieveAuthIdentity(authIdentity.id)
        }
      }
    }

    if (authIdentity && customer && authIdentity.app_metadata?.customer_id !== customer.id) {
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
        auth_identity_id: authIdentity?.id ?? "",
        auth_provider: "emailpass",
        mfa_enabled: false,
        mfa_challenge_completed_at: null,
        app_metadata: {
          ...(authIdentity?.app_metadata ?? {}),
          customer_id: refreshedCustomer.id,
        },
        user_metadata: {},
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
