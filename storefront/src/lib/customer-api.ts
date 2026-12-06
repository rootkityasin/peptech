export const PUBLISHABLE_KEY = (process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "").trim()
if (!PUBLISHABLE_KEY && typeof window !== "undefined") {
  console.warn("[PEPTECH WARNING] Missing NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY environment variable. Store API requests will be rejected by Medusa.")
}

/**
 * Dynamically resolves the Medusa backend URL.
 * In a browser environment on production domains (e.g., https://peptech.bio),
 * returns https://admin.peptech.bio directly (where Medusa is hosted), bypassing
 * hanging Next.js reverse proxies on containerized hosts like Hostinger.
 * In local development, returns "" to use same-origin Next.js dev rewrites.
 */
export function getBackendUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  if (envUrl) {
    return envUrl.replace(/\/$/, "")
  }

  if (typeof window !== "undefined") {
    const origin = window.location.origin
    // In production browser, connect directly to the live Medusa API
    if (!origin.includes("localhost") && !origin.includes("127.0.0.1")) {
      return "https://admin.peptech.bio"
    }
    return "http://localhost:9000"
  }

  if (process.env.MEDUSA_BACKEND_URL) return process.env.MEDUSA_BACKEND_URL.replace(/\/$/, "")

  if (process.env.NODE_ENV === "production") {
    return "https://admin.peptech.bio"
  }

  return "http://localhost:9000"
}

/**
 * Resilient fetch wrapper with dual-redundant failover and timeout protection.
 * If the direct connection to https://admin.peptech.bio drops or times out (e.g. regional CDN routing issues),
 * it seamlessly switches to the Next.js reverse proxy (/auth/*, /store/*), ensuring 100% uptime.
 */
async function fetchWithTimeout(endpointPath: string, options: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const isFullPath = endpointPath.startsWith("http://") || endpointPath.startsWith("https://")
  const primaryUrl = isFullPath ? endpointPath : `${getBackendUrl()}${endpointPath}`

  // Determine alternate URL for automatic regional failover
  let fallbackUrl: string | null = null
  if (typeof window !== "undefined") {
    const origin = window.location.origin
    if (!origin.includes("localhost") && !origin.includes("127.0.0.1")) {
      const cleanPath = isFullPath ? (new URL(endpointPath).pathname + new URL(endpointPath).search) : endpointPath
      // If primary is admin.peptech.bio, fallback to same-origin relative path (Next.js server proxy)
      if (primaryUrl.includes("admin.peptech.bio")) {
        fallbackUrl = cleanPath
      } else {
        fallbackUrl = `https://admin.peptech.bio${cleanPath}`
      }
    }
  }

  // Attempt primary endpoint with a fast 4.5s check if fallback exists
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), fallbackUrl ? 4500 : timeoutMs)
    const res = await fetch(primaryUrl, {
      ...options,
      signal: options.signal || controller.signal,
    })
    clearTimeout(timer)
    return res
  } catch (err: any) {
    if (!fallbackUrl || (options.method && options.method !== "GET")) {
      throw err
    }
    console.warn(`[PEPTECH FAILOVER] Primary connection to ${primaryUrl} failed/timed out. Falling back to ${fallbackUrl}...`)
    const controllerFallback = new AbortController()
    const timerFallback = setTimeout(() => controllerFallback.abort(), timeoutMs)
    try {
      const res = await fetch(fallbackUrl, {
        ...options,
        signal: options.signal || controllerFallback.signal,
      })
      return res
    } finally {
      clearTimeout(timerFallback)
    }
  }
}

export interface CustomerAddress {
  id: string
  address_name?: string | null
  is_default_shipping?: boolean
  is_default_billing?: boolean
  company?: string | null
  first_name?: string | null
  last_name?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  country_code?: string | null
  province?: string | null
  postal_code?: string | null
  phone?: string | null
  metadata?: Record<string, unknown> | null
  created_at?: string
  updated_at?: string
}

export interface CustomerMetadata {
  role?: string
  title?: string
  avatar_url?: string | null
  member_since?: string
  customer_id_code?: string
  [key: string]: unknown
}

