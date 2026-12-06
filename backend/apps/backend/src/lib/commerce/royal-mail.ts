import { defaultCountries, MedusaError } from "@medusajs/framework/utils"

export const DEFAULT_CLICK_AND_DROP_URL = "https://api.parcel.royalmail.com/api/v1"

export type RoyalMailPackageFormatId =
  | "parcel"
  | "largeLetter"
  | "letter"
  | "smallParcel"
  | "mediumParcel"
  | "documents"

export interface PackageFormatDefinition {
  packageFormatIdentifier: RoyalMailPackageFormatId
  apiQueryFormat: "Parcel" | "LargeLetter" | "Letter" | "SmallParcel" | "MediumParcel" | "Documents"
  label: string
  maxWeightInGrams: number
  maxDimensions: {
    lengthInMms: number
    widthInMms: number
    depthInMms: number
  }
  defaultWeightInGrams: number
  defaultDimensions: {
    heightInMms: number
    widthInMms: number
    depthInMms: number
  }
  defaultIsPrimary?: boolean
}

export const ROYAL_MAIL_PACKAGE_FORMATS: readonly PackageFormatDefinition[] = [
  {
    packageFormatIdentifier: "parcel",
    apiQueryFormat: "Parcel",
    label: "Parcel",
    maxWeightInGrams: 30000,
    maxDimensions: { lengthInMms: 610, widthInMms: 460, depthInMms: 460 },
    defaultWeightInGrams: 240,
    defaultDimensions: { heightInMms: 80, widthInMms: 160, depthInMms: 220 },
    defaultIsPrimary: true,
  },
  {
    packageFormatIdentifier: "largeLetter",
    apiQueryFormat: "LargeLetter",
    label: "Large Letter",
    maxWeightInGrams: 750,
    maxDimensions: { lengthInMms: 353, widthInMms: 250, depthInMms: 25 },
    defaultWeightInGrams: 95,
    defaultDimensions: { heightInMms: 24, widthInMms: 125, depthInMms: 185 },
  },
  {
    packageFormatIdentifier: "letter",
    apiQueryFormat: "Letter",
    label: "Letter",
    maxWeightInGrams: 100,
    maxDimensions: { lengthInMms: 240, widthInMms: 165, depthInMms: 5 },
    defaultWeightInGrams: 50,
    defaultDimensions: { heightInMms: 5, widthInMms: 110, depthInMms: 220 },
  },
  {
    packageFormatIdentifier: "smallParcel",
    apiQueryFormat: "SmallParcel",
    label: "Small Parcel",
    maxWeightInGrams: 2000,
    maxDimensions: { lengthInMms: 450, widthInMms: 350, depthInMms: 160 },
    defaultWeightInGrams: 240,
    defaultDimensions: { heightInMms: 80, widthInMms: 160, depthInMms: 220 },
  },
  {
    packageFormatIdentifier: "mediumParcel",
    apiQueryFormat: "MediumParcel",
    label: "Medium Parcel",
    maxWeightInGrams: 20000,
    maxDimensions: { lengthInMms: 610, widthInMms: 460, depthInMms: 460 },
    defaultWeightInGrams: 520,
    defaultDimensions: { heightInMms: 140, widthInMms: 220, depthInMms: 300 },
  },
  {
    packageFormatIdentifier: "documents",
    apiQueryFormat: "Documents",
    label: "Documents",
    maxWeightInGrams: 2000,
    maxDimensions: { lengthInMms: 353, widthInMms: 250, depthInMms: 25 },
    defaultWeightInGrams: 100,
    defaultDimensions: { heightInMms: 10, widthInMms: 160, depthInMms: 230 },
  },
] as const

export interface PackageFormatProfile {
  packageFormatIdentifier: RoyalMailPackageFormatId
  label: string
  weightInGrams: number
  dimensions: {
    heightInMms: number
    widthInMms: number
    depthInMms: number
  }
  maxWeightInGrams: number
  maxDimensions: {
    lengthInMms: number
    widthInMms: number
    depthInMms: number
  }
  isDefault: boolean
}

