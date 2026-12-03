"use client"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useCustomer } from "@/context/CustomerContext"
import { checkoutStatus } from "@/lib/commerce-checkout"

export default function CheckoutVerifyPage() {
  const { token, isLoading } = useCustomer()
  const [message, setMessage] = useState("Verifying your payment securely...")
  const [isVerifying, setIsVerifying] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (isLoading) return
    let active = true
    const params = new URLSearchParams(window.location.search)
    const txnRef = params.get("txn_ref") || ""
    const oid = params.get("oid") || ""

    const verify = async () => {
      await Promise.resolve()
      if (!active) return
      if (!txnRef || !oid) {
        setMessage("No checkout reference was supplied.")
        setIsVerifying(false)
        return
      }
      if (!token) {
        setMessage("Sign in to confirm your payment.")
        setIsVerifying(false)
        return
      }
      try {
        const session = await checkoutStatus(oid, token, txnRef)
        if (!active) return
        if (session?.state === "expired" || session?.state === "failed") {
          setMessage("This checkout session has expired or failed. Check your account orders before retrying.")
          setFailed(true)
          setIsVerifying(false)
          return
        }
        window.location.replace(`/checkout/success?attempt_id=${encodeURIComponent(oid)}`)
      } catch {
        if (!active) return
        setMessage("We could not verify this payment reference. Check your account orders before retrying.")
        setFailed(true)
        setIsVerifying(false)
      }
    }
    verify()

    return () => {
      active = false
    }
  }, [token, isLoading])

  return (
    <main className="min-h-[75vh] flex items-center justify-center py-12 px-4 sm:px-6 bg-slate-50/60 text-[#0B1F3A]">
      <div className="w-full max-w-xl bg-white rounded-2xl p-6 sm:p-8 shadow-lg shadow-slate-200/50 border border-slate-200/80 flex flex-col gap-6">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 shadow-xs border bg-teal-50 border-teal-200 text-[#16A6A3]">
            {isVerifying ? (
              <span className="w-5 h-5 rounded-full border-2 border-[#16A6A3] border-t-transparent animate-spin" />
            ) : (
              <span className="text-lg font-semibold">!</span>
            )}
          </div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight">Payment confirmation</h1>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">{message}</p>
        {!isVerifying && !token ? (
          <Link
            href="/account"
            className="inline-flex items-center justify-center rounded-xl bg-[#16A6A3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0B1F3A] transition-colors"
          >
            Sign in
          </Link>
        ) : null}
        {failed ? (
          <Link
            href="/account?tab=orders"
            className="inline-flex items-center justify-center rounded-xl bg-[#16A6A3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0B1F3A] transition-colors"
          >
            View your orders
          </Link>
        ) : null}
      </div>
    </main>
  )
}
