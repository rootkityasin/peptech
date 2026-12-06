import { MedusaError } from "@medusajs/framework/utils"

export const DEFAULT_CLICK_AND_DROP_URL = "https://api.parcel.royalmail.com/api/v1"

export const SERVICE_NAMES: Record<string, string> = {
  AUTO: "Royal Mail (Click & Drop Automatic Rules)",
  TPN24: "Royal Mail Tracked 24",
  TPS48: "Royal Mail Tracked 48",
  TPN: "Royal Mail Tracked 24",
  TPS: "Royal Mail Tracked 48",
  TRM: "Royal Mail Tracked 24 (Signature)",
  TRN: "Royal Mail Tracked 48 (Signature)",
  SD1: "Special Delivery Guaranteed by 1pm (£750)",
  SD2: "Special Delivery Guaranteed by 1pm (£1000)",
  SD3: "Special Delivery Guaranteed by 1pm (£2500)",
  SD4: "Special Delivery Guaranteed by 9am (£750)",
  STL1: "1st Class Account Mail",
  STL2: "2nd Class Account Mail",
  OLP1: "Royal Mail 24 (Online Postage)",
  OLP2: "Royal Mail 48 (Online Postage)",
  BPL1: "Royal Mail 1st Class",
  BPL2: "Royal Mail 2nd Class",
  BPR1: "Royal Mail 1st Class Signed For",
  BPR2: "Royal Mail 2nd Class Signed For",
  OTA: "Royal Mail International Tracked (OBA)",
  OTC: "Royal Mail International Tracked & Signed (OBA)",
  OSA: "Royal Mail International Signed (OBA)",
  OLA: "Royal Mail International Standard (OBA)",
  OLS: "Royal Mail International Economy (OBA)",
  MP7: "International Business Parcel Tracked",
  MPR: "International Business Parcel Tracked DDP",
  TSS: "Tracked Returns 48",
}

export const FALLBACK_OBA_SERVICES = [
  { code: "AUTO", name: "Auto (Click & Drop Rules / Default)", region: "ALL", is_default: true },
  { code: "TPN24", name: "Royal Mail Tracked 24 (OBA)", region: "UK" },
  { code: "TPS48", name: "Royal Mail Tracked 48 (OBA)", region: "UK" },
  { code: "SD1", name: "Special Delivery Guaranteed by 1pm (£750)", region: "UK" },
  { code: "SD4", name: "Special Delivery Guaranteed by 9am (£750)", region: "UK" },
  { code: "STL1", name: "1st Class Account Mail (OBA)", region: "UK" },
  { code: "STL2", name: "2nd Class Account Mail (OBA)", region: "UK" },
  { code: "OTA", name: "International Tracked On Account (OBA)", region: "INTL" },
  { code: "OTC", name: "International Tracked & Signed On Account (OBA)", region: "INTL" },
  { code: "OSA", name: "International Signed On Account (OBA)", region: "INTL" },
  { code: "OLA", name: "International Standard On Account (OBA)", region: "INTL" },
  { code: "MPR", name: "International Business Parcel Tracked DDP (OBA)", region: "INTL" },
]

export interface RoyalMailConfig {
  baseUrl: string
  token: string
}

export interface RoyalMailCarrier {
  carrierGuid: string
  carrierType: string
  carrierName: string
  shippingAccountName: string
  carrierStatus: string
}

export interface RoyalMailServiceOption {
  code: string
  name: string
  region: "ALL" | "UK" | "INTL"
  is_default?: boolean
  carrierName?: string
}

export interface CreateShipmentInput {
  order: any
  orderReference: string
  serviceCode?: string
  weightInGrams?: number
  packageFormatIdentifier?: string
  dimensions?: {
    heightInMms?: number
    widthInMms?: number
    depthInMms?: number
  }
  includeLabelInResponse?: boolean
  shippingAccountName?: string
  specialInstructions?: string
}

export function getRoyalMailConfig(env: NodeJS.ProcessEnv = process.env): RoyalMailConfig {
  const baseUrl = (env.ROYAL_MAIL_CLICK_AND_DROP_URL || DEFAULT_CLICK_AND_DROP_URL).replace(/\/+$/, "")
  const token = (env.CLICKANDDROP_AUTH_KEY || env.CLICKANDDROP_AUTH_KYE || "").trim()
  return { baseUrl, token }
}

export function isClickAndDropConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(getRoyalMailConfig(env).token)
}