export function buildPackageFormatProfiles(
  savedOverrides?: Record<
    string,
    {
      weightInGrams?: number
      dimensions?: { heightInMms?: number; widthInMms?: number; depthInMms?: number }
      isDefault?: boolean
    }
  > | null
): PackageFormatProfile[] {
  const overrides = savedOverrides || {}
  const explicitDefault = Object.entries(overrides).find(([, v]) => v?.isDefault === true)?.[0]

  return ROYAL_MAIL_PACKAGE_FORMATS.map((def) => {
    const ov = overrides[def.packageFormatIdentifier]
    return {
      packageFormatIdentifier: def.packageFormatIdentifier,
      label: def.label,
      weightInGrams: Number(ov?.weightInGrams ?? def.defaultWeightInGrams),
      dimensions: {
        heightInMms: Number(ov?.dimensions?.heightInMms ?? def.defaultDimensions.heightInMms),
        widthInMms: Number(ov?.dimensions?.widthInMms ?? def.defaultDimensions.widthInMms),
        depthInMms: Number(ov?.dimensions?.depthInMms ?? def.defaultDimensions.depthInMms),
      },
      maxWeightInGrams: def.maxWeightInGrams,
      maxDimensions: { ...def.maxDimensions },
      isDefault: explicitDefault
        ? def.packageFormatIdentifier === explicitDefault
        : Boolean(def.defaultIsPrimary),
    }
  })
}

export function getPackageFormatDefinition(
  packageFormatIdentifier: string
): PackageFormatDefinition {
  const def = ROYAL_MAIL_PACKAGE_FORMATS.find(
    (f) => f.packageFormatIdentifier === packageFormatIdentifier
  )
  if (!def) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unsupported Royal Mail packageFormatIdentifier '${packageFormatIdentifier}'. Allowed values: ${ROYAL_MAIL_PACKAGE_FORMATS.map((f) => f.packageFormatIdentifier).join(", ")}`
    )
  }
  return def
}

export function validatePackageSpec(
  packageFormatIdentifier: string,
  weightInGrams: number,
  dimensions?: { heightInMms: number; widthInMms: number; depthInMms: number }
): PackageFormatDefinition {
  const def = getPackageFormatDefinition(packageFormatIdentifier)
  const weight = Math.round(Number(weightInGrams))

  if (!Number.isFinite(weight) || weight < 1 || weight > def.maxWeightInGrams) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Weight ${weightInGrams}g is outside Royal Mail limits for '${def.label}' (1g – ${def.maxWeightInGrams}g).`
    )
  }

  if (dimensions) {
    const h = Math.round(Number(dimensions.heightInMms))
    const w = Math.round(Number(dimensions.widthInMms))
    const d = Math.round(Number(dimensions.depthInMms))
    if (!Number.isFinite(h) || !Number.isFinite(w) || !Number.isFinite(d) || h < 1 || w < 1 || d < 1) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Package dimensions (heightInMms, widthInMms, depthInMms) must be positive integers."
      )
    }

    const givenSorted = [h, w, d].sort((a, b) => b - a)
    const maxSorted = [
      def.maxDimensions.lengthInMms,
      def.maxDimensions.widthInMms,
      def.maxDimensions.depthInMms,
    ].sort((a, b) => b - a)

    if (
      givenSorted[0] > maxSorted[0] ||
      givenSorted[1] > maxSorted[1] ||
      givenSorted[2] > maxSorted[2]
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Dimensions ${h}×${w}×${d}mm exceed Royal Mail maximum for '${def.label}' (${def.maxDimensions.lengthInMms}×${def.maxDimensions.widthInMms}×${def.maxDimensions.depthInMms}mm).`
      )
    }
  }

  return def
}

export function resolveIsoCountry(countryCode: string): { alpha2: string; alpha3: string } {
  const clean = String(countryCode || "").trim().toUpperCase()
  const matched = defaultCountries.find((c) => c.alpha2 === clean || c.alpha3 === clean)
  if (!matched) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unrecognized destination country code '${countryCode}'.`
    )
  }
  return { alpha2: matched.alpha2, alpha3: matched.alpha3 }
}

export function toIsoAlpha3(countryCode: string): string {
  return resolveIsoCountry(countryCode).alpha3
}

