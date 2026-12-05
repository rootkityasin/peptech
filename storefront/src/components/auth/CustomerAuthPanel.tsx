"use client"

import React, { useEffect, useState } from "react"
import { useCustomer } from "@/context/CustomerContext"

interface CustomerAuthPanelProps {
  variant?: "account" | "checkout"
  onSuccess?: () => void
}

type TopTab = "signin" | "register"
type SignInMethod = "code" | "password"

export function CustomerAuthPanel({
  variant = "account",
  onSuccess,
}: CustomerAuthPanelProps) {
  const {
    login,
    sendEmailCode,
    loginWithEmailCode,
    resetPasswordWithEmailCode,
    register,
  } = useCustomer()

  const [topTab, setTopTab] = useState<TopTab>("signin")
  const [signInMethod, setSignInMethod] = useState<SignInMethod>("code")

  // Shared email field so switching between code / password / reset preserves typed email
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)

  // Password sign-in + Forgot Password reset states
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isResettingPassword, setIsResettingPassword] = useState(false)
  const [newPassword, setNewPassword] = useState("")
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [failedAttempts, setFailedAttempts] = useState(0)
  const [lockCountdown, setLockCountdown] = useState(0)

  // Minimal 4-field registration state
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [regPassword, setRegPassword] = useState("")
  const [showRegPassword, setShowRegPassword] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [resendCooldown])

  useEffect(() => {
    if (lockCountdown <= 0) return
    const timer = setInterval(() => {
      setLockCountdown((prev) => {
        if (prev <= 1) {
          setFailedAttempts(0)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [lockCountdown])

  const errorMessage = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback

  const clearFeedback = () => {
    setError(null)
    setSuccessMsg(null)
  }

  const normalizedEmail = email.trim().toLowerCase()
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  const isCheckout = variant === "checkout"

  async function handleSendCode(purpose: "login" | "reset") {
    clearFeedback()
    if (!isEmailValid) {
      setError("Please enter a valid email address.")
      return
    }
    if (resendCooldown > 0) return

    setSubmitting(true)
    try {
      const res = await sendEmailCode(normalizedEmail, purpose)
      setCode("")
      setCodeSent(true)
      setResendCooldown(res.cooldown_seconds || 30)
      setSuccessMsg(
        purpose === "reset"
          ? `If an account exists for ${normalizedEmail}, we sent a 6-digit password reset code.`
          : `We sent a 6-digit sign-in code to ${normalizedEmail}.`
      )
    } catch (err: unknown) {
      setError(errorMessage(err, "Could not send verification code. Please try again."))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerifyLoginCode(e: React.FormEvent) {
    e.preventDefault()
    clearFeedback()

    const cleanCode = code.replace(/\D/g, "")
    if (cleanCode.length !== 6) {
      setError("Please enter the 6-digit code sent to your email.")
      return
    }

    setSubmitting(true)
    try {
      await loginWithEmailCode({
        email: normalizedEmail,
        code: cleanCode,
      })
      setSuccessMsg(isCheckout ? "Signed in! Loading checkout..." : "Signed in!")
      onSuccess?.()
    } catch (err: unknown) {
      setError(errorMessage(err, "Invalid or expired verification code."))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault()
    clearFeedback()

    const cleanCode = code.replace(/\D/g, "")
    if (cleanCode.length !== 6) {
      setError("Please enter the 6-digit reset code from your email.")
      return
    }
    if (!newPassword || newPassword.length < 8) {
      setError("New password must be at least 8 characters long.")
      return
    }

    setSubmitting(true)
    try {
      await resetPasswordWithEmailCode({
        email: normalizedEmail,
        code: cleanCode,
        new_password: newPassword,
      })
      setSuccessMsg("Password updated! Signing you in...")
      onSuccess?.()
    } catch (err: unknown) {
      setError(errorMessage(err, "Could not reset password. Please check your code and try again."))
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault()
    clearFeedback()

    if (lockCountdown > 0) {
      setError(`Security pause active. Please wait ${lockCountdown}s before trying again.`)
      return
    }
    if (!isEmailValid) {
      setError("Please enter a valid email address.")
      return
    }
    if (!password || password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }

    setSubmitting(true)
    try {
      await login(normalizedEmail, password)
      setFailedAttempts(0)
      setLockCountdown(0)
      onSuccess?.()
    } catch (err: unknown) {
      const nextFailed = failedAttempts + 1
      setFailedAttempts(nextFailed)
      if (nextFailed >= 5) {
        setLockCountdown(60)
        setError("Security threshold reached (5 failed attempts). Access paused for 60s, or sign in instantly using a 6-digit email code.")
      } else {
        const remaining = 5 - nextFailed
        setError(
          `${errorMessage(err, "Invalid email or password.")} (${remaining} attempt${remaining === 1 ? "" : "s"} remaining)`
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()
    clearFeedback()

    if (!firstName.trim() || !lastName.trim()) {
      setError("First name and last name are required.")
      return
    }
    if (!isEmailValid) {
      setError("Please enter a valid email address.")
      return
    }
    if (!regPassword || regPassword.length < 8) {
      setError("Password must be at least 8 characters long.")
      return
    }

    setSubmitting(true)
    try {
      await register({
        email: normalizedEmail,
        password: regPassword,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        metadata: {
          role: "Customer Account",
        },
      })
      setSuccessMsg(isCheckout ? "Account created! Proceeding to checkout..." : "Account created!")
      onSuccess?.()
    } catch (err: unknown) {
      setError(errorMessage(err, "Could not create account. Please try again."))
    } finally {
      setSubmitting(false)
    }
  }

  const switchTopTab = (next: TopTab) => {
    setTopTab(next)
    setIsResettingPassword(false)
    setCodeSent(false)
    setCode("")
    clearFeedback()
  }

  const switchSignInMethod = (next: SignInMethod) => {
    setSignInMethod(next)
    setIsResettingPassword(false)
    setCodeSent(false)
    setCode("")
    clearFeedback()
  }

  const openForgotPassword = () => {
    setIsResettingPassword(true)
    setCodeSent(false)
    setCode("")
    setNewPassword("")
    clearFeedback()
  }

  const inputBase =
    "w-full min-h-[48px] border border-[#cbd5e1] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-[#0b1f3a] focus:border-[#16a6a3] focus:ring-1 focus:ring-[#16a6a3] outline-hidden placeholder:text-slate-400 disabled:bg-slate-50 disabled:text-slate-400"

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className={isCheckout ? "" : "text-center"}>
        <h1 className="text-2xl sm:text-[28px] font-extrabold text-[#0b1f3a] tracking-tight">
          {isCheckout ? "Sign In or Create Account" : "Sign In"}
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
          {isCheckout
            ? "Use a 6-digit email code for instant access, or sign in with your password."
            : "Access your orders, tracking, subscriptions, and COAs in seconds."}
        </p>
      </div>

      {/* Primary Tabs: Sign In | Create Account */}
      <div className="grid grid-cols-2 bg-[#f1f5f9] p-1 rounded-xl">
        <button
          type="button"
          onClick={() => switchTopTab("signin")}
          className={`py-2.5 text-xs sm:text-[13px] font-semibold rounded-lg transition-all cursor-pointer ${
            topTab === "signin"
              ? "bg-white text-[#0b1f3a] shadow-xs"
              : "text-[#64748b] hover:text-[#0b1f3a]"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => switchTopTab("register")}
          className={`py-2.5 text-xs sm:text-[13px] font-semibold rounded-lg transition-all cursor-pointer ${
            topTab === "register"
              ? "bg-white text-[#0b1f3a] shadow-xs"
              : "text-[#64748b] hover:text-[#0b1f3a]"
          }`}
        >
          Create Account
        </button>
      </div>

      {/* Feedback Alerts */}
      {successMsg && (
        <div
          role="status"
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs sm:text-[13px] text-emerald-800 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs sm:text-[13px] text-rose-700 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span>{error}</span>
        </div>
      )}

      {topTab === "signin" ? (
        <div className="flex flex-col gap-4">
          {/* Sub-method toggle: 6-Digit Code vs Password */}
          {!isResettingPassword && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1">
              <button
                type="button"
                onClick={() => switchSignInMethod("code")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  signInMethod === "code"
                    ? "bg-[#0b1f3a] text-white shadow-2xs"
                    : "text-[#64748b] hover:text-[#0b1f3a]"
                }`}
              >
                6-Digit Email Code
              </button>
              <button
                type="button"
                onClick={() => switchSignInMethod("password")}
                className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  signInMethod === "password"
                    ? "bg-[#0b1f3a] text-white shadow-2xs"
                    : "text-[#64748b] hover:text-[#0b1f3a]"
                }`}
              >
                Password
              </button>
            </div>
          )}

          {signInMethod === "code" && !isResettingPassword ? (
            !codeSent ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSendCode("login")
                }}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="auth-otp-email" className="text-xs font-bold text-[#0b1f3a]">
                    Email Address
                  </label>
                  <input
                    id="auth-otp-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    disabled={submitting}
                    className={inputBase}
                  />
                  <span className="text-[11.5px] text-slate-500">
                    Works for both returning and new customers — no password needed.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-press w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Sending Code...</span>
                    </>
                  ) : (
                    <span>Send 6-Digit Code</span>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyLoginCode} className="flex flex-col gap-4">
                <div className="rounded-xl bg-[#f8fafc] border border-[#e2e8f0] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="text-slate-500">Code sent to </span>
                    <span className="font-semibold text-[#0b1f3a]">{normalizedEmail}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCodeSent(false)
                      setCode("")
                      clearFeedback()
                    }}
                    className="text-[#16a6a3] font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-otp-code" className="text-xs font-bold text-[#0b1f3a]">
                      6-Digit Verification Code
                    </label>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void handleSendCode("login")}
                      className="text-xs font-semibold text-[#16a6a3] hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                    </button>
                  </div>
                  <input
                    id="auth-otp-code"
                    name="one-time-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    disabled={submitting}
                    className={`${inputBase} text-center tracking-[0.45em] font-mono text-lg font-bold`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || code.length < 6}
                  className="btn-press w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <span>{isCheckout ? "Verify & Continue to Checkout" : "Verify & Sign In"}</span>
                  )}
                </button>
              </form>
            )
          ) : isResettingPassword ? (
            !codeSent ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSendCode("reset")
                }}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-reset-email" className="text-xs font-bold text-[#0b1f3a]">
                      Account Email Address
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsResettingPassword(false)
                        clearFeedback()
                      }}
                      className="text-xs font-semibold text-[#16a6a3] hover:underline cursor-pointer"
                    >
                      Back to password
                    </button>
                  </div>
                  <input
                    id="auth-reset-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    disabled={submitting}
                    className={inputBase}
                  />
                  <span className="text-[11.5px] text-slate-500">
                    We will email you a 6-digit code to set a new password immediately.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-press w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Sending Reset Code...</span>
                    </>
                  ) : (
                    <span>Send Reset Code</span>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPasswordSubmit} className="flex flex-col gap-4">
                <div className="rounded-xl bg-[#f8fafc] border border-[#e2e8f0] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[#0b1f3a]">{normalizedEmail}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsResettingPassword(false)
                      setCodeSent(false)
                      setCode("")
                      clearFeedback()
                    }}
                    className="text-[#16a6a3] font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Back
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-reset-code" className="text-xs font-bold text-[#0b1f3a]">
                      6-Digit Reset Code
                    </label>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void handleSendCode("reset")}
                      className="text-xs font-semibold text-[#16a6a3] hover:underline disabled:text-slate-400 cursor-pointer"
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                    </button>
                  </div>
                  <input
                    id="auth-reset-code"
                    name="one-time-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    disabled={submitting}
                    className={`${inputBase} text-center tracking-[0.45em] font-mono text-lg font-bold`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-reset-new-password" className="text-xs font-bold text-[#0b1f3a]">
                      New Password (min. 8 chars)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="text-xs font-semibold text-[#16a6a3] hover:underline cursor-pointer"
                    >
                      {showNewPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                  <input
                    id="auth-reset-new-password"
                    name="new_password"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••••"
                    disabled={submitting}
                    className={inputBase}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || code.length < 6}
                  className="btn-press w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <span>Update Password &amp; Sign In</span>
                  )}
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handlePasswordSignIn} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="auth-pw-email" className="text-xs font-bold text-[#0b1f3a]">
                  Email Address
                </label>
                <input
                  id="auth-pw-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  disabled={submitting || lockCountdown > 0}
                  className={inputBase}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="auth-pw-password" className="text-xs font-bold text-[#0b1f3a]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={openForgotPassword}
                    className="text-xs font-semibold text-[#16a6a3] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="auth-pw-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    disabled={submitting || lockCountdown > 0}
                    className={`${inputBase} pr-14`}
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 text-xs font-semibold text-slate-500 hover:text-[#0b1f3a] cursor-pointer px-1"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              {lockCountdown > 0 && (
                <div role="status" className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-xs text-amber-800 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <span>Security pause: Wait {lockCountdown}s or switch to 6-Digit Email Code above.</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || lockCountdown > 0}
                className="btn-press mt-1 w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
              >
                {submitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <span>{isCheckout ? "Sign In & Proceed to Checkout" : "Sign In"}</span>
                )}
              </button>
            </form>
          )}
        </div>
      ) : (
        /* Simplified 4-Field Create Account Form */
        <form onSubmit={handleRegister} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="auth-reg-first" className="text-xs font-bold text-[#0b1f3a]">
                First Name *
              </label>
              <input
                id="auth-reg-first"
                name="first_name"
                type="text"
                autoComplete="given-name"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                disabled={submitting}
                className={inputBase}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="auth-reg-last" className="text-xs font-bold text-[#0b1f3a]">
                Last Name *
              </label>
              <input
                id="auth-reg-last"
                name="last_name"
                type="text"
                autoComplete="family-name"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                disabled={submitting}
                className={inputBase}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="auth-reg-email" className="text-xs font-bold text-[#0b1f3a]">
              Email Address *
            </label>
            <input
              id="auth-reg-email"
              name="email"
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={submitting}
              className={inputBase}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="auth-reg-password" className="text-xs font-bold text-[#0b1f3a]">
                Password *
              </label>
              <span className="text-[11px] text-slate-500">Min. 8 characters</span>
            </div>
            <div className="relative flex items-center">
              <input
                id="auth-reg-password"
                name="password"
                type={showRegPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="At least 8 characters"
                disabled={submitting}
                className={`${inputBase} pr-14`}
              />
              <button
                type="button"
                aria-pressed={showRegPassword}
                aria-label={showRegPassword ? "Hide password" : "Show password"}
                onClick={() => setShowRegPassword((prev) => !prev)}
                className="absolute right-3 text-xs font-semibold text-slate-500 hover:text-[#0b1f3a] cursor-pointer px-1"
              >
                {showRegPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-press mt-1 w-full min-h-[48px] bg-[#0b1f3a] hover:bg-[#162a45] disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
          >
            {submitting ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Creating Account...</span>
              </>
            ) : (
              <span>{isCheckout ? "Create Account & Proceed" : "Create Account"}</span>
            )}
          </button>
        </form>
      )}

      {/* Security Footer */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-2 text-[11px] text-[#64748b]">
        <svg className="w-3.5 h-3.5 text-[#16a6a3] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
        <span>256-Bit SSL Encrypted · Secure Account</span>
      </div>
    </div>
  )
}