/**
 * Normalizes legacy short service codes (TPN/TPS) to OBA account service codes (TPN24/TPS48).
 */
export function normalizeRoyalMailServiceCode(code?: string | null): string {
  const upper = String(code || "AUTO").trim().toUpperCase()
  if (upper === "TPN") return "TPN24"
  if (upper === "TPS") return "TPS48"
  return upper || "AUTO"
}

export function normalizePackageFormatForService(
  packageFormatIdentifier?: string | null,
  serviceCode?: string | null
): string {
  const format = String(packageFormatIdentifier || "parcel").trim()
  const code = normalizeRoyalMailServiceCode(serviceCode)
  const trackedParcelServices = new Set(["TPN24", "TPS48", "TRM", "TRN", "MP7", "MPR"])
  if (
    trackedParcelServices.has(code) &&
    ["smallParcel", "mediumParcel", "largeParcel"].includes(format)
  ) {
    return "parcel"
  }
  return format || "parcel"
}
export function resolveCarrierName(serviceCode: string, isUk: boolean): string {
  const normalized = normalizeRoyalMailServiceCode(serviceCode)
  return SERVICE_NAMES[normalized] || (isUk ? "Royal Mail Tracked 24" : "Royal Mail International Tracked")
}

export function formatOrderIdentifierPath(identifier: string | number): string {
  const raw = String(identifier).trim()
  if (/^\d+$/.test(raw)) {
    return raw
  }
  const clean = raw.replace(/^"+|"+$/g, "")
  return encodeURIComponent(`"${clean}"`)
}

export function suggestServiceCode(countryCode: string, shippingMethodName?: string | null): string {
  const isUk = String(countryCode || "GB").trim().toUpperCase() === "GB"
  const name = String(shippingMethodName || "").toLowerCase()

  if (name.includes("special delivery")) return "SD1"
  if (name.includes("tracked 48")) return "TPS48"
  if (name.includes("tracked 24")) return "TPN24"
  if (name.includes("tracked & signed") || name.includes("tracked and signed")) return "OTC"
  if (name.includes("international tracked")) return "OTA"

  return isUk ? "TPN24" : "OTA"
}

export function suggestPackagingProfileId(items: any[] = []): string {
  if (!Array.isArray(items) || items.length === 0) return "pen-set"
  const totalQty = items.reduce((sum, it) => sum + Math.max(1, Number(it?.quantity || 1)), 0)
  const text = items
    .map((it) =>
      [it?.title, it?.variant_title, it?.product_title, it?.handle, it?.metadata?.format, it?.metadata?.category]
        .filter(Boolean)
        .join(" ")
    )
    .join(" ")
    .toLowerCase()

  if (totalQty > 2) return "multi-parcel"
  if (text.includes("pen") || text.includes("starter") || text.includes("complete")) return "pen-set"
  if (text.includes("refill") || text.includes("cartridge")) return "refill-letter"
  if (text.includes("vial") || text.includes("freeze")) return "vials-letter"
  return "pen-set"
}

function roundCurrency(value: unknown): number {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.round(num * 100) / 100
}