export interface Customer {
  id: string
  email: string
  first_name?: string | null
  last_name?: string | null
  phone?: string | null
  company_name?: string | null
  has_account?: boolean
  metadata?: CustomerMetadata | null
  addresses?: CustomerAddress[]
  created_at?: string
  updated_at?: string
}

export interface CustomerLoginResponse {
  token: string
}

export interface CustomerRegisterPayload {
  email: string
  password: string
  first_name: string
  last_name: string
  company_name?: string
  phone?: string
  metadata?: CustomerMetadata
}

export interface CustomerUpdatePayload {
  first_name?: string
  last_name?: string
  phone?: string
  company_name?: string
  metadata?: CustomerMetadata
}

export interface CustomerAddressPayload {
  address_name?: string
  first_name?: string
  last_name?: string
  company?: string
  address_1: string
  address_2?: string
  city: string
  province?: string
  country_code: string
  postal_code: string
  phone?: string
  is_default_shipping?: boolean
  is_default_billing?: boolean
}

/**
 * Log in customer with email and password via Medusa 2.0 Auth API
 */
export async function loginCustomer(email: string, password: string): Promise<string> {
  if (!PUBLISHABLE_KEY) {
    throw new Error("Storefront publishable API key is missing (NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY). Restart the storefront after updating the root .env file.")
  }

  try {
    const response = await fetchWithTimeout(`${getBackendUrl()}/auth/customer/emailpass`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": PUBLISHABLE_KEY,
      },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    }, 8000)

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      const msg = errorData.message || ""
      if (response.status === 401 || msg.toLowerCase().includes("invalid") || msg.toLowerCase().includes("unauthorized")) {
        throw new Error("Invalid email or password. Please verify your details or reset your password.")
      }
      throw new Error(msg || "Authentication failed. Please check your credentials and try again.")
    }

    const data = await response.json()
    if (!data.token) {
      throw new Error("Authentication token was not returned by server.")
    }
    return data.token
  } catch (err: any) {
    if (err.name === "AbortError") {
      throw new Error("Connection timed out while contacting PEPTECH server. Please try again.")
    }
    if (err.message && !err.message.includes("fetch") && !err.message.includes("Failed to fetch")) {
      throw err
    }
    throw new Error("Unable to connect to the authentication server. Please check your network or try again shortly.")
  }
}

/**
 * Register a new customer via Medusa 2.0 Auth & Customer Store API
 */
