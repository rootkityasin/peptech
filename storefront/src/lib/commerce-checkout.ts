import type { CartItem } from "@/components/cart/CartContext"
import { getBackendUrl } from "./customer-api"

const publishableKey = (process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "").trim()
if (!publishableKey && typeof window !== "undefined") {
  console.warn("[PEPTECH WARNING] Missing NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY environment variable.")
}

export type BankInstructions = {
  account_name?: string
  bank_name?: string
  sort_code?: string
  account_number?: string
  iban?: string
  bic?: string
  instructions?: string
} | null

export type PaymentGatewayOption = {
  id: string
  name: string
}

export type PaymentGatewaysResponse = {
  gateways: PaymentGatewayOption[]
  card_gateway_active: boolean
  bank_transfer_configured: boolean
}

export type CheckoutSession = {
  attemptId: string
  checkoutUrl?: string
  clientSecret?: string
  publishableKey?: string
  state: string
  orderId?: string
  orderNumber?: string
  transferReference?: string | null
  bankInstructions?: BankInstructions
  receiptUrl?: string | null
  revision: string
  tax: number
  taxInclusive: boolean
  total: number
  currency: string
  renewalTotal: number
  shipping: number
  shippingOptionId?: string | null
  shippingOptionName?: string | null
  paymentMethod: string
  reference: string
  items: { name: string; quantity: number; recurring: boolean; unitPrice: number }[]
  subscriptionId?: string | null
  promoDiscount?: number
  promoCode?: string
  subtotal?: number
}

export type CheckoutAddress = {
  id?: string
  first_name?: string
  last_name?: string
  company?: string
  address_1: string
  address_2?: string
  city: string
  postal_code: string
  country_code: string
  province?: string
  phone?: string
}

export async function commerceRequest(path: string, token?: string | null, body?: unknown, method = "POST") {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-publishable-api-key": publishableKey,
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    headers["x-storefront-origin"] = window.location.origin
  }

  const response = await fetch(`${getBackendUrl()}${path}`, {
    method: body === undefined ? "GET" : method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  })

  let data: any = null
  const text = await response.text()
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    if (!response.ok) {
      throw new Error(text.length < 120 && text ? text : `Server error (${response.status})`)
    }
    throw new Error("Invalid response format received from server.")
  }

  if (!response.ok) {
    throw new Error(data?.message || "The operation could not finish. Retry the same request.")
  }
  return data
}

export async function fetchPaymentGateways(): Promise<PaymentGatewaysResponse> {
  try {
    const res = await commerceRequest("/store/custom/payment-gateways")
    const gateways = Array.isArray(res?.gateways) && res.gateways.length > 0
      ? res.gateways
      : [{ id: "bank_transfer", name: "UK Faster Payments (Bank Transfer)" }]
    return {
      gateways,
      card_gateway_active: Boolean(res?.card_gateway_active),
      bank_transfer_configured: Boolean(res?.bank_transfer_configured),
    }
  } catch {
    return {
      gateways: [{ id: "bank_transfer", name: "UK Faster Payments (Bank Transfer)" }],
      card_gateway_active: false,
      bank_transfer_configured: false,
    }
  }
}