export function isMobilePhoneForSms(phone: string | null | undefined, countryCode: string): boolean {
  if (!phone) return false
  const compact = String(phone).replace(/[\s()-]/g, "")
  if (String(countryCode).trim().toUpperCase() === "GB") {
    return /^(?:07\d{9}|\+?447\d{9})$/.test(compact)
  }
  return /^\+?[1-9]\d{7,14}$/.test(compact)
}

export interface RoyalMailConfig {
  baseUrl: string
  token: string
  defaultServiceRegisterCode?: string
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
  carrierServiceGuid: string
  carrierGuid: string
  shippingAccountName: string
}

export interface BaseOrderPayloadInput {
  order: any
  orderReference: string
  weightInGrams: number
  packageFormatIdentifier: RoyalMailPackageFormatId
  dimensions?: {
    heightInMms: number
    widthInMms: number
    depthInMms: number
  }
  specialInstructions?: string
}

export interface ApplyPostagePayloadInput extends BaseOrderPayloadInput {
  serviceCode: string
  serviceRegisterCode?: string
  shippingAccountName?: string
  existingOrderIdentifier?: string | number
}

export function getRoyalMailConfig(env: NodeJS.ProcessEnv = process.env): RoyalMailConfig {
  const baseUrl = (env.ROYAL_MAIL_CLICK_AND_DROP_URL || DEFAULT_CLICK_AND_DROP_URL).replace(
    /\/+$/,
    ""
  )
  const token = (env.CLICKANDDROP_AUTH_KEY || "").trim()
  const defaultServiceRegisterCode = (env.ROYAL_MAIL_SERVICE_REGISTER_CODE || "").trim() || undefined
  return { baseUrl, token, defaultServiceRegisterCode }
}

export function requireRoyalMailConfig(env: NodeJS.ProcessEnv = process.env): RoyalMailConfig {
  const cfg = getRoyalMailConfig(env)
  if (!cfg.token) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Click & Drop API key (CLICKANDDROP_AUTH_KEY) is not configured."
    )
  }
  return cfg
}

export function formatOrderIdentifierPath(identifier: string | number): string {
  const raw = String(identifier).trim()
  if (!raw) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail orderIdentifier is required."
    )
  }
  if (/^\d+$/.test(raw)) {
    return raw
  }
  const clean = raw.replace(/^"+|"+$/g, "")
  return encodeURIComponent(`"${clean}"`)
}

function roundCurrency(value: unknown): number {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.round(num * 100) / 100
}

export interface FetchServicesQuery {
  countryCode?: string
  postcode?: string
  packageFormatIdentifier?: string
  weightInGrams?: number
  shippingAccountName?: string
}

