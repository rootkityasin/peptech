import nodemailer from "nodemailer"
import { fail } from "./policy"

export type AuthCodePurpose = "login" | "reset"

function resolveSmtpConfig() {
  const host = (
    process.env.CONTACT_SMTP_HOST ||
    process.env.STRIPE_EMAIL_HOST ||
    process.env.SMTP_HOST ||
    ""
  ).trim()
  const port = Number(
    process.env.CONTACT_SMTP_PORT ||
      process.env.STRIPE_EMAIL_PORT ||
      process.env.SMTP_PORT ||
      "465"
  )
  const user = (
    process.env.CONTACT_SMTP_USER ||
    process.env.STRIPE_EMAIL_USER ||
    process.env.SMTP_USER ||
    ""
  ).trim()
  const pass = (
    process.env.CONTACT_SMTP_PASSWORD ||
    process.env.STRIPE_EMAIL_PASSWORD ||
    process.env.SMTP_PASSWORD ||
    process.env.SMTP_PASS ||
    ""
  ).trim()
  const from = (
    process.env.CONTACT_SMTP_FROM ||
    process.env.STRIPE_EMAIL_FROM ||
    process.env.SMTP_FROM ||
    '"PEPTECH Security" <notifications@peptech.bio>'
  ).trim()

  return { host, port, user, pass, from }
}

export async function sendAuthCodeEmail(input: {
  to: string
  code: string
  purpose: AuthCodePurpose
}): Promise<{ mocked: boolean }> {
  const { host, port, user, pass, from } = resolveSmtpConfig()
  const isProd = process.env.NODE_ENV === "production"

  if (!host) {
    if (isProd) {
      fail(
        "Email verification delivery is temporarily unavailable. Please sign in with your password or contact support@peptech.bio.",
        503
      )
    }
    console.info(
      `[PEPTECH DEV AUTH CODE] purpose=${input.purpose} to=${input.to} code=${input.code}`
    )
    return { mocked: true }
  }

  const isReset = input.purpose === "reset"
  const subject = isReset
    ? `Your PEPTECH® password reset code: ${input.code}`
    : `Your PEPTECH® sign-in code: ${input.code}`

  const heading = isReset ? "Reset your password" : "Sign in to PEPTECH®"
  const lead = isReset
    ? "Enter this 6-digit verification code on PEPTECH® to choose a new password:"
    : "Enter this 6-digit verification code on PEPTECH® to sign in immediately:"

  const text = [
    heading,
    "",
    lead,
    "",
    `Verification Code: ${input.code}`,
    "",
    "This code expires in 10 minutes and can only be used once.",
    "If you did not request this code, you can safely ignore this email.",
    "",
    "PEPTECH® · Quality. Safety. Precision.",
    "Support: support@peptech.bio",
  ].join("\n")

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0b1f3a;">
  <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
    <div style="background-color: #0b1f3a; padding: 20px 26px; border-bottom: 3px solid #16a6a3;">
      <div style="color: #ffffff; font-size: 19px; font-weight: 800; letter-spacing: 2px;">PEPTECH<span style="font-size: 11px; vertical-align: top;">®</span></div>
      <div style="color: #94a3b8; font-size: 11px; margin-top: 2px;">Quality. Safety. Precision.</div>
    </div>
    <div style="padding: 28px 26px;">
      <h1 style="margin: 0 0 10px 0; font-size: 20px; font-weight: 700; color: #0b1f3a;">${heading}</h1>
      <p style="margin: 0 0 22px 0; font-size: 14px; line-height: 1.6; color: #334155;">${lead}</p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; text-align: center; margin-bottom: 22px;">
        <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0b1f3a;">${input.code}</div>
      </div>
      <p style="margin: 0 0 8px 0; font-size: 12.5px; color: #64748b; line-height: 1.5;">
        This code expires in <strong>10 minutes</strong> and works once.
      </p>
      <p style="margin: 0 0 20px 0; font-size: 12.5px; color: #64748b; line-height: 1.5;">
        If you did not request this email, you can safely ignore it.
      </p>
      <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; text-align: center; font-size: 11px; color: #94a3b8;">
        <a href="mailto:support@peptech.bio" style="color: #16a6a3; text-decoration: none;">support@peptech.bio</a>
      </div>
    </div>
  </div>
</body>
</html>
  `.trim()

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 10000,
    socketTimeout: 15000,
    tls: { rejectUnauthorized: isProd },
  })

  await transporter.sendMail({
    from,
    to: input.to,
    subject,
    text,
    html,
  })

  return { mocked: false }
}