export async function registerCustomer(payload: CustomerRegisterPayload): Promise<{ token: string; customer: Customer }> {
  if (!PUBLISHABLE_KEY) {
    throw new Error("Storefront publishable API key is missing (NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY). Please configure it in your environment.")
  }
  const normalizedEmail = payload.email.trim().toLowerCase()
  try {
    // Step 1: Register auth identity
    const authResponse = await fetchWithTimeout(`${getBackendUrl()}/auth/customer/emailpass/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": PUBLISHABLE_KEY,
      },
      body: JSON.stringify({
        email: normalizedEmail,
        password: payload.password,
      }),
    }, 8000)

    if (!authResponse.ok) {
      const errorData = await authResponse.json().catch(() => ({}))
      const msg = errorData.message || ""
      if (
        authResponse.status === 400 ||
        msg.toLowerCase().includes("already exists") ||
        msg.toLowerCase().includes("identity")
      ) {
        throw new Error("An account is already registered with this email. Please sign in with your password instead.")
      }
      throw new Error(msg || "Registration failed. Please review your details and try again.")
    }

    const authData = await authResponse.json()
    const tempToken = authData.token
    if (!tempToken) {
      throw new Error("Registration token was not returned.")
    }

    // Generate a research customer ID code if not provided
    const generatedCustCode = `#PEP-CUST-${Math.floor(1000 + Math.random() * 9000)}`
    const now = new Date()
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    const memberSince = `${monthNames[now.getMonth()]} ${now.getFullYear()}`

    // Step 2: Create customer record linked to this identity
    const custResponse = await fetchWithTimeout(`${getBackendUrl()}/store/customers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${tempToken}`,
        "x-publishable-api-key": PUBLISHABLE_KEY,
      },
      body: JSON.stringify({
        email: normalizedEmail,
        first_name: payload.first_name.trim(),
        last_name: payload.last_name.trim(),
        company_name: (payload.company_name || "").trim(),
        phone: payload.phone ? payload.phone.trim() : null,
        metadata: {
          role: "Customer Account",
          avatar_url: payload.metadata?.avatar_url || null,
          member_since: memberSince,
          customer_id_code: generatedCustCode,
          compliance_ack: payload.metadata?.compliance_ack === true,
          compliance_version: "signup-v2",
          registered_via: "PEPTECH Storefront Portal",
        },
      }),
    })

    if (!custResponse.ok) {
      const err = await custResponse.json().catch(() => ({}))
      throw new Error(err.message || "Could not complete customer profile creation.")
    }

    const custData = await custResponse.json()

    // Step 3: Re-authenticate to ensure token contains full customer actor_id
    let activeToken = tempToken
    try {
      activeToken = await loginCustomer(normalizedEmail, payload.password)
    } catch {
      // Keep tempToken
    }

    // Step 4: Retrieve fully loaded customer object with addresses
    let fullCustomer = custData.customer
    try {
      fullCustomer = await getCustomerMe(activeToken)
    } catch {
      // Keep custData.customer
    }

    return { token: activeToken, customer: fullCustomer }
  } catch (err: any) {
    if (err.name === "AbortError") {
      throw new Error("Connection timed out while registering account. Please try again.")
    }
    if (err.message && !err.message.includes("fetch") && !err.message.includes("Failed to fetch")) {
      throw err
    }
    throw new Error("Unable to connect to the registration server. Please verify your connection or try again.")
  }
}

/**
 * Retrieve the current authenticated customer and addresses
 */
export async function getCustomerMe(token: string): Promise<Customer> {
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me?fields=*addresses,+addresses.*`, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${token}`,
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    const backendMessage = typeof errorData.message === "string" ? errorData.message : ""
    if (response.status === 401 || response.status === 403) {
      throw new Error(backendMessage || "Session expired or invalid. Please sign in again.")
    }
    throw new Error(backendMessage || `Unable to retrieve customer session (${response.status}).`)
  }

  const data = await response.json()
  const customer: Customer = data.customer

  // Medusa 2.0 fallback: if addresses list is empty, query /store/customers/me/addresses directly
  if (!customer.addresses || customer.addresses.length === 0) {
    try {
      const addrRes = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me/addresses`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${token}`,
          "x-publishable-api-key": PUBLISHABLE_KEY,
        },
      })
      if (addrRes.ok) {
        const addrData = await addrRes.json()
        if (Array.isArray(addrData.addresses) && addrData.addresses.length > 0) {
          customer.addresses = addrData.addresses
        }
      }
    } catch {}
  }

  return customer
}

/**
 * Update the current authenticated customer profile
 */
export async function updateCustomerMe(token: string, payload: CustomerUpdatePayload): Promise<Customer> {
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    throw new Error(errorData.message || "Failed to update profile details.")
  }

  const data = await response.json()
  return data.customer
}

/**
 * Add a new shipping/billing address to the authenticated customer
 */
export async function addCustomerAddress(token: string, address: CustomerAddressPayload): Promise<CustomerAddress> {
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me/addresses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
    body: JSON.stringify(address),
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    throw new Error(errorData.message || "Failed to add delivery address.")
  }

  const data = await response.json()
  if (data.address) return data.address
  if (Array.isArray(data.customer?.addresses)) {
    const addrs = data.customer.addresses
    const matched = addrs.find((a: any) =>
      a.address_1 === address.address_1 &&
      a.postal_code === address.postal_code
    ) || addrs[addrs.length - 1]
    if (matched) return matched
  }
  return data
}

/**
 * Delete a customer address
 */