export async function fetchRoyalMailCarriers(
  env: NodeJS.ProcessEnv = process.env
): Promise<RoyalMailCarrier[]> {
  const { baseUrl, token } = requireRoyalMailConfig(env)

  const res = await fetch(`${baseUrl}/carriers`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Royal Mail GET /carriers failed (HTTP ${res.status}): ${errText || res.statusText}`
    )
  }

  const data = await res.json()
  if (!Array.isArray(data)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Unexpected response format from Royal Mail GET /carriers."
    )
  }
  return data
}

export async function fetchRoyalMailServices(
  filter: FetchServicesQuery = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<{ services: RoyalMailServiceOption[]; shippingAccountName: string }> {
  const { baseUrl, token } = requireRoyalMailConfig(env)
  const params = new URLSearchParams()

  if (filter.countryCode) {
    const alpha3 = toIsoAlpha3(filter.countryCode)
    params.set("destinationCountryCode", alpha3)

    if (alpha3 === "GBR") {
      const postcode = String(filter.postcode || "").trim()
      if (!postcode) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Destination postcode is required by Royal Mail for UK (GBR) shipments."
        )
      }
      params.set("destinationPostcode", postcode)
    }

    if (filter.packageFormatIdentifier) {
      const def = getPackageFormatDefinition(filter.packageFormatIdentifier)
      params.set("packagingFormat", def.apiQueryFormat)
    }

    if (filter.weightInGrams !== undefined) {
      const weight = Math.round(Number(filter.weightInGrams))
      if (!Number.isFinite(weight) || weight < 1) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Package weight must be at least 1 gram."
        )
      }
      params.set("packageWeight", String(weight))
    }
  }

  if (filter.shippingAccountName) {
    params.set("shippingAccountName", filter.shippingAccountName)
  }

  const qs = params.toString()
  const res = await fetch(`${baseUrl}/services${qs ? `?${qs}` : ""}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  if (!res.ok) {
    const errBody = await res.json().catch(() => null)
    const msg =
      errBody?.message ||
      (typeof errBody === "string" ? errBody : null) ||
      `Royal Mail GET /services failed (HTTP ${res.status})`
    throw new MedusaError(MedusaError.Types.INVALID_DATA, msg)
  }

  const carriersData = await res.json()
  if (!Array.isArray(carriersData) || carriersData.length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "No active carriers or shipping accounts returned by Royal Mail GET /services."
    )
  }

  const obaCarrier =
    carriersData.find((c: any) => String(c?.shippingAccountName || "").toLowerCase().includes("oba")) ||
    carriersData[0]
  const shippingAccountName = String(obaCarrier?.shippingAccountName || "").trim()

  const list: RoyalMailServiceOption[] = []
  const seen = new Set<string>()

  for (const carrier of carriersData) {
    const acct = String(carrier?.shippingAccountName || "").trim()
    const cGuid = String(carrier?.carrierGuid || "").trim()
    for (const svc of carrier?.services || []) {
      const code = String(svc?.serviceCode || "").trim().toUpperCase()
      if (!code || seen.has(`${acct}:${code}`)) continue
      seen.add(`${acct}:${code}`)
      list.push({
        code,
        name: String(svc?.serviceName || code),
        carrierServiceGuid: String(svc?.carrierServiceGuid || ""),
        carrierGuid: cGuid,
        shippingAccountName: acct,
      })
    }
  }

  return { services: list, shippingAccountName }
}

/**
 * Builds a strict Royal Mail Click & Drop Public API v1 CreateOrdersRequest payload.
 * - When `postage` is omitted (Step 1): imports the order into Click & Drop in 'New' status.
 * - When `postage` is provided (Step 2): creates the order with explicit `postageDetails`
 *   and `label.includeLabelInResponse = false` so it enters 'Postage Applied' status.
 */