export function buildClickAndDropOrderPayload(input: CreateShipmentInput) {
  const {
    order,
    orderReference,
    serviceCode = "AUTO",
    weightInGrams = 240,
    packageFormatIdentifier = "smallParcel",
    dimensions,
    includeLabelInResponse = true,
    shippingAccountName,
    specialInstructions,
  } = input

  const shipping = order?.shipping_address || {}
  const countryCode = String(
    shipping.country_code || order?.metadata?.shipping_country_code || "GB"
  )
    .trim()
    .toUpperCase()
  const isUk = countryCode === "GB"
  const normalizedCode = normalizeRoyalMailServiceCode(serviceCode)
  const isAuto = !normalizedCode || normalizedCode === "AUTO"
  const isOlp = normalizedCode === "OLP1" || normalizedCode === "OLP2"

  const postageDetails = isAuto
    ? undefined
    : {
        serviceCode: normalizedCode,
        ...(shippingAccountName ? { shippingAccountName: shippingAccountName.slice(0, 50) } : {}),
        sendNotificationsTo: "recipient" as const,
        receiveEmailNotification: !isOlp && Boolean(order?.email),
        receiveSmsNotification: Boolean(shipping.phone && !isOlp),
      }

  const rawShippingAmount = order?.shipping_methods?.[0]?.amount
  const shippingCostCharged =
    rawShippingAmount !== undefined && rawShippingAmount !== null
      ? roundCurrency(rawShippingAmount)
      : isUk
        ? 4.95
        : 15.0

  const totalWeight = Math.min(30000, Math.max(1, Math.round(Number(weightInGrams) || 240)))
  const items = Array.isArray(order?.items) ? order.items : []
  const totalItemUnits = items.reduce((sum: number, it: any) => sum + Math.max(1, Number(it?.quantity || 1)), 0)
  const perUnitWeight = totalItemUnits > 0 ? Math.max(1, Math.round(totalWeight / totalItemUnits)) : totalWeight

  const contents = items.map((it: any) => ({
    name: String(it?.title || "PEPTECH Precision Research Kit").slice(0, 800),
    SKU: String(it?.variant_sku || it?.metadata?.sku || "PEP-LAB-01").slice(0, 100),
    quantity: Math.max(1, Math.round(Number(it?.quantity || 1))),
    unitValue: roundCurrency(it?.unit_price ?? 0),
    unitWeightInGrams: perUnitWeight,
    customsDescription: "Precision research kit and sterile lab supply".slice(0, 255),
    customsCode: "29371900",
    originCountryCode: "GB",
    ...(!isUk ? { customsDeclarationCategory: "saleOfGoods" as const } : {}),
  }))

  const fullName =
    `${shipping.first_name || ""} ${shipping.last_name || ""}`.trim() ||
    order?.email?.split("@")[0] ||
    "Customer"

  return {
    items: [
      {
        orderReference: String(orderReference).slice(0, 40),
        orderDate: order?.created_at
          ? new Date(order.created_at).toISOString()
          : new Date().toISOString(),
        subtotal: roundCurrency(order?.subtotal ?? order?.total ?? 0),
        shippingCostCharged,
        total: roundCurrency(order?.total ?? 0),
        currencyCode: String(order?.currency_code || "GBP").toUpperCase().slice(0, 3),
        ...(!isUk ? { customsDeclarationCategory: "eCommerceSaleOfGoods" as const } : {}),
        ...(specialInstructions ? { specialInstructions: String(specialInstructions).slice(0, 500) } : {}),
        recipient: {
          address: {
            fullName: fullName.slice(0, 100),
            ...(shipping.company ? { companyName: String(shipping.company).slice(0, 100) } : {}),
            addressLine1: String(shipping.address_1 || "Delivery Address on File").slice(0, 100),
            ...(shipping.address_2 ? { addressLine2: String(shipping.address_2).slice(0, 100) } : {}),
            city: String(shipping.city || "").slice(0, 100),
            ...(shipping.province ? { county: String(shipping.province).slice(0, 100) } : {}),
            postcode: String(shipping.postal_code || "").slice(0, 20),
            countryCode,
          },
          ...(shipping.phone ? { phoneNumber: String(shipping.phone).slice(0, 25) } : {}),
          ...(order?.email ? { emailAddress: String(order.email).slice(0, 254) } : {}),
        },
        packages: [
          {
            weightInGrams: totalWeight,
            packageFormatIdentifier: normalizePackageFormatForService(
              packageFormatIdentifier,
              normalizedCode
            ),
            ...(dimensions
              ? {
                  dimensions: {
                    heightInMms: Math.max(1, Math.round(Number(dimensions.heightInMms || 80))),
                    widthInMms: Math.max(1, Math.round(Number(dimensions.widthInMms || 160))),
                    depthInMms: Math.max(1, Math.round(Number(dimensions.depthInMms || 220))),
                  },
                }
              : {}),
            contents,
          },
        ],
        ...(postageDetails ? { postageDetails } : {}),
        label: {
          includeLabelInResponse: Boolean(includeLabelInResponse),
          includeCN: !isUk,
          includeReturnsLabel: false,
        },
      },
    ],
  }
}

export function clearRoyalMailServicesCache() {
  cachedServices = null
}

let cachedServices: { fetchedAt: number; services: RoyalMailServiceOption[]; shippingAccountName?: string } | null = null
const SERVICES_CACHE_TTL_MS = 5 * 60 * 1000

function classifyServiceRegion(code: string, name: string): "UK" | "INTL" {
  const lower = name.toLowerCase()
  if (
    lower.includes("international") ||
    lower.includes("intl") ||
    code.startsWith("OT") ||
    code.startsWith("OL") ||
    code.startsWith("OS") ||
    code.startsWith("MP") ||
    code.startsWith("HV") ||
    code.startsWith("BY") ||
    code === "BZU"
  ) {
    return "INTL"
  }
  return "UK"
}

