import { guardFulfillment, guardNativeRefund, retiredPaymentCreation } from "../lib/commerce/guards"
import { authenticate, defineMiddlewares, MedusaRequest, MedusaResponse, MedusaNextFunction } from "@medusajs/framework/http"
import { validatePromoMiddlewares } from "./store/custom/promotions/validate/middlewares"
import { authOtpMiddlewares } from "./store/custom/auth/middlewares"
import fs from "fs"
import path from "path"

const EXACT_ALLOWED_ORIGINS = new Set([
  "https://peptech.bio",
  "https://www.peptech.bio",
  "https://admin.peptech.bio",
  "http://localhost:3000",
  "http://localhost:7001",
  "http://localhost:9000",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:7001",
  "http://127.0.0.1:9000",
])
const DEFAULT_ALLOWED_ORIGIN_PATTERNS = [
  /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/,
  /^https:\/\/(?:[a-zA-Z0-9-]+\.)*peptech\.bio$/,
  ...(process.env.NODE_ENV !== "production" ? [/^https:\/\/docs\.medusajs\.com$/] : []),
]

function isOriginAllowed(origin: string): boolean {
  if (!origin) return false
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return true
  const configuredCors = process.env.STORE_CORS || ""
  if (configuredCors) {
    const list = configuredCors.split(",").map((s) => s.trim()).filter(Boolean)
    if (list.includes(origin)) return true
    for (const item of list) {
      if (item.startsWith("/") && item.endsWith("/")) {
        try {
          const regex = new RegExp(item.slice(1, -1))
          if (regex.test(origin)) return true
        } catch {}
      }
    }
  }
  return DEFAULT_ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))
}

const handleStoreCors = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const origin = (req.headers.origin as string) || ""
  if (origin && isOriginAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Access-Control-Allow-Credentials", "true")
    res.setHeader("Vary", "Origin")
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, PUT, DELETE, PATCH, HEAD")
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-publishable-api-key, Accept, Cache-Control, X-Requested-With, x-storefront-origin")
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Max-Age", "86400")
    return res.status(204).end()
  }
  next()
}

const handleSecurityHeaders = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
};

function getWorkspaceRoot() {
  let dir = __dirname
  while (true) {
    const pkg = path.join(dir, "package.json")
    if (fs.existsSync(pkg)) {
      try {
        const p = JSON.parse(fs.readFileSync(pkg, "utf8"))
        if (p.name === "peptech") return dir
      } catch {}
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return path.resolve(__dirname, "../../../..")
}

const workspaceRoot = getWorkspaceRoot()
const SUPABASE_STORAGE_URL = process.env.SUPABASE_STORAGE_URL || ""

const serveStaticImage = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const urlPath = req.originalUrl?.split("?")[0] || req.url?.split("?")[0] || ""
  let imagePath = urlPath
    .replace(/^\/images\/?/, "")
    .replace(/^\/app\/images\/?/, "")
    .replace(/^\/static\/?/, "")
    .replace(/^\/app\/static\/?/, "")

  if (urlPath === "/logo.webp" || urlPath === "/app/logo.webp") {
    imagePath = "logo.webp"
  } else if (urlPath === "/favicon.ico" || urlPath === "/app/favicon.ico") {
    imagePath = "favicon.ico"
  } else if (
    urlPath === "/favicon.png" ||
    urlPath === "/app/favicon.png" ||
    urlPath === "/apple-touch-icon.png" ||
    urlPath === "/app/apple-touch-icon.png"
  ) {
    imagePath = "stripe-icon.png"
  }

  if (!imagePath || imagePath.split(/[\\/]/).includes("..")) return next()

  // 1. Check local filesystem across all workspace static directories
  const cleanRel = imagePath.replace(/^\/+/, "")
  const candidatePaths = [
    path.join(workspaceRoot, "storefront", "public", "images", cleanRel),
    path.join(workspaceRoot, "storefront", "public", cleanRel),
    path.resolve(process.cwd(), "public", cleanRel),
    path.resolve(process.cwd(), "public", "images", cleanRel),
  ]

  if (cleanRel.startsWith("products/")) {
    const sub = cleanRel.replace(/^products\//, "")
    candidatePaths.push(path.join(workspaceRoot, "storefront", "public", "images", "products", sub))
  }

  for (const candidate of candidatePaths) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return res.sendFile(candidate)
      }
    } catch {}
  }

  // 2. Fallback: redirect cleanly to Supabase Storage CDN without duplicated path segments
  if (SUPABASE_STORAGE_URL) {
    const key = cleanRel.replace(/^(images\/products|products|images)\//, "")
    const destination = `${SUPABASE_STORAGE_URL}/${key}`
    return res.redirect(302, destination)
  }

  return next()
}

const ensureVerifyPublishableKey = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  if (!req.headers["x-publishable-api-key"] && process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY) {
    req.headers["x-publishable-api-key"] = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  }
  next()
}

export default defineMiddlewares({
  routes: [
    { matcher: "/store*", middlewares: [handleStoreCors] },
    { matcher: "/auth*", middlewares: [handleStoreCors] },
    { matcher: "/store/custom/verify*", middlewares: [ensureVerifyPublishableKey] },
    { matcher: "/store/custom/storefront-settings*", middlewares: [ensureVerifyPublishableKey] },
    ...validatePromoMiddlewares,
    ...authOtpMiddlewares,
    { matcher: "/store/custom/auth/google/complete", methods: ["POST"], middlewares: [authenticate("customer", ["bearer"], { allowUnregistered: true })] },
    { matcher: "/store/payment-collections/:id/payment-sessions", methods: ["POST"], middlewares: [retiredPaymentCreation] },
    { matcher: "/admin/orders/:id/fulfillments", methods: ["POST"], middlewares: [authenticate("user", ["session", "bearer"]), guardFulfillment] },
    { matcher: "/admin/payments/:id/refund", methods: ["POST"], middlewares: [authenticate("user", ["session", "bearer"]), guardNativeRefund] },
    { matcher: "/admin/custom*", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/return", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/refund", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/promotions*", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/store/custom/orders", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/orders/*", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/subscriptions", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/subscriptions/*", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/payment-methods", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/payment-methods/*", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/checkout*", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/store/custom/billing-portal", middlewares: [authenticate("customer", ["bearer"])] },
    { matcher: "/admin/commerce*", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/subscriptions", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/products*", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/admin/custom/storefront-settings*", middlewares: [authenticate("user", ["session", "bearer"])] },
    { matcher: "/hooks/peptech-stripe", bodyParser: { preserveRawBody: true, sizeLimit: "1mb" } },
    { matcher: "/hooks/peptech-square", bodyParser: { preserveRawBody: true, sizeLimit: "1mb" } },
    {
      matcher: "/images/*",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/images/*",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/static/*",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/static/*",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/logo.webp",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/logo.webp",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/favicon.ico",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/favicon.ico",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/favicon.png",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/favicon.png",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/apple-touch-icon.png",
      middlewares: [serveStaticImage],
    },
    {
      matcher: "/app/apple-touch-icon.png",
      middlewares: [serveStaticImage],
    },
  ],
})