export function buildClickAndDropOrderPayload(
  input: BaseOrderPayloadInput & {
    serviceCode?: string
    serviceRegisterCode?: string
    shippingAccountName?: string
  },
  defaultServiceRegisterCode?: string
) {
  const {
    order,
    orderReference,
    serviceCode,
    serviceRegisterCode,
    shippingAccountName,
    weightInGrams,
    packageFormatIdentifier,
    dimensions,
    specialInstructions,
  } = input

  validatePackageSpec(packageFormatIdentifier, weightInGrams, dimensions)

  const shipping = order?.shipping_address
  if (!shipping) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Order is missing a shipping address."
    )
  }

  const addressLine1 = String(shipping.address_1 || "").trim()
  const city = String(shipping.city || "").trim()
  const countryCode = String(shipping.country_code || "").trim().toUpperCase()
  const postcode = String(shipping.postal_code || "").trim()

  if (!addressLine1 || !city || !countryCode) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Recipient shipping address requires address_1, city, and country_code."
    )
  }

  const { alpha2, alpha3 } = resolveIsoCountry(countryCode)
  const isUk = alpha3 === "GBR"

  if (isUk && !postcode) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "A valid UK postcode is required on the shipping address."
    )
  }

  const fullName = `${shipping.first_name || ""} ${shipping.last_name || ""}`.trim()
  if (!fullName && !shipping.company) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Recipient name or company name is required on the shipping address."
    )
  }

  const items = Array.isArray(order?.items) ? order.items : []
  if (items.length === 0) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Order has no line items to declare in shipment contents."
    )
  }

  if (!order?.currency_code) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Order is missing currency_code."
    )
  }

  const totalWeight = Math.round(Number(weightInGrams))
  const totalItemUnits = items.reduce(
    (sum: number, it: any) => sum + Math.max(1, Math.round(Number(it?.quantity || 1))),
    0
  )
  const perUnitWeight = Math.max(1, Math.floor(totalWeight / totalItemUnits))

  const contents = items.map((it: any) => {
    const itemTitle = String(it?.title || "").trim()
    if (!itemTitle) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Order line item '${it?.id || "unknown"}' is missing a product title.`
      )
    }
    const rawSku = String(it?.variant_sku || it?.metadata?.sku || "").trim()
    const manufacturerRef = String(rawSku || it?.variant_id || it?.id || "").trim().slice(0, 50)

    return {
      name: itemTitle.slice(0, 800),
      ...(rawSku ? { SKU: rawSku.slice(0, 100) } : {}),
      ...(manufacturerRef ? { NonStandardisedManufacturerId: manufacturerRef } : {}),
      quantity: Math.max(1, Math.round(Number(it?.quantity || 1))),
      unitValue: roundCurrency(it?.unit_price ?? 0),
      unitWeightInGrams: perUnitWeight,
      ...(!isUk
        ? {
            customsDescription: itemTitle.slice(0, 255),
            customsCode: String(it?.metadata?.hs_code || "29371900").slice(0, 10),
            originCountryCode: "GB",
            customsDeclarationCategory: "saleOfGoods" as const,
          }
        : {}),
    }
  })

  const rawShippingAmount = order?.shipping_methods?.[0]?.amount
  const shippingCostCharged =
    rawShippingAmount !== undefined && rawShippingAmount !== null
      ? roundCurrency(rawShippingAmount)
      : 0

  let postageBlock: Record<string, any> = {}
  if (serviceCode !== undefined) {
    const cleanServiceCode = String(serviceCode).trim().toUpperCase()
    if (!cleanServiceCode || cleanServiceCode === "AUTO") {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "An explicit Royal Mail OBA serviceCode is required when applying postage."
      )
    }
    const registerCode = (serviceRegisterCode || defaultServiceRegisterCode || "").trim()
    postageBlock = {
      postageDetails: {
        serviceCode: cleanServiceCode,
        ...(shippingAccountName ? { shippingAccountName: shippingAccountName.slice(0, 50) } : {}),
        ...(registerCode ? { serviceRegisterCode: registerCode.slice(0, 2) } : {}),
        sendNotificationsTo: "recipient" as const,
        receiveEmailNotification: Boolean(order?.email),
        receiveSmsNotification: isMobilePhoneForSms(shipping.phone, alpha2),
      },
      label: {
        includeLabelInResponse: false,
        includeCN: !isUk,
        includeReturnsLabel: false,
      },
    }
  }

  return {
    items: [
      {
        orderReference: String(orderReference).slice(0, 40),
        isRecipientABusiness: Boolean(shipping.company && String(shipping.company).trim()),
        orderDate: order?.created_at
          ? new Date(order.created_at).toISOString()
          : new Date().toISOString(),
        subtotal: roundCurrency(order?.subtotal ?? 0),
        shippingCostCharged,
        total: roundCurrency(order?.total ?? 0),
        currencyCode: String(order.currency_code).toUpperCase().slice(0, 3),
        ...(!isUk ? { customsDeclarationCategory: "eCommerceSaleOfGoods" as const } : {}),
        ...(specialInstructions ? { specialInstructions: String(specialInstructions).slice(0, 500) } : {}),
        recipient: {
          address: {
            ...(fullName ? { fullName: fullName.slice(0, 210) } : {}),
            ...(shipping.company ? { companyName: String(shipping.company).slice(0, 100) } : {}),
            addressLine1: addressLine1.slice(0, 100),
            ...(shipping.address_2 ? { addressLine2: String(shipping.address_2).slice(0, 100) } : {}),
            city: city.slice(0, 100),
            ...(shipping.province ? { county: String(shipping.province).slice(0, 100) } : {}),
            ...(postcode ? { postcode: postcode.slice(0, 20) } : {}),
            countryCode: alpha2,
          },
          ...(shipping.phone ? { phoneNumber: String(shipping.phone).slice(0, 25) } : {}),
          ...(order?.email ? { emailAddress: String(order.email).slice(0, 254) } : {}),
        },
        packages: [
          {
            weightInGrams: totalWeight,
            packageFormatIdentifier,
            ...(dimensions
              ? {
                  dimensions: {
                    heightInMms: Math.round(Number(dimensions.heightInMms)),
                    widthInMms: Math.round(Number(dimensions.widthInMms)),
                    depthInMms: Math.round(Number(dimensions.depthInMms)),
                  },
                }
              : {}),
            contents,
          },
        ],
        ...postageBlock,
      },
    ],
  }
}

async function postOrdersToClickAndDrop(
  payload: Record<string, any>,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = requireRoyalMailConfig(env)

  const response = await fetch(`${baseUrl}/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  })

  const data: any = await response.json().catch(() => ({}))

  if (!response.ok || (Number(data?.errorsCount) || 0) > 0 || !data?.createdOrders?.length) {
    const failedErrors: any[] = data?.failedOrders?.[0]?.errors || []
    const detailedMessages = failedErrors
      .map((e: any) => {
        const fieldInfo =
          Array.isArray(e?.fields) && e.fields.length > 0
            ? ` [${e.fields.map((f: any) => `${f.fieldName}: ${f.value}`).join(", ")}]`
            : ""
        return `${e?.errorMessage || e?.message || "Validation error"}${fieldInfo}`
      })
      .filter(Boolean)

    const errMsg =
      detailedMessages.join("; ") ||
      data?.message ||
      `Royal Mail POST /orders failed (HTTP ${response.status})`

    const err = new MedusaError(MedusaError.Types.INVALID_DATA, errMsg)
    ;(err as any).details = data
    throw err
  }

  const createdOrder = data.createdOrders[0]
  if (!createdOrder?.orderIdentifier) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail POST /orders did not return a valid orderIdentifier."
    )
  }

  return { createdOrder, raw: data }
}