export async function fetchRoyalMailCarriers(
  env: NodeJS.ProcessEnv = process.env
): Promise<RoyalMailCarrier[]> {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) return []

  const res = await fetch(`${baseUrl}/carriers`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  if (!res.ok) return []
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? data : []
}

export async function fetchRoyalMailServices(
  env: NodeJS.ProcessEnv = process.env,
  forceRefresh = false
): Promise<{ services: RoyalMailServiceOption[]; shippingAccountName?: string; live: boolean }> {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) {
    return { services: FALLBACK_OBA_SERVICES as RoyalMailServiceOption[], live: false }
  }

  if (!forceRefresh && cachedServices && Date.now() - cachedServices.fetchedAt < SERVICES_CACHE_TTL_MS) {
    return {
      services: cachedServices.services,
      shippingAccountName: cachedServices.shippingAccountName,
      live: true,
    }
  }

  try {
    const res = await fetch(`${baseUrl}/services`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    })

    if (!res.ok) {
      return { services: FALLBACK_OBA_SERVICES as RoyalMailServiceOption[], live: false }
    }

    const carriersData = await res.json().catch(() => [])
    if (!Array.isArray(carriersData) || carriersData.length === 0) {
      return { services: FALLBACK_OBA_SERVICES as RoyalMailServiceOption[], live: false }
    }

    const obaCarrier =
      carriersData.find((c: any) => String(c?.carrierName || "").toLowerCase().includes("oba")) ||
      carriersData[0]
    const shippingAccountName = obaCarrier?.shippingAccountName || obaCarrier?.carrierName

    const list: RoyalMailServiceOption[] = [
      { code: "AUTO", name: "Auto (Click & Drop Rules / Default)", region: "ALL", is_default: true },
    ]
    const seen = new Set<string>(["AUTO"])

    for (const carrier of carriersData) {
      for (const svc of carrier?.services || []) {
        const code = String(svc?.serviceCode || "").trim().toUpperCase()
        if (!code || seen.has(code)) continue
        seen.add(code)
        const name = String(svc?.serviceName || code)
        list.push({
          code,
          name: `${name} (${carrier?.shippingAccountName || "OBA"})`,
          region: classifyServiceRegion(code, name),
          carrierName: carrier?.carrierName,
        })
      }
    }

    cachedServices = {
      fetchedAt: Date.now(),
      services: list,
      shippingAccountName,
    }

    return { services: list, shippingAccountName, live: true }
  } catch {
    return { services: FALLBACK_OBA_SERVICES as RoyalMailServiceOption[], live: false }
  }
}