export async function prepareCheckout(input: {
  items: CartItem[]
  address?: CheckoutAddress
  countryCode?: string
  email: string
  token: string
  ruoAccepted: boolean
  recurringAccepted?: boolean
  paymentMethod?: string
  uiMode?: "embedded" | "hosted_page"
  shippingOptionId?: string
  promoCode?: string
}): Promise<CheckoutSession> {
  const items = await Promise.all(
    input.items.map(async (item) => {
      let variantId = item.variantId
      if (!variantId) {
        const handle = item.productHandle || item.id.replace(/-(one-time|subscription)$/, " ").trim()
        if (handle.includes("?")) throw new Error(`Please re-add ${item.title} from the current catalogue.`)
        const selector = handle.startsWith("prod_") ? `id=${encodeURIComponent(handle)}` : `handle=${encodeURIComponent(handle)}`
        const result = await commerceRequest(`/store/products?${selector}&fields=*variants&limit=5`, input.token)
        const product = result.products?.[0]
        if (!product || !product.variants?.length) {
          throw new Error(`${item.title} is no longer available in the connected catalogue. Remove it from your basket and choose a current product.`)
        }
        let matchedVariant = product.variants[0]
        if (product.variants.length > 1) {
          const strength = item.strength?.toLowerCase()
          const matched = product.variants.find((v: any) => {
            const vTitle = (v.title || "").toLowerCase()
            if (strength && vTitle.includes(strength)) return true
            if (item.options?.some((opt) => vTitle.includes(opt.value?.toLowerCase()))) return true
            return false
          })
          if (matched) matchedVariant = matched
        }
        variantId = matchedVariant.id
      }
      return {
        variant_id: variantId,
        quantity: item.quantity,
        recurring: item.isSubscription,
        metadata: {
          title: item.title,
          format: item.format,
          strength: item.strength,
          options: item.options,
          cartridge_name: item.options?.find((o) => o.label?.toLowerCase().includes("cartridge"))?.value,
        },
      }
    })
  )

  const cleanedAddress = input.address && input.address.address_1?.trim()
    ? {
        id: input.address.id || undefined,
        first_name: input.address.first_name?.trim() || "",
        last_name: input.address.last_name?.trim() || "",
        company: input.address.company?.trim() || undefined,
        address_1: input.address.address_1.trim(),
        address_2: input.address.address_2?.trim() || undefined,
        city: input.address.city?.trim() || "",
        postal_code: input.address.postal_code?.trim() || "",
        country_code: (input.address.country_code || input.countryCode || "gb").trim().toLowerCase(),
        province: input.address.province?.trim() || undefined,
        phone: input.address.phone?.trim() || undefined,
      }
    : undefined

  const resolvedCountry = (input.countryCode || cleanedAddress?.country_code || "gb").trim().toLowerCase()

  const body = {
    items,
    ...(cleanedAddress ? { address: cleanedAddress } : {}),
    country_code: resolvedCountry,
    ruo_accepted: input.ruoAccepted,
    recurring_accepted: input.recurringAccepted === true,
    payment_method: input.paymentMethod || "bank_transfer",
    ...(input.shippingOptionId ? { shipping_option_id: input.shippingOptionId } : {}),
    ui_mode: input.uiMode || "embedded",
    ...(input.promoCode ? { promo_code: input.promoCode } : {}),
  }

  const fingerprint = JSON.stringify({ body, email: input.email })
  let saved: { fingerprint: string; revision: string } | null = null
  try {
    saved = JSON.parse(localStorage.getItem("peptech_checkout_revision") || "null")
  } catch {}

  const revision = saved?.fingerprint === fingerprint ? saved.revision : crypto.randomUUID()
  localStorage.setItem("peptech_checkout_revision", JSON.stringify({ fingerprint, revision }))

  let result: CheckoutSession
  try {
    result = await commerceRequest("/store/custom/checkout", input.token, { ...body, revision })
  } catch (error: any) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    if (
      errorMsg.includes("already processing") ||
      errorMsg.includes("Basket changed") ||
      errorMsg.startsWith("Checkout has expired")
    ) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      const freshRevision = crypto.randomUUID()
      localStorage.setItem("peptech_checkout_revision", JSON.stringify({ fingerprint, revision: freshRevision }))
      try {
        result = await commerceRequest("/store/custom/checkout", input.token, { ...body, revision: freshRevision })
      } catch (retryError) {
        localStorage.removeItem("peptech_checkout_revision")
        throw retryError
      }
    } else {
      localStorage.removeItem("peptech_checkout_revision")
      throw error
    }
  }

  if (result.state === "expired") {
    localStorage.removeItem("peptech_checkout_revision")
    throw new Error("Checkout expired. Please continue again to create a new payment session.")
  }

  sessionStorage.setItem(`peptech_checkout_cart:${result.attemptId}`, JSON.stringify(input.items))
  return result
}

export async function checkoutStatus(attemptId: string, token: string, txnRef?: string): Promise<CheckoutSession> {
  const suffix = txnRef ? `&txn_ref=${encodeURIComponent(txnRef)}` : ""
  return commerceRequest(`/store/custom/checkout?attempt_id=${encodeURIComponent(attemptId)}${suffix}`, token)
}

export async function completeOrderCheckout(cartId: string, token: string) {
  const result = await commerceRequest(`/store/carts/${encodeURIComponent(cartId)}/complete`, token, {})
  if (result.type !== "order") throw new Error("Payment confirmation is pending. Do not start another payment.")
  return result.order
}

export type PromoValidationResult = {
  valid: boolean
  code?: string
  title?: string
  type?: "percentage" | "fixed"
  value?: number
  discount_minor?: number
  discount_gbp?: string
  message?: string
}

export async function validatePromoCode(
  code: string,
  items: CartItem[],
  token?: string | null
): Promise<PromoValidationResult> {
  const cleanCode = (code || "").trim()
  if (!cleanCode) {
    return { valid: false, message: "Please enter a promo code." }
  }

  const payloadItems = items.map((i) => ({
    variant_id: i.variantId || i.id,
    quantity: i.quantity,
    recurring: i.isSubscription || false,
    unit_minor: Math.round(Number(i.price) * 100),
  }))

  try {
    return await commerceRequest(
      "/store/custom/promotions/validate",
      token,
      {
        code: cleanCode,
        items: payloadItems,
      },
      "POST"
    )
  } catch (err: any) {
    return {
      valid: false,
      message: err.message || "Invalid or inactive promo code.",
    }
  }
}