/**
 * STEP 1: Creates the order in Royal Mail Click & Drop in 'New' status (without postageDetails)
 * and verifies the created order via GET /orders/{orderIdentifier}.
 */
export async function createClickAndDropDraftOrder(
  input: BaseOrderPayloadInput,
  env: NodeJS.ProcessEnv = process.env
) {
  const payload = buildClickAndDropOrderPayload(input)
  const { createdOrder } = await postOrdersToClickAndDrop(payload, env)

  // Verify Step 1 on Royal Mail Click & Drop
  const verifiedOrder = await fetchClickAndDropOrderDetails(createdOrder.orderIdentifier, env)
  if (Number(verifiedOrder.orderIdentifier) !== Number(createdOrder.orderIdentifier)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Step 1 verification failed: returned orderIdentifier mismatch."
    )
  }

  return {
    orderIdentifier: Number(verifiedOrder.orderIdentifier),
    orderReference: String(verifiedOrder.orderReference || input.orderReference),
    createdOn: String(verifiedOrder.createdOn || createdOrder.createdOn || new Date().toISOString()),
    verifiedAt: new Date().toISOString(),
  }
}

/**
 * STEP 2: Verifies OBA service eligibility against Royal Mail GET /services,
 * replaces the Step 1 'New' draft with a postaged order (`postageDetails` + `includeLabelInResponse: false`),
 * and verifies the postaged order on Royal Mail via GET /orders/{orderIdentifier}.
 */