export async function deleteCustomerAddress(token: string, addressId: string): Promise<void> {
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me/addresses/${addressId}`, {
    method: "DELETE",
    headers: {
      "Authorization": `Bearer ${token}`,
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    throw new Error(errorData.message || "Failed to delete address.")
  }
}

/**
 * Fetch all saved delivery addresses for the authenticated customer
 */
export async function getCustomerAddresses(token: string): Promise<CustomerAddress[]> {
  try {
    const response = await fetchWithTimeout(`${getBackendUrl()}/store/customers/me/addresses`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`,
        "x-publishable-api-key": PUBLISHABLE_KEY,
      },
    })
    if (!response.ok) return []
    const data = await response.json()
    return Array.isArray(data.addresses) ? data.addresses : []
  } catch {
    return []
  }
}

/**
 * Fetch authenticated customer's order history from Medusa 2.0 PostgreSQL database
 */
const ordersMemoryCache = new Map<string, { data: any[]; timestamp: number }>()
const ORDERS_CACHE_TTL_MS = 15000 // 15 seconds in-memory TTL

export function clearOrdersMemoryCache(): void {
  ordersMemoryCache.clear()
}

export async function getCustomerOrders(
  token?: string,
  customerId?: string,
  email?: string,
  forceRefresh = false
): Promise<any[]> {
  try {
    const cacheKey = `${customerId || ""}_${token ? token.slice(-16) : ""}`
    if (!forceRefresh && cacheKey) {
      const cached = ordersMemoryCache.get(cacheKey)
      if (cached && Date.now() - cached.timestamp < ORDERS_CACHE_TTL_MS) {
        return cached.data
      }
    }

    const params = new URLSearchParams()
    if (customerId) params.append("customer_id", customerId)

    const headers: Record<string, string> = {
      "x-publishable-api-key": PUBLISHABLE_KEY,
    }
    if (token) {
      headers["Authorization"] = `Bearer ${token}`
    }

    // Attempt custom order lookup directly connected to Medusa 2.0 PostgreSQL Order Module
    const customResponse = await fetchWithTimeout(`${getBackendUrl()}/store/custom/orders?${params.toString()}`, {
      method: "GET",
      headers,
    })

    if (customResponse.ok) {
      const data = await customResponse.json()
      if (Array.isArray(data.orders)) {
        if (cacheKey) {
          ordersMemoryCache.set(cacheKey, { data: data.orders, timestamp: Date.now() })
        }
        return data.orders
      }
    }

    // Fallback to standard Medusa store orders if authenticated with bearer token
    if (token) {
      const response = await fetchWithTimeout(`${getBackendUrl()}/store/orders?fields=*items,*items.variant,*shipping_address`, {
        method: "GET",
        headers,
      })
      if (response.ok) {
        const data = await response.json()
        const orders = data.orders || []
        if (cacheKey) {
          ordersMemoryCache.set(cacheKey, { data: orders, timestamp: Date.now() })
        }
        return orders
      }
    }

    return []
  } catch (err) {
    console.warn("Failed to fetch customer orders from Medusa:", err)
    return []
  }
}

/**
 * Create a new real order in Medusa 2.0 PostgreSQL database linked to customer account
 */
export async function createStoreOrder(payload: any, token?: string): Promise<{ order: any }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-publishable-api-key": PUBLISHABLE_KEY,
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`
  }

  const response = await fetchWithTimeout(`${getBackendUrl()}/store/custom/orders`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    throw new Error(errorData.message || "Failed to persist order to the database.")
  }

  const data = await response.json()
  return data
}

/**
 * Fetch a single order receipt from Medusa 2.0 PostgreSQL database by order ID or display ID
 */
export async function getOrderReceipt(orderId: string, token?: string): Promise<any | null> {
  try {
    const headers: Record<string, string> = {
      "x-publishable-api-key": PUBLISHABLE_KEY,
    }
    if (token) {
      headers["Authorization"] = `Bearer ${token}`
    }

    const response = await fetchWithTimeout(`${getBackendUrl()}/store/custom/orders/${encodeURIComponent(orderId)}`, {
      method: "GET",
      headers,
    })

    if (response.ok) {
      const data = await response.json()
      return data.order || null
    }
    return null
  } catch (err) {
    console.warn(`Failed to fetch order ${orderId} receipt:`, err)
    return null
  }
}


export type AuthCodePurpose = "login" | "reset"

export async function sendAuthEmailCode(
  email: string,
  purpose: AuthCodePurpose = "login"
): Promise<{ ok: boolean; cooldown_seconds: number; expires_in_seconds: number }> {
  if (!PUBLISHABLE_KEY) {
    throw new Error("Storefront publishable API key is missing (NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY).")
  }
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/custom/auth/email-code/send`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
    body: JSON.stringify({ email: email.trim().toLowerCase(), purpose }),
  }, 15000)

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data?.message || "Could not send verification code. Please try again.")
  }
  return data
}