export async function createClickAndDropOrder(
  input: CreateShipmentInput,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured"
    )
  }

  let shippingAccountName = input.shippingAccountName
  if (!shippingAccountName) {
    const svcInfo = await fetchRoyalMailServices(env)
    shippingAccountName = svcInfo.shippingAccountName
  }

  const normalizedService = normalizeRoyalMailServiceCode(input.serviceCode)
  let payload = buildClickAndDropOrderPayload({
    ...input,
    serviceCode: normalizedService,
    shippingAccountName,
  })

  let response = await fetch(`${baseUrl}/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })

  let data: any = await response.json().catch(() => ({}))
  let fallbackUsed = false

  if ((!response.ok || data.errorsCount > 0) && normalizedService !== "AUTO") {
    console.warn(
      "[CLICK & DROP RETRY]: Specific service code rejected, falling back to AUTO rules...",
      JSON.stringify(data)
    )
    fallbackUsed = true
    payload = buildClickAndDropOrderPayload({
      ...input,
      serviceCode: "AUTO",
      shippingAccountName,
    })
    response = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })
    data = await response.json().catch(() => ({}))
  }

  if (!response.ok || data.errorsCount > 0) {
    const errMsg =
      data?.failedOrders?.[0]?.errors?.[0]?.errorMessage ||
      data?.message ||
      "Failed to create shipment in Royal Mail Click & Drop"
    const err = new MedusaError(MedusaError.Types.INVALID_DATA, errMsg)
    ;(err as any).details = data
    throw err
  }

  const createdOrder = data.createdOrders?.[0]
  return {
    createdOrder,
    raw: data,
    effectiveServiceCode: fallbackUsed ? "AUTO" : normalizedService,
    fallbackUsed,
  }
}

export async function fetchClickAndDropLabel(
  orderIdentifier: string | number,
  options: { documentType?: string; includeCN?: boolean; includeReturnsLabel?: boolean } = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<{ labelBase64: string; errors: Array<{ code: string; message: string }> }> {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token || !orderIdentifier) {
    return { labelBase64: "", errors: [] }
  }

  const formattedId = formatOrderIdentifierPath(orderIdentifier)
  const query = new URLSearchParams({
    documentType: String(options.documentType || "postageLabel"),
    includeReturnsLabel: String(Boolean(options.includeReturnsLabel)),
    includeCN: String(Boolean(options.includeCN)),
  })

  const labelRes = await fetch(`${baseUrl}/orders/${formattedId}/label?${query.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/pdf, application/json",
    },
  })

  if (labelRes.ok) {
    const contentType = labelRes.headers.get("content-type") || ""
    if (contentType.includes("application/pdf")) {
      const arrayBuffer = await labelRes.arrayBuffer()
      return { labelBase64: Buffer.from(arrayBuffer).toString("base64"), errors: [] }
    }
    const jsonResp: any = await labelRes.json().catch(() => ({}))
    if (typeof jsonResp?.label === "string") {
      return { labelBase64: jsonResp.label, errors: [] }
    }
    return { labelBase64: "", errors: [] }
  }

  const errText = await labelRes.text().catch(() => "")
  if (labelRes.status === 403 || errText.includes("Forbidden")) {
    return {
      labelBase64: "",
      errors: [
        {
          code: "OBA_REQUIRED",
          message:
            "Royal Mail API label printing requires an active OBA account. Order was saved to Click & Drop.",
        },
      ],
    }
  }

  return {
    labelBase64: "",
    errors: [
      {
        code: `HTTP_${labelRes.status}`,
        message: errText || `Failed to fetch label from Click & Drop (HTTP ${labelRes.status})`,
      },
    ],
  }
}

export async function fetchClickAndDropOrderDetails(
  orderIdentifier: string | number,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token || !orderIdentifier) return null

  const formattedId = formatOrderIdentifierPath(orderIdentifier)
  const res = await fetch(`${baseUrl}/orders/${formattedId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  if (!res.ok) return null
  const data = await res.json().catch(() => null)
  return Array.isArray(data) ? data[0] : data
}

export async function updateClickAndDropOrderStatus(
  items: Array<{
    orderIdentifier?: number
    orderReference?: string
    status: "new" | "despatched"
    trackingNumber?: string
    despatchDate?: string
    shippingCarrier?: string
    shippingService?: string
  }>,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured"
    )
  }

  const res = await fetch(`${baseUrl}/orders/status`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      data?.message || `Failed to update Click & Drop order status (HTTP ${res.status})`
    )
  }
  return data
}

export async function deleteClickAndDropOrder(
  orderIdentifier: string | number,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token || !orderIdentifier) {
    return { called: false, deletedOrders: [], errors: [] }
  }

  const formattedId = formatOrderIdentifierPath(orderIdentifier)
  const res = await fetch(`${baseUrl}/orders/${formattedId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  const data = await res.json().catch(() => ({}))
  return {
    called: true,
    ok: res.ok,
    status: res.status,
    deletedOrders: data?.deletedOrders || [],
    errors: data?.errors || [],
  }
}

export async function createClickAndDropManifest(
  shippingAccountName?: string,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured"
    )
  }

  let accountName = shippingAccountName
  if (!accountName) {
    const svc = await fetchRoyalMailServices(env)
    accountName = svc.shippingAccountName
  }

  const body: Record<string, any> = {}
  if (accountName) {
    body.shippingAccountName = accountName
  }

  const res = await fetch(`${baseUrl}/manifests`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      data?.message || `Failed to create Royal Mail manifest (HTTP ${res.status})`
    )
  }

  return {
    status: res.status,
    manifests: data?.manifests || [],
    raw: data,
  }
}

export async function fetchClickAndDropManifest(
  manifestGuid: string,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = getRoyalMailConfig(env)
  if (!token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured"
    )
  }

  const res = await fetch(`${baseUrl}/manifests/${encodeURIComponent(manifestGuid)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      data?.message || `Failed to retrieve Royal Mail manifest (HTTP ${res.status})`
    )
  }
  return data
}