export async function applyClickAndDropPostage(
  input: ApplyPostagePayloadInput,
  env: NodeJS.ProcessEnv = process.env
) {
  const { defaultServiceRegisterCode } = requireRoyalMailConfig(env)
  const cleanServiceCode = String(input.serviceCode || "").trim().toUpperCase()
  if (!cleanServiceCode || cleanServiceCode === "AUTO") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Select an explicit Royal Mail OBA service to apply postage."
    )
  }

  const shipping = input.order?.shipping_address || {}
  const eligible = await fetchRoyalMailServices(
    {
      countryCode: shipping.country_code,
      postcode: shipping.postal_code,
      packageFormatIdentifier: input.packageFormatIdentifier,
      weightInGrams: input.weightInGrams,
      shippingAccountName: input.shippingAccountName,
    },
    env
  )

  const matchedService = eligible.services.find((s) => s.code === cleanServiceCode)
  if (!matchedService) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Service '${cleanServiceCode}' is not eligible on Royal Mail OBA for package format '${input.packageFormatIdentifier}' (${input.weightInGrams}g) to ${shipping.country_code || ""} ${shipping.postal_code || ""}.`
    )
  }

  const shippingAccountName = matchedService.shippingAccountName || eligible.shippingAccountName
  const postagedPayload = buildClickAndDropOrderPayload(
    {
      ...input,
      serviceCode: cleanServiceCode,
      shippingAccountName,
    },
    defaultServiceRegisterCode
  )

  // Remove the un-postaged Step 1 'New' order before submitting the postaged order
  let deletedStep1 = false
  if (input.existingOrderIdentifier) {
    await deleteClickAndDropOrder(input.existingOrderIdentifier, env)
    deletedStep1 = true
  }

  let createdOrder: any
  try {
    const postRes = await postOrdersToClickAndDrop(postagedPayload, env)
    createdOrder = postRes.createdOrder
  } catch (postErr: any) {
    // Compensation: if Step 1 draft was deleted and POST with postage failed, restore un-postaged Step 1 draft
    if (deletedStep1) {
      const draftPayload = buildClickAndDropOrderPayload({
        order: input.order,
        orderReference: input.orderReference,
        weightInGrams: input.weightInGrams,
        packageFormatIdentifier: input.packageFormatIdentifier,
        dimensions: input.dimensions,
        specialInstructions: input.specialInstructions,
      })
      const restored = await postOrdersToClickAndDrop(draftPayload, env).catch(() => null)
      if (restored?.createdOrder?.orderIdentifier && postErr && typeof postErr === "object") {
        postErr.restoredOrderIdentifier = Number(restored.createdOrder.orderIdentifier)
      }
    }
    throw postErr
  }

  // Verify Step 2 on Royal Mail Click & Drop
  const verifiedOrder = await fetchClickAndDropOrderDetails(createdOrder.orderIdentifier, env)
  const trackingNumber = String(
    verifiedOrder?.trackingNumber ||
      verifiedOrder?.packages?.[0]?.trackingNumber ||
      createdOrder?.trackingNumber ||
      createdOrder?.packages?.[0]?.trackingNumber ||
      ""
  ).trim()

  return {
    orderIdentifier: Number(verifiedOrder.orderIdentifier),
    orderReference: String(verifiedOrder.orderReference || input.orderReference),
    shippingAccountName,
    serviceCode: cleanServiceCode,
    serviceName: matchedService.name,
    trackingNumber,
    createdOn: String(verifiedOrder.createdOn || createdOrder.createdOn || new Date().toISOString()),
    verifiedAt: new Date().toISOString(),
  }
}

/**
 * STEP 3: Generates the official 6x4 OBA PDF label (`GET /orders/{orderIdentifiers}/label`),
 * verifies `%PDF-` signature, and returns base64 PDF content.
 */
export async function generateClickAndDropLabel(
  orderIdentifier: string | number,
  options: {
    documentType?: "postageLabel" | "despatchNote" | "CN22" | "CN23" | "commercialInvoice"
    includeCN?: boolean
    includeReturnsLabel?: boolean
    includeCommercialInvoice?: boolean
  } = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<{ labelBase64: string }> {
  const { baseUrl, token } = requireRoyalMailConfig(env)
  const formattedId = formatOrderIdentifierPath(orderIdentifier)
  const documentType = options.documentType || "postageLabel"

  const query = new URLSearchParams({
    documentType,
  })
  if (documentType === "postageLabel") {
    query.set("includeReturnsLabel", String(Boolean(options.includeReturnsLabel)))
    if (options.includeCN !== undefined) {
      query.set("includeCN", String(Boolean(options.includeCN)))
    }
    if (options.includeCommercialInvoice !== undefined) {
      query.set("includeCommercialInvoice", String(Boolean(options.includeCommercialInvoice)))
    }
  }

  const labelRes = await fetch(`${baseUrl}/orders/${formattedId}/label?${query.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/pdf, application/json",
    },
  })

  if (!labelRes.ok) {
    const rawText = await labelRes.text().catch(() => "")
    let parsedMsg = ""
    try {
      const parsed = JSON.parse(rawText)
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsedMsg = parsed.map((e: any) => e?.message || e?.code).filter(Boolean).join("; ")
      } else if (parsed?.message) {
        parsedMsg = parsed.message
      }
    } catch {
      parsedMsg = rawText
    }

    throw new MedusaError(
      labelRes.status === 404 ? MedusaError.Types.NOT_FOUND : MedusaError.Types.INVALID_DATA,
      parsedMsg || `Royal Mail label generation failed (HTTP ${labelRes.status}).`
    )
  }

  let buf: Buffer | null = null
  const contentType = labelRes.headers.get("content-type") || ""
  if (contentType.includes("application/pdf")) {
    const arrayBuffer = await labelRes.arrayBuffer()
    buf = Buffer.from(arrayBuffer)
  } else {
    const jsonResp: any = await labelRes.json().catch(() => null)
    if (typeof jsonResp?.label === "string" && jsonResp.label.trim()) {
      buf = Buffer.from(jsonResp.label.trim(), "base64")
    }
  }

  if (!buf || buf.length < 5 || buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Royal Mail Step 3 verification failed: response is not a valid PDF document."
    )
  }

  return { labelBase64: buf.toString("base64") }
}

