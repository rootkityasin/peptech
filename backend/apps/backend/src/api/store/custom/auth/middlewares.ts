import { MiddlewareRoute, validateAndTransformBody } from "@medusajs/framework"
import { z } from "@medusajs/framework/zod"

export const SendAuthEmailCodeSchema = z.object({
  email: z.email("Please enter a valid email address."),
  purpose: z.enum(["login", "reset"]).default("login"),
})

export type SendAuthEmailCodeSchema = z.infer<typeof SendAuthEmailCodeSchema>

export const VerifyAuthEmailCodeSchema = z.object({
  email: z.email("Please enter a valid email address."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code."),
  purpose: z.enum(["login", "reset"]).default("login"),
  new_password: z
    .string()
    .min(8, "Password must be at least 8 characters long.")
    .optional(),
  first_name: z.string().trim().max(100).optional(),
  last_name: z.string().trim().max(100).optional(),
  ruo_accepted: z.boolean().optional(),
})

export type VerifyAuthEmailCodeSchema = z.infer<typeof VerifyAuthEmailCodeSchema>

export const authOtpMiddlewares: MiddlewareRoute[] = [
  {
    matcher: "/store/custom/auth/email-code/send",
    methods: ["POST"],
    middlewares: [validateAndTransformBody(SendAuthEmailCodeSchema)],
  },
  {
    matcher: "/store/custom/auth/email-code/verify",
    methods: ["POST"],
    middlewares: [validateAndTransformBody(VerifyAuthEmailCodeSchema)],
  },
]