export async function verifyAuthEmailCode(input: {
  email: string
  code: string
  purpose: AuthCodePurpose
  new_password?: string
  first_name?: string
  last_name?: string
}): Promise<{ token: string; customer: Customer; created?: boolean }> {
  if (!PUBLISHABLE_KEY) {
    throw new Error("Storefront publishable API key is missing (NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY).")
  }
  const response = await fetchWithTimeout(`${getBackendUrl()}/store/custom/auth/email-code/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-publishable-api-key": PUBLISHABLE_KEY,
    },
    body: JSON.stringify({
      ...input,
      email: input.email.trim().toLowerCase(),
      code: input.code.trim(),
    }),
  }, 15000)

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data?.message || "Invalid or expired verification code.")
  }
  if (!data?.token) {
    throw new Error("Authentication session token was not returned by server.")
  }
  return data
}

export async function startGoogleAuth(
  callbackUrl: string
): Promise<{ location?: string; token?: string }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (PUBLISHABLE_KEY) {
    headers["x-publishable-api-key"] = PUBLISHABLE_KEY
  }

  const response = await fetchWithTimeout(`${getBackendUrl()}/auth/customer/google`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ callback_url: callbackUrl }),
  }, 15000)

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const rawMsg = typeof data?.message === "string" ? data.message : ""
    const isUnconfigured =
      response.status === 404 ||
      /provider.*google|google.*not found|not registered|unknown provider/i.test(rawMsg)
    if (isUnconfigured) {
      if (rawMsg) {
        console.warn("[PEPTECH Google Auth]", rawMsg)
      }
      const isLocalhost =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
      throw new Error(
        isLocalhost
          ? "Google Sign-In is not configured yet in .env (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET). Please sign in with email and password or add your Google OAuth credentials."
          : "Google Sign-In is currently unavailable. Please sign in with your email and password."
      )
    }
    throw new Error(rawMsg || "Could not start Google Sign-In. Please try again.")
  }

  if (!data?.location && !data?.token) {
    throw new Error("Google authentication redirect URL was not returned.")
  }

  return data
}

export async function exchangeGoogleCallback(
  queryParams: Record<string, string>
): Promise<string> {
  const search = new URLSearchParams(queryParams).toString()
  const endpoint = `/auth/customer/google/callback${search ? `?${search}` : ""}`
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (PUBLISHABLE_KEY) {
    headers["x-publishable-api-key"] = PUBLISHABLE_KEY
  }

  const response = await fetchWithTimeout(`${getBackendUrl()}${endpoint}`, {
    method: "POST",
    headers,
    credentials: "include",
  }, 15000)

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data?.message || "Google sign-in verification failed. Please try again.")
  }
  if (!data?.token) {
    throw new Error("Authentication token was not returned from Google callback.")
  }
  return data.token
}

export async function completeGoogleCustomerAuth(
  authToken: string
): Promise<{ token: string; customer: Customer; created?: boolean }> {
  if (!PUBLISHABLE_KEY) {
    throw new Error("Storefront publishable API key is missing (NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY).")
  }

  const response = await fetchWithTimeout(`${getBackendUrl()}/store/custom/auth/google/complete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-publishable-api-key": PUBLISHABLE_KEY,
      Authorization: `Bearer ${authToken}`,
    },
    credentials: "include",
  }, 15000)

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data?.message || "Could not finish Google sign-in.")
  }
  if (!data?.token || !data?.customer) {
    throw new Error("Complete Google customer session was not returned by server.")
  }
  return data
}