export async function fetchClickAndDropOrderDetails(
  orderIdentifier: string | number,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = requireRoyalMailConfig(env)
  const formattedId = formatOrderIdentifierPath(orderIdentifier)

  const res = await fetch(`${baseUrl}/orders/${formattedId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    throw new MedusaError(
      res.status === 404 ? MedusaError.Types.NOT_FOUND : MedusaError.Types.INVALID_DATA,
      `Royal Mail GET /orders/${orderIdentifier} failed (HTTP ${res.status}): ${errText || res.statusText}`
    )
  }

  const data = await res.json()
  const record = Array.isArray(data) ? data[0] : data
  if (!record) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order '${orderIdentifier}' was not found in Royal Mail Click & Drop.`
    )
  }
  return record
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
  const { baseUrl, token } = requireRoyalMailConfig(env)

  const res = await fetch(`${baseUrl}/orders/status`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    body: JSON.stringify({ items }),
  })

  const data: any = await res.json().catch(() => ({}))
  if (!res.ok || (Array.isArray(data?.errors) && data.errors.length > 0)) {
    const itemErr = Array.isArray(data?.errors)
      ? data.errors.map((e: any) => e?.message || e?.code).filter(Boolean).join("; ")
      : ""
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      itemErr || data?.message || `Failed to update Click & Drop order status (HTTP ${res.status})`
    )
  }
  return data
}

export async function deleteClickAndDropOrder(
  orderIdentifier: string | number,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = requireRoyalMailConfig(env)
  const formattedId = formatOrderIdentifierPath(orderIdentifier)

  const res = await fetch(`${baseUrl}/orders/${formattedId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  const data: any = await res.json().catch(() => ({}))
  if (!res.ok && res.status !== 404) {
    const delErr = Array.isArray(data?.errors)
      ? data.errors.map((e: any) => e?.message || e?.code).filter(Boolean).join("; ")
      : ""
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      delErr || data?.message || `Failed to delete Click & Drop order '${orderIdentifier}' (HTTP ${res.status})`
    )
  }

  return {
    deletedOrders: data?.deletedOrders || [],
    errors: data?.errors || [],
  }
}

export async function createClickAndDropManifest(
  shippingAccountName?: string,
  env: NodeJS.ProcessEnv = process.env
) {
  const { baseUrl, token } = requireRoyalMailConfig(env)

  let accountName = shippingAccountName
  if (!accountName) {
    const carriers = await fetchRoyalMailCarriers(env)
    const activeCarrier =
      carriers.find((c) => c.carrierStatus === "Active" && c.carrierType === "RoyalMailOba") ||
      carriers[0]
    accountName = activeCarrier?.shippingAccountName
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
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  })

  const data: any = await res.json().catch(() => ({}))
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
  const { baseUrl, token } = requireRoyalMailConfig(env)

  const res = await fetch(`${baseUrl}/manifests/${encodeURIComponent(manifestGuid)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  })

  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      data?.message || `Failed to retrieve Royal Mail manifest (HTTP ${res.status})`
    )
  }
  return data
}
