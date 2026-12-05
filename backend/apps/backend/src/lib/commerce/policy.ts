import { z } from "zod"
export const addressSchema = z.object({
  id: z.string().optional().nullable(),
  first_name: z.string().trim().max(100).optional().default(""),
  last_name: z.string().trim().max(100).optional().default(""),
  company: z.string().max(100).optional().nullable(),
  address_1: z.string().trim().min(1).max(200),
  address_2: z.string().max(200).optional().nullable(),
  city: z.string().trim().min(1).max(100),
  postal_code: z.string().trim().min(1).max(20),
  country_code: z.string().trim().transform((c) => c.toLowerCase()).pipe(z.string().regex(/^[a-z]{2}$/)),
  province: z.string().max(100).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
}).passthrough()

export const checkoutItemSchema = z.object({
  variant_id: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(99),
  recurring: z.boolean(),
  metadata: z.record(z.string(), z.any()).optional().nullable(),
})

export const DEFAULT_COMMERCE_SHIPPING_RATES = {
  pen_set_uk_minor: 495,
  pen_set_intl_minor: 1500,
  refill_uk_minor: 395,
  refill_intl_minor: 1000,
  vial_uk_minor: 395,
  vial_intl_minor: 1000,
} as const

export const DEFAULT_SERVICE_ZONE_RATES = {
  uk: {
    pen_set_minor: 495,
    refill_minor: 395,
    vial_minor: 395,
  },
  intl: {
    pen_set_minor: 1500,
    refill_minor: 1000,
    vial_minor: 1000,
  },
} as const

export const shippingRatesSchema = z.object({
  pen_set_uk_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.pen_set_uk_minor),
  pen_set_intl_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.pen_set_intl_minor),
  refill_uk_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.refill_uk_minor),
  refill_intl_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.refill_intl_minor),
  vial_uk_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.vial_uk_minor),
  vial_intl_minor: z.number().int().nonnegative().default(DEFAULT_COMMERCE_SHIPPING_RATES.vial_intl_minor),
})

export type ShippingRates = z.infer<typeof shippingRatesSchema>

export const serviceZoneRateTierSchema = z.object({
  pen_set_minor: z.coerce.number().int().nonnegative().default(DEFAULT_SERVICE_ZONE_RATES.uk.pen_set_minor),
  refill_minor: z.coerce.number().int().nonnegative().default(DEFAULT_SERVICE_ZONE_RATES.uk.refill_minor),
  vial_minor: z.coerce.number().int().nonnegative().default(DEFAULT_SERVICE_ZONE_RATES.uk.vial_minor),
})

export type ServiceZoneRateTier = z.infer<typeof serviceZoneRateTierSchema>

export const checkoutSchema = z.object({
  revision: z.string().uuid(),
  address: addressSchema.optional().nullable(),
  country_code: z.string().trim().transform((c) => c.toLowerCase()).pipe(z.string().regex(/^[a-z]{2}$/)).default("gb"),
  items: z.array(checkoutItemSchema).min(1).max(30),
  terms_accepted: z.boolean().optional(),
  ruo_accepted: z.boolean().optional(),
  recurring_accepted: z.boolean(),
  payment_method: z.enum(["card", "stripe", "square", "truevo", "nmi", "authorizenet"]).default("card"),
  shipping_option_id: z.string().trim().min(3).max(100).optional(),
  ui_mode: z.enum(["embedded", "hosted", "embedded_page", "hosted_page"]).default("hosted_page").optional(),
  promo_code: z.string().trim().max(50).optional().nullable(),
}).strict().refine((val) => val.terms_accepted === true || val.ruo_accepted === true, {
  message: "Please agree to the Terms of Sale and Privacy Policy before purchasing.",
  path: ["terms_accepted"],
})

export function fail(message: string, status = 400): never {
  const error: any = new Error(message); error.status = status; throw error
}
export function owned(record: any, customer: string, profile?: string) {
  if (!record || record.owner_id !== customer || (profile && record.profile !== profile)) fail("Record not found", 404)
  return record
}
export function toMinor(value: string | number): number {
  const text = String(value)
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) fail("Price must be a non-negative exact GBP amount")
  const [whole, fraction = ""] = text.split(".")
  const result = Number(whole) * 100 + Number(fraction.padEnd(2,"0"))
  if (!Number.isSafeInteger(result)) fail("Price is outside the supported range")
  return result
}
export function discounted(amount: number): number { return Math.floor((amount * 90 + 50) / 100) }
export function assertEligibility(customer: any) {
  if (!customer?.has_account || customer.metadata?.compliance_ack !== true) {
    fail("Please accept the Terms of Sale and Privacy Policy at checkout before purchasing.", 403)
  }
}
export function assertProduct(approval: any, country: string, recurring: boolean) {
  const dests = approval?.data?.destinations
  const destinationAllowed =
    !Array.isArray(dests) ||
    dests.length === 0 ||
    dests.includes("*") ||
    dests.includes("all") ||
    dests.includes(country)

  if (approval?.state !== "approved" || !approval.data?.canonical_name || !approval.data?.evidence_ref || !destinationAllowed) {
    fail("This product requires catalogue review before purchase.", 409)
  }
  if (recurring && !["refill","vial"].includes(approval.data.format)) fail("Pen sets are one-time purchases only.")
}
export function publicError(error: any) {
  if (error instanceof z.ZodError) {
    const details = error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ")
    console.error("[PEPTECH Commerce Validation Error]:", details, JSON.stringify(error.issues))
    return { status: 400, message: `Invalid request. Check required fields: ${details}` }
  }
  console.error("[PEPTECH Commerce Error]:", error)
  const rawMessage = String(error?.message || "This operation could not finish. Retry the same request or contact support.")
  const message = /\bstripe\b/i.test(rawMessage)
    ? "Card payment gateway is currently unavailable. Please try again shortly or contact support@peptech.bio."
    : rawMessage
  return { status: error.status || 503, message }
}

export function sanitizeStoreOrderMetadata(meta: any): Record<string, any> {
  if (!meta || typeof meta !== "object") return {}
  const cleaned: Record<string, any> = { ...meta }
  const rawReceiptUrl = cleaned.receipt_url || cleaned.stripe_receipt_url || null
  const receiptUrl = rawReceiptUrl && !/stripe/i.test(String(rawReceiptUrl)) ? rawReceiptUrl : null
  const refundRef = cleaned.refund_reference || cleaned.stripe_refund_id || null
  if (receiptUrl) {
    cleaned.receipt_url = receiptUrl
  } else {
    delete cleaned.receipt_url
  }
  if (refundRef) cleaned.refund_reference = refundRef
  if (cleaned.payment_gateway === "stripe") cleaned.payment_gateway = "card"
  if (typeof cleaned.payment_method === "string" && /\bstripe\b/i.test(cleaned.payment_method)) {
    cleaned.payment_method = cleaned.payment_method.replace(/stripe/gi, "Card").replace(/\s+/g, " ").trim()
  }
  delete cleaned.stripe_id
  delete cleaned.stripe_customer_id
  delete cleaned.stripe_payment_intent_id
  delete cleaned.stripe_receipt_url
  delete cleaned.stripe_refund_id
  delete cleaned.stripe_session_id
  return cleaned
}
