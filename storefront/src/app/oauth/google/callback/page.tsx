"use client"

import React, { Suspense, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useCustomer } from "@/context/CustomerContext"

export const GOOGLE_RETURN_TO_STORAGE_KEY = "peptech_google_return_to"

function isSafeRelativePath(url: string | null | undefined): url is string {
  if (!url || typeof url !== "string") return false
  const clean = url.trim()
  if (!clean.startsWith("/")) return false
  if (clean.startsWith("//") || clean.startsWith("/\\")) return false
  try {
    const parsed = new URL(clean, "https://peptech.bio")
    return parsed.origin === "https://peptech.bio" && clean.startsWith("/")
  } catch {
    return false
  }
}

function readReturnPath(): string {
  if (typeof window === "undefined") return "/account"
  try {
    const stored = sessionStorage.getItem(GOOGLE_RETURN_TO_STORAGE_KEY)
    if (isSafeRelativePath(stored)) {
      return stored
    }
  } catch {}
  return "/account"
}

function GoogleCallbackContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { completeGoogleSignIn } = useCustomer()

  const hasStartedRef = useRef(false)
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [returnTo, setReturnTo] = useState<string>("/account")

  const oauthError = searchParams.get("error")
  const oauthErrorDescription = searchParams.get("error_description")
  const code = searchParams.get("code")
  const state = searchParams.get("state")

  const initialError = oauthError
    ? oauthError === "access_denied"
      ? "Google sign-in was cancelled. You can try again or sign in with your email and password."
      : oauthErrorDescription || "Google sign-in could not be completed. Please try again."
    : !code || !state
    ? "Invalid or incomplete Google sign-in response. Please start sign-in again."
    : null

  useEffect(() => {
    let isActive = true
    const targetPath = readReturnPath()

    if (initialError) {
      Promise.resolve().then(() => {
        if (isActive) {
          setReturnTo(targetPath)
        }
      })
      return () => {
        isActive = false
      }
    }

    if (hasStartedRef.current) {
      return () => {
        isActive = false
      }
    }
    hasStartedRef.current = true

    const entries = Object.fromEntries(searchParams.entries())

    ;(async () => {
      try {
        await completeGoogleSignIn(entries)
        try {
          sessionStorage.removeItem(GOOGLE_RETURN_TO_STORAGE_KEY)
        } catch {}
        if (!isActive) return
        setReturnTo(targetPath)
        setStatus("success")
        router.replace(targetPath)
      } catch (err: unknown) {
        if (!isActive) return
        setReturnTo(targetPath)
        setStatus("error")
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Could not complete Google sign-in. Please try again."
        )
      }
    })()

    return () => {
      isActive = false
    }
  }, [completeGoogleSignIn, initialError, router, searchParams])

  const effectiveStatus = initialError ? "error" : status
  const effectiveError = initialError || errorMessage

  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#f6f9ff] px-4 py-12 flex items-center justify-center">
      <div className="w-full max-w-[440px] bg-white rounded-2xl border border-[#e2e8f0] shadow-[0_12px_36px_rgba(11,31,58,0.06)] p-7 sm:p-8 text-center flex flex-col items-center gap-4">
        {effectiveStatus === "loading" && (
          <>
            <div className="w-11 h-11 rounded-full border-3 border-[#16a6a3] border-t-transparent animate-spin" />
            <div>
              <h1 className="text-xl font-extrabold text-[#0b1f3a] tracking-tight">
                Completing Google Sign-In
              </h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Verifying your Google account and loading your PEPTECH profile...
              </p>
            </div>
          </>
        )}

        {effectiveStatus === "success" && (
          <>
            <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-[#0b1f3a] tracking-tight">
                Signed In Successfully
              </h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Redirecting you back now...
              </p>
            </div>
          </>
        )}

        {effectiveStatus === "error" && (
          <>
            <div className="w-12 h-12 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-[#0b1f3a] tracking-tight">
                Google Sign-In Failed
              </h1>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                {effectiveError || "Could not verify your Google session."}
              </p>
            </div>
            <Link
              href={returnTo}
              className="btn-press mt-2 w-full min-h-[46px] bg-[#0b1f3a] hover:bg-[#162a45] text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center"
            >
              Return to Sign In
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

export default function GoogleOAuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100vh-140px)] bg-[#f6f9ff] px-4 py-12 flex items-center justify-center">
          <div className="w-full max-w-[440px] bg-white rounded-2xl border border-[#e2e8f0] p-8 flex flex-col items-center gap-3">
            <div className="w-10 h-10 rounded-full border-3 border-[#16a6a3] border-t-transparent animate-spin" />
            <p className="text-sm text-slate-600 font-medium">Loading Google sign-in...</p>
          </div>
        </div>
      }
    >
      <GoogleCallbackContent />
    </Suspense>
  )
}
