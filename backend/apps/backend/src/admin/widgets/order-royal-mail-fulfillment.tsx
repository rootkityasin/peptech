import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { adminFetch } from "../lib/sdk"
import {
  Badge,
  Button,
  Checkbox,
  Container,
  Drawer,
  Heading,
  Input,
  Label,
  Prompt,
  StatusBadge,
  Text,
  Toaster,
  toast,
} from "@medusajs/ui"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"

interface OrderWidgetProps {
  data: any
}

interface PackageFormatProfile {
  packageFormatIdentifier: string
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

interface RoyalMailServiceOption {
  code: string
  name: string
  carrierServiceGuid: string
  carrierGuid: string
  shippingAccountName: string
}

function base64ToPdfBlobUrl(base64Data: string): string {
  const cleanBase64 = base64Data.replace(/^data:application\/pdf;base64,/, "").trim()
  const byteCharacters = atob(cleanBase64)
  const byteNumbers = new Array(byteCharacters.length)
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i)
  }
  const blob = new Blob([new Uint8Array(byteNumbers)], { type: "application/pdf" })
  return URL.createObjectURL(blob)
}

function downloadPdf(base64Data: string, filename: string) {
  if (!base64Data) {
    toast.error("No PDF available", {
      description: "Complete Step 3 (Create Label) before downloading.",
    })
    return
  }
  try {
    const blobUrl = base64ToPdfBlobUrl(base64Data)
    const link = document.createElement("a")
    link.href = blobUrl
    link.download = filename || "Royal-Mail-Label.pdf"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2000)
  } catch (err: any) {
    toast.error("PDF download failed", { description: err?.message })
  }
}

async function openPdfPrintWindow(
  base64Data?: string,
  orderId?: string,
  orderIdentifier?: string | number
) {
  if (base64Data) {
    try {
      const blobUrl = base64ToPdfBlobUrl(base64Data)
      const win = window.open(blobUrl, "_blank")
      if (win) {
        win.focus()
      } else {
        downloadPdf(base64Data, "Royal-Mail-Label.pdf")
      }
      return
    } catch (err: any) {
      toast.error("Failed to open PDF preview", { description: err?.message })
      return
    }
  }

  if (orderIdentifier) {
    try {
      const qs = new URLSearchParams({
        action: "label",
        orderIdentifier: String(orderIdentifier),
        format: "json",
      })
      if (orderId) qs.set("orderId", orderId)
      const res = await adminFetch(`/admin/custom/fulfillment?${qs.toString()}`)
      const data = await res.json()
      if (!res.ok || !data?.labelBase64) {
        throw new Error(data?.message || "No generated shipping label PDF available.")
      }
      await openPdfPrintWindow(data.labelBase64)
    } catch (err: any) {
      toast.error("Label unavailable", { description: err?.message })
    }
  }
}

function isOrderPaymentSuccessful(order: any): boolean {
  if (!order) return false

  const successStatuses = [
    "paid",
    "captured",
    "authorized",
    "partially_captured",
    "settled",
    "succeeded",
    "completed",
  ]
  const rawPaymentStatus = String(order.payment_status || "").toLowerCase()
  const rawOrderStatus = String(order.status || "").toLowerCase()
  const metaPaymentStatus = String(order.metadata?.payment_status || "").toLowerCase()

  if (successStatuses.includes(rawPaymentStatus)) return true
  if (successStatuses.includes(metaPaymentStatus)) return true
  if (rawOrderStatus === "completed") return true
  if (order.metadata?.settled === true || order.metadata?.is_paid === true) return true

  const summaryPaid = Number(order.summary?.paid_total ?? order.summary?.raw_paid_total?.value ?? 0)
  if (summaryPaid > 0) return true

  if (Array.isArray(order.payment_collections)) {
    for (const pc of order.payment_collections) {
      if (successStatuses.includes(String(pc?.status || "").toLowerCase())) return true
      if (Number(pc?.captured_amount || 0) > 0 || Number(pc?.authorized_amount || 0) > 0) return true
      if (Array.isArray(pc?.payments)) {
        for (const p of pc.payments) {
          if (successStatuses.includes(String(p?.status || "").toLowerCase())) return true
          if (p?.captured_at != null) return true
          if (Array.isArray(p?.captures) && p.captures.length > 0) return true
          if (Number(p?.captured_amount || 0) > 0) return true
        }
      }
    }
  }
  return false
}

type ShipmentStage =
  | "order_created"
  | "postage_applied"
  | "label_generated"
  | "despatched"
  | "manifested"

function resolveShipmentStage(ful: any): ShipmentStage {
  if (ful?.manifested_on || ful?.status === "manifested") return "manifested"
  if (ful?.shipped_on || ful?.status === "despatched" || ful?.status === "shipped") {
    return "despatched"
  }
  if (ful?.shipping_label_pdf || ful?.status === "label_generated" || ful?.is_official_carrier_label) {
    return "label_generated"
  }
  if (
    ful?.status === "postage_applied" &&
    ful?.service_code &&
    ful?.service_code !== "AUTO" &&
    !(Array.isArray(ful?.label_errors) && ful.label_errors.length > 0)
  ) {
    return "postage_applied"
  }
  return "order_created"
}

function stageBadge(stage: ShipmentStage): {
  label: string
  color: "grey" | "orange" | "blue" | "purple" | "green"
} {
  switch (stage) {
    case "order_created":
      return { label: "Step 1 Verified: Order Created", color: "orange" }
    case "postage_applied":
      return { label: "Step 2 Verified: Postage Applied", color: "blue" }
    case "label_generated":
      return { label: "Step 3 Verified: Label Created", color: "purple" }
    case "despatched":
      return { label: "Despatched", color: "green" }
    case "manifested":
      return { label: "Manifested", color: "green" }
  }
}

function formatShortTimestamp(iso?: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
}

const OrderRoyalMailFulfillmentWidget = ({ data: order }: OrderWidgetProps) => {
  if (!order) return null

  const shipping = order?.shipping_address || {}
  const countryCode = String(
    shipping.country_code || order?.metadata?.shipping_country_code || "GB"
  ).toUpperCase()
  const isPaid = isOrderPaymentSuccessful(order)

  // Step 1 Drawer State (Create Order on Royal Mail)
  const [showStep1Drawer, setShowStep1Drawer] = useState(false)
  const [step1Format, setStep1Format] = useState("")
  const [isCreatingOrder, setIsCreatingOrder] = useState(false)
  const [step1Error, setStep1Error] = useState("")

  // Step 2 Drawer State (Apply Postage)
  const [step2Target, setStep2Target] = useState<any | null>(null)
  const [step2Format, setStep2Format] = useState("")
  const [serviceCode, setServiceCode] = useState("")
  const [serviceRegisterCode, setServiceRegisterCode] = useState("")
  const [services, setServices] = useState<RoyalMailServiceOption[]>([])
  const [servicesLoading, setServicesLoading] = useState(false)
  const [servicesError, setServicesError] = useState("")
  const [shippingAccountName, setShippingAccountName] = useState("")
  const [isApplyingPostage, setIsApplyingPostage] = useState(false)
  const [step2Error, setStep2Error] = useState("")

  // Step 3 Drawer State (Create Label)
  const isUkOrder = countryCode === "GB" || countryCode === "GBR"
  const [step3Target, setStep3Target] = useState<any | null>(null)
  const [autoDownloadPdf, setAutoDownloadPdf] = useState(true)
  const [includeCN, setIncludeCN] = useState(!isUkOrder)
  const [includeReturnsLabel, setIncludeReturnsLabel] = useState(false)
  const [includeCommercialInvoice, setIncludeCommercialInvoice] = useState(false)
  const [isCreatingLabel, setIsCreatingLabel] = useState(false)
  const [step3Error, setStep3Error] = useState("")

  // Shared Packaging Profiles State
  const [formats, setFormats] = useState<PackageFormatProfile[]>([])
  const [formatsLoading, setFormatsLoading] = useState(false)

  // Card Action States
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null)
  const [isManifesting, setIsManifesting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null)

  const fulfillments = useMemo(() => {
    return Array.isArray(order?.metadata?.fulfillments) ? order.metadata.fulfillments : []
  }, [order?.metadata?.fulfillments])

  const loadFormats = useCallback(async (preferredId?: string) => {
    setFormatsLoading(true)
    try {
      const res = await adminFetch("/admin/custom/packaging-profiles")
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to load Packaging Profiles.")
      }
      const loaded: PackageFormatProfile[] = Array.isArray(data?.formats) ? data.formats : []
      setFormats(loaded)
      if (loaded.length > 0) {
        const chosen =
          (preferredId && loaded.find((f) => f.packageFormatIdentifier === preferredId)) ||
          loaded.find((f) => f.isDefault) ||
          loaded[0]
        setStep1Format((curr) => curr || chosen.packageFormatIdentifier)
        setStep2Format((curr) =>
          preferredId ? chosen.packageFormatIdentifier : curr || chosen.packageFormatIdentifier
        )
      }
    } catch (err: any) {
      setStep1Error(err?.message || "Failed to load Packaging Profiles.")
      setStep2Error(err?.message || "Failed to load Packaging Profiles.")
    } finally {
      setFormatsLoading(false)
    }
  }, [])

  const loadEligibleServices = useCallback(
    async (fmtId: string) => {
      const preset = formats.find((f) => f.packageFormatIdentifier === fmtId)
      if (!order?.id || !fmtId || !preset) return
      setServicesLoading(true)
      setServicesError("")
      try {
        const qs = new URLSearchParams({
          action: "services",
          orderId: String(order.id),
          packageFormatIdentifier: fmtId,
          weightInGrams: String(preset.weightInGrams),
        })
        const res = await adminFetch(`/admin/custom/fulfillment?${qs.toString()}`)
        const data = await res.json()
        if (!res.ok) {
          throw new Error(data?.message || "Failed to retrieve eligible Royal Mail services.")
        }
        const list: RoyalMailServiceOption[] = Array.isArray(data?.services) ? data.services : []
        setServices(list)
        setShippingAccountName(data?.shipping_account_name || "")

        if (list.length === 0) {
          setServiceCode("")
          setServicesError(
            `No Royal Mail OBA services are eligible for Packaging Profile '${preset.label}' (${preset.weightInGrams}g) to ${countryCode} ${shipping.postal_code || ""}. Choose another Packaging Profile (e.g. Parcel).`
          )
        } else {
          setServiceCode((curr) => {
            if (curr && list.some((s) => s.code === curr)) return curr
            const preferredUk =
              list.find((s) => s.code === "TPN24") || list.find((s) => s.code === "TPS48")
            const preferredIntl =
              list.find((s) => s.code === "OTA") ||
              list.find((s) => s.code === "MPR") ||
              list.find((s) => s.code === "MP7")
            return (preferredUk || preferredIntl || list[0]).code
          })
        }
      } catch (err: any) {
        setServices([])
        setServiceCode("")
        setServicesError(err?.message || "Could not load Royal Mail OBA services.")
      } finally {
        setServicesLoading(false)
      }
    },
    [order?.id, formats, countryCode, shipping.postal_code]
  )

  useEffect(() => {
    if (showStep1Drawer) {
      void loadFormats()
    }
  }, [showStep1Drawer, loadFormats])

  useEffect(() => {
    if (step2Target) {
      void loadFormats(step2Target.package_format)
    }
  }, [step2Target, loadFormats])

  useEffect(() => {
    if (step2Target && step2Format && formats.length > 0) {
      void loadEligibleServices(step2Format)
    }
  }, [step2Target, step2Format, formats, loadEligibleServices])

  // STEP 1 ACTION: Create Order on Royal Mail ('New' status + verification)
  const handleStep1CreateOrder = async () => {
    if (!order?.id || !step1Format) return
    setIsCreatingOrder(true)
    setStep1Error("")

    try {
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          packageFormatIdentifier: step1Format,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to create order on Royal Mail.")
      }

      setShowStep1Drawer(false)
      toast.success("Step 1 Verified: Order Created on Royal Mail", {
        description: `Click & Drop Order #${data.orderIdentifier} (${data.orderReference}) verified. Proceed to Step 2 to apply postage.`,
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err: any) {
      setStep1Error(err?.message || "Royal Mail order creation failed.")
    } finally {
      setIsCreatingOrder(false)
    }
  }

  // STEP 2 ACTION: Apply Postage on Royal Mail + verification
  const handleStep2ApplyPostage = async () => {
    if (!order?.id || !step2Target || !serviceCode || !step2Format) return
    setIsApplyingPostage(true)
    setStep2Error("")

    try {
      const selectedSvc = services.find((s) => s.code === serviceCode)
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_postage",
          orderId: order.id,
          orderIdentifier: step2Target.order_identifier,
          fulfillmentId: step2Target.id,
          serviceCode,
          shippingAccountName: selectedSvc?.shippingAccountName || shippingAccountName || undefined,
          serviceRegisterCode: serviceRegisterCode.trim() || undefined,
          packageFormatIdentifier: step2Format,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to apply Royal Mail postage.")
      }

      setStep2Target(null)
      toast.success("Step 2 Verified: Postage Applied", {
        description: `Service ${data.serviceCode} verified on Click & Drop #${data.orderIdentifier}. Proceed to Step 3 to create label.`,
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err: any) {
      setStep2Error(err?.message || "Royal Mail postage application failed.")
    } finally {
      setIsApplyingPostage(false)
    }
  }

  // STEP 3 ACTION: Create Label on Royal Mail + PDF & printedOn verification
  const handleStep3CreateLabel = async () => {
    if (!order?.id || !step3Target) return
    setIsCreatingLabel(true)
    setStep3Error("")

    try {
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_label",
          orderId: order.id,
          orderIdentifier: step3Target.order_identifier,
          fulfillmentId: step3Target.id,
          includeCN: !isUkOrder ? includeCN : false,
          includeReturnsLabel,
          includeCommercialInvoice: !isUkOrder ? includeCommercialInvoice : false,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to create Royal Mail label.")
      }

      if (autoDownloadPdf && data.labelBase64) {
        downloadPdf(
          data.labelBase64,
          `Royal-Mail-Label-${order.display_id || order.id}-${step3Target.order_identifier}.pdf`
        )
      }

      const targetId = step3Target.order_identifier
      setStep3Target(null)
      toast.success("Step 3 Verified: Label Created", {
        description: data.trackingNumber
          ? `Verified tracking: ${data.trackingNumber}`
          : `Click & Drop #${targetId} 6×4 PDF label verified.`,
      })
      setTimeout(() => window.location.reload(), 700)
    } catch (err: any) {
      setStep3Error(err?.message || "Royal Mail rejected label generation.")
    } finally {
      setIsCreatingLabel(false)
    }
  }

  const handleDespatch = async (ful: any) => {
    if (!order?.id) return
    const actionKey = `despatch:${ful.order_identifier || ful.id}`
    setBusyActionKey(actionKey)

    try {
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "despatch",
          orderId: order.id,
          orderIdentifier: ful.order_identifier,
          fulfillmentId: ful.id,
          trackingNumber: ful.tracking_number,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to mark shipment as despatched.")
      }

      toast.success("Despatch Verified", {
        description: `Click & Drop #${data.orderIdentifier} verified despatched on Royal Mail.`,
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err: any) {
      toast.error("Despatch Failed", { description: err?.message })
    } finally {
      setBusyActionKey(null)
    }
  }

  const handleSyncFulfillment = async (ful: any) => {
    if (!order?.id) return
    const actionKey = `sync:${ful.order_identifier || ful.id}`
    setBusyActionKey(actionKey)

    try {
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync",
          orderId: order.id,
          orderIdentifier: ful.order_identifier,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to verify status on Royal Mail.")
      }
      toast.success("Verified with Royal Mail Click & Drop", {
        description: data.trackingNumber
          ? `Tracking: ${data.trackingNumber} (${data.status})`
          : `Remote status: ${data.status}`,
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err: any) {
      toast.error("Verification Failed", { description: err?.message })
    } finally {
      setBusyActionKey(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!order?.id || !deleteTarget) return
    const target = deleteTarget
    const actionKey = `delete:${target.order_identifier || target.id}`
    setBusyActionKey(actionKey)

    try {
      const res = await adminFetch("/admin/custom/fulfillment", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          fulfillmentId: target.id,
          orderIdentifier: target.order_identifier,
          orderReference:
            target.order_reference ||
            (order.display_id ? `PEP-${order.display_id}` : String(order.id)),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to cancel Royal Mail shipment.")
      }
      setDeleteTarget(null)
      toast.success("Shipment Cancelled & Deleted", {
        description: "Removed from Royal Mail Click & Drop and Medusa.",
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err: any) {
      toast.error("Delete Failed", { description: err?.message })
    } finally {
      setBusyActionKey(null)
    }
  }

  const handleManifestOrders = async () => {
    setIsManifesting(true)
    try {
      const res = await adminFetch("/admin/custom/fulfillment/manifest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const resData = await res.json()
      if (!res.ok) {
        throw new Error(resData?.message || "Failed to manifest eligible orders.")
      }

      const firstManifest = resData.manifests?.[0]
      if (!firstManifest?.manifestGuid) {
        toast.info("No Eligible Orders to Manifest", {
          description: "Complete Step 3 (Create Label) before manifesting.",
        })
        return
      }

      toast.success("Manifest Submitted", {
        description: `Manifest ${firstManifest.manifestGuid} created.`,
      })

      const pollRes = await adminFetch(
        `/admin/custom/fulfillment/manifest?manifestGuid=${encodeURIComponent(firstManifest.manifestGuid)}`
      )
      if (pollRes.ok) {
        const pollData = await pollRes.json()
        if (pollData.pdf) {
          downloadPdf(pollData.pdf, `Royal-Mail-Manifest-${firstManifest.manifestGuid}.pdf`)
        }
      }
    } catch (err: any) {
      toast.error("Manifest Error", { description: err?.message })
    } finally {
      setIsManifesting(false)
    }
  }

  const latestFul = fulfillments[fulfillments.length - 1]
  const headerBadge = !isPaid
    ? { label: "Payment Pending", color: "orange" as const }
    : !latestFul
      ? { label: "Awaiting Step 1", color: "grey" as const }
      : stageBadge(resolveShipmentStage(latestFul))

  const hasManifestEligible = fulfillments.some((f: any) => {
    const s = resolveShipmentStage(f)
    return s === "label_generated" || s === "despatched"
  })

  const step1SelectedSpec = formats.find((f) => f.packageFormatIdentifier === step1Format)
  const step2SelectedSpec = formats.find((f) => f.packageFormatIdentifier === step2Format)

  return (
    <Container className="divide-y p-0">
      <Toaster />

      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center gap-x-2">
            <Heading level="h2">Royal Mail Click &amp; Drop Fulfillment</Heading>
            <StatusBadge color={headerBadge.color}>{headerBadge.label}</StatusBadge>
          </div>
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            1. Create Order on Royal Mail &rarr; 2. Apply Postage &rarr; 3. Create Label
          </Text>
        </div>

        <div className="flex items-center gap-x-2">
          {hasManifestEligible && (
            <Button
              size="small"
              variant="secondary"
              disabled={isManifesting}
              isLoading={isManifesting}
              onClick={() => void handleManifestOrders()}
            >
              Manifest Eligible
            </Button>
          )}
          <Button
            size="small"
            variant="secondary"
            disabled={!isPaid}
            onClick={() => {
              setStep1Error("")
              setShowStep1Drawer(true)
            }}
          >
            1. Create Order on Royal Mail
          </Button>
        </div>
      </div>

      {/* Unpaid Notice */}
      {!isPaid && (
        <div className="flex items-center justify-between bg-ui-bg-subtle px-6 py-3">
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            Order payment must be captured or settled before creating an order on Royal Mail Click &amp; Drop.
          </Text>
          <StatusBadge color="orange">Unpaid</StatusBadge>
        </div>
      )}

      {/* Shipments List */}
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {fulfillments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-y-2 py-6 text-center">
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              No Royal Mail Click &amp; Drop order created yet. Start with Step 1.
            </Text>
            {isPaid && (
              <Button
                size="small"
                variant="primary"
                onClick={() => {
                  setStep1Error("")
                  setShowStep1Drawer(true)
                }}
              >
                1. Create Order on Royal Mail
              </Button>
            )}
          </div>
        ) : (
          fulfillments.map((ful: any, idx: number) => {
            const stage = resolveShipmentStage(ful)
            const badge = stageBadge(stage)
            const labelPdf = ful.shipping_label_pdf || order?.metadata?.shipping_label_pdf || ""
            const idKey = ful.order_identifier || ful.id

            const step1Verified = Boolean(ful.order_identifier)
            const step2Verified =
              stage === "postage_applied" ||
              stage === "label_generated" ||
              stage === "despatched" ||
              stage === "manifested"
            const step3Verified =
              stage === "label_generated" || stage === "despatched" || stage === "manifested"

            return (
              <div
                key={ful.id || idx}
                className="flex flex-col gap-y-4 rounded-md bg-ui-bg-component p-4 shadow-elevation-card-rest"
              >
                {/* Card Top Bar */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-x-2">
                    <Text size="small" leading="compact" weight="plus">
                      {ful.order_reference || `#${idx + 1}`}
                    </Text>
                    <StatusBadge color={badge.color}>{badge.label}</StatusBadge>
                    {ful.service_code && ful.service_code !== "AUTO" && (
                      <Badge size="2xsmall">{ful.service_code}</Badge>
                    )}
                    {(ful.package_format_label || ful.package_format) && (
                      <Badge size="2xsmall" color="grey">
                        {ful.package_format_label || ful.package_format} ({ful.weight_in_grams}g)
                      </Badge>
                    )}
                  </div>
                  {ful.order_identifier && (
                    <Text size="xsmall" className="font-mono text-ui-fg-subtle">
                      Click &amp; Drop #{ful.order_identifier}
                    </Text>
                  )}
                </div>

                {/* 3-Step Verification Tracker */}
                <div className="grid grid-cols-1 gap-2 rounded-md border border-ui-border-base bg-ui-bg-subtle p-3 md:grid-cols-3">
                  <div className="flex flex-col gap-y-1">
                    <StatusBadge color={step1Verified ? "green" : "grey"}>
                      1. Create Order {step1Verified ? "✓ Verified" : ""}
                    </StatusBadge>
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      {step1Verified
                        ? `C&D #${ful.order_identifier}${ful.step1_verified_at ? ` • ${formatShortTimestamp(ful.step1_verified_at)}` : ""}`
                        : "Not created"}
                    </Text>
                  </div>

                  <div className="flex flex-col gap-y-1">
                    <StatusBadge color={step2Verified ? "green" : "grey"}>
                      2. Apply Postage {step2Verified ? "✓ Verified" : ""}
                    </StatusBadge>
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      {step2Verified
                        ? `Service ${ful.service_code}${ful.step2_verified_at ? ` • ${formatShortTimestamp(ful.step2_verified_at)}` : ""}`
                        : "Awaiting Step 2"}
                    </Text>
                  </div>

                  <div className="flex flex-col gap-y-1">
                    <StatusBadge color={step3Verified ? "green" : "grey"}>
                      3. Create Label {step3Verified ? "✓ Verified" : ""}
                    </StatusBadge>
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      {step3Verified
                        ? `PDF Ready${ful.printed_on ? ` • ${formatShortTimestamp(ful.printed_on)}` : ""}`
                        : "Awaiting Step 3"}
                    </Text>
                  </div>
                </div>

                {/* Shipment Metadata */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="flex flex-col gap-y-0.5">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Carrier &amp; Service
                    </Text>
                    <Text size="small" weight="plus">
                      {step2Verified ? ful.carrier : "Awaiting Postage (Step 2)"}
                    </Text>
                  </div>

                  <div className="flex flex-col gap-y-0.5">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Tracking Number
                    </Text>
                    <Text size="small" weight="plus" className="font-mono">
                      {ful.tracking_number || "Assigned at Step 2 / Step 3"}
                    </Text>
                  </div>

                  <div className="flex flex-col gap-y-0.5">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Destination
                    </Text>
                    <Text size="small" weight="plus">
                      {[shipping.city, shipping.postal_code, countryCode].filter(Boolean).join(", ")}
                    </Text>
                  </div>
                </div>

                {/* Per-Step Separate Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ui-border-base pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* STEP 2 UI ACTION */}
                    {stage === "order_created" && (
                      <Button
                        size="small"
                        variant="primary"
                        disabled={busyActionKey !== null}
                        onClick={() => {
                          setStep2Error("")
                          setServiceRegisterCode("")
                          setStep2Target(ful)
                        }}
                      >
                        2. Apply Postage
                      </Button>
                    )}

                    {/* STEP 3 UI ACTION */}
                    {stage === "postage_applied" && (
                      <>
                        <Button
                          size="small"
                          variant="primary"
                          disabled={busyActionKey !== null}
                          onClick={() => {
                            setStep3Error("")
                            setAutoDownloadPdf(true)
                            setIncludeCN(!isUkOrder)
                            setIncludeReturnsLabel(false)
                            setIncludeCommercialInvoice(false)
                            setStep3Target(ful)
                          }}
                        >
                          3. Create Label
                        </Button>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={busyActionKey !== null}
                          onClick={() => {
                            setStep2Error("")
                            setServiceRegisterCode("")
                            setStep2Target(ful)
                          }}
                        >
                          Change Postage
                        </Button>
                      </>
                    )}

                    {/* POST-LABEL ACTIONS */}
                    {step3Verified && (
                      <>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={busyActionKey !== null}
                          onClick={() =>
                            void openPdfPrintWindow(labelPdf, order.id, ful.order_identifier)
                          }
                        >
                          Print Label
                        </Button>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={busyActionKey !== null || !labelPdf}
                          onClick={() =>
                            downloadPdf(
                              labelPdf,
                              `Royal-Mail-Label-${order.display_id || order.id}.pdf`
                            )
                          }
                        >
                          Download PDF
                        </Button>
                      </>
                    )}

                    {stage === "label_generated" && (
                      <Button
                        size="small"
                        variant="primary"
                        disabled={busyActionKey !== null}
                        isLoading={busyActionKey === `despatch:${idKey}`}
                        onClick={() => void handleDespatch(ful)}
                      >
                        Mark Despatched
                      </Button>
                    )}

                    <Button
                      size="small"
                      variant="secondary"
                      disabled={busyActionKey !== null}
                      isLoading={busyActionKey === `sync:${idKey}`}
                      onClick={() => void handleSyncFulfillment(ful)}
                    >
                      Verify on Royal Mail
                    </Button>

                    {stage !== "manifested" && (
                      <Button
                        size="small"
                        variant="danger"
                        disabled={busyActionKey !== null}
                        isLoading={busyActionKey === `delete:${idKey}`}
                        onClick={() => setDeleteTarget(ful)}
                      >
                        Delete
                      </Button>
                    )}
                  </div>

                  {ful.tracking_number && (
                    <a
                      href={
                        ful.tracking_url ||
                        `https://www.royalmail.com/track-your-item#/tracking-results/${ful.tracking_number}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                    >
                      Track on Royal Mail &rarr;
                    </a>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Delete Confirmation Prompt */}
      <Prompt open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>Delete Royal Mail Order?</Prompt.Title>
            <Prompt.Description>
              This deletes Click &amp; Drop order #{deleteTarget?.order_identifier} and cancels the Medusa fulfillment. Any printed labels are void and must be destroyed.
            </Prompt.Description>
          </Prompt.Header>
          <Prompt.Footer>
            <Prompt.Cancel>Keep Order</Prompt.Cancel>
            <Prompt.Action onClick={() => void handleConfirmDelete()}>Delete Order</Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>

      {/* STEP 1 DRAWER: Create Order on Royal Mail (No Postage Yet) */}
      <Drawer open={showStep1Drawer} onOpenChange={setShowStep1Drawer}>
        <Drawer.Content className="flex flex-col">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>Step 1: Create Order on Royal Mail</Heading>
            </Drawer.Title>
            <Drawer.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                Imports Order #{order?.display_id || order?.id} into Click &amp; Drop in &lsquo;New&rsquo; status and verifies creation. Postage is applied separately in Step 2.
              </Text>
            </Drawer.Description>
          </Drawer.Header>

          <div className="flex flex-1 flex-col justify-between overflow-y-auto">
            <Drawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto p-6">
              <div className="flex flex-col gap-y-1 rounded-md bg-ui-bg-subtle p-3 shadow-elevation-card-rest">
                <Text size="small" leading="compact" weight="plus">
                  {shipping.first_name || ""} {shipping.last_name || ""}{" "}
                  {shipping.company ? `(${shipping.company})` : ""}
                </Text>
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  {[shipping.address_1, shipping.city, shipping.postal_code, countryCode]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
              </div>

              <div className="flex flex-col gap-y-2">
                <div className="flex items-center justify-between">
                  <Label weight="plus" size="small">
                    Packaging Profiles
                  </Label>
                  <Link
                    to="/settings/locations/packaging-profiles"
                    className="text-xs text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                  >
                    Configure Packaging Profiles &rarr;
                  </Link>
                </div>
                <select
                  value={step1Format}
                  disabled={formatsLoading || isCreatingOrder}
                  onChange={(e) => setStep1Format(e.target.value)}
                  className="h-8 w-full rounded-md border border-ui-border-base bg-ui-bg-field px-2 text-xs text-ui-fg-base focus:border-ui-border-interactive focus:outline-none"
                >
                  {formats.map((fmt) => (
                    <option key={fmt.packageFormatIdentifier} value={fmt.packageFormatIdentifier}>
                      {fmt.label} — {fmt.weightInGrams}g • {fmt.dimensions.heightInMms}×
                      {fmt.dimensions.widthInMms}×{fmt.dimensions.depthInMms}mm
                    </option>
                  ))}
                </select>
                {step1SelectedSpec && (
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Configured preset: {step1SelectedSpec.weightInGrams}g •{" "}
                    {step1SelectedSpec.dimensions.heightInMms} ×{" "}
                    {step1SelectedSpec.dimensions.widthInMms} ×{" "}
                    {step1SelectedSpec.dimensions.depthInMms} mm
                  </Text>
                )}
              </div>

              {step1Error && (
                <div className="rounded-md border border-ui-border-error bg-ui-bg-subtle p-3 text-xs text-ui-fg-error">
                  <strong>Error: </strong>
                  {step1Error}
                </div>
              )}
            </Drawer.Body>

            <Drawer.Footer>
              <Drawer.Close asChild>
                <Button size="small" variant="secondary" type="button">
                  Cancel
                </Button>
              </Drawer.Close>
              <Button
                size="small"
                variant="primary"
                disabled={isCreatingOrder || formatsLoading || !isPaid || !step1Format}
                isLoading={isCreatingOrder}
                onClick={() => void handleStep1CreateOrder()}
              >
                Create Order on Royal Mail
              </Button>
            </Drawer.Footer>
          </div>
        </Drawer.Content>
      </Drawer>

      {/* STEP 2 DRAWER: Apply Postage on Existing Royal Mail Order */}
      <Drawer open={Boolean(step2Target)} onOpenChange={(open) => !open && setStep2Target(null)}>
        <Drawer.Content className="flex flex-col">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>Step 2: Apply Postage</Heading>
            </Drawer.Title>
            <Drawer.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                Click &amp; Drop Order #{step2Target?.order_identifier} ({step2Target?.order_reference}) •{" "}
                {[shipping.city, shipping.postal_code, countryCode].filter(Boolean).join(", ")}
              </Text>
            </Drawer.Description>
          </Drawer.Header>

          <div className="flex flex-1 flex-col justify-between overflow-y-auto">
            <Drawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto p-6">
              <div className="flex flex-col gap-y-2">
                <div className="flex items-center justify-between">
                  <Label weight="plus" size="small">
                    Packaging Profiles
                  </Label>
                  <Link
                    to="/settings/locations/packaging-profiles"
                    className="text-xs text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                  >
                    Configure Packaging Profiles &rarr;
                  </Link>
                </div>
                <select
                  value={step2Format}
                  disabled={formatsLoading || isApplyingPostage}
                  onChange={(e) => setStep2Format(e.target.value)}
                  className="h-8 w-full rounded-md border border-ui-border-base bg-ui-bg-field px-2 text-xs text-ui-fg-base focus:border-ui-border-interactive focus:outline-none"
                >
                  {formats.map((fmt) => (
                    <option key={fmt.packageFormatIdentifier} value={fmt.packageFormatIdentifier}>
                      {fmt.label} — {fmt.weightInGrams}g • {fmt.dimensions.heightInMms}×
                      {fmt.dimensions.widthInMms}×{fmt.dimensions.depthInMms}mm
                    </option>
                  ))}
                </select>
                {step2SelectedSpec && (
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Configured preset: {step2SelectedSpec.weightInGrams}g •{" "}
                    {step2SelectedSpec.dimensions.heightInMms} ×{" "}
                    {step2SelectedSpec.dimensions.widthInMms} ×{" "}
                    {step2SelectedSpec.dimensions.depthInMms} mm
                  </Text>
                )}
              </div>

              <div className="flex flex-col gap-y-2">
                <Label weight="plus" size="small">
                  Eligible Royal Mail OBA Service
                </Label>
                <select
                  value={serviceCode}
                  disabled={servicesLoading || services.length === 0 || isApplyingPostage}
                  onChange={(e) => setServiceCode(e.target.value)}
                  className="h-8 w-full rounded-md border border-ui-border-base bg-ui-bg-field px-2 text-xs text-ui-fg-base focus:border-ui-border-interactive focus:outline-none"
                >
                  {servicesLoading ? (
                    <option value="">Verifying eligible OBA services with Royal Mail...</option>
                  ) : services.length === 0 ? (
                    <option value="">No eligible OBA services for this Packaging Profile</option>
                  ) : (
                    services.map((svc) => (
                      <option key={`${svc.shippingAccountName}:${svc.code}`} value={svc.code}>
                        {svc.code} — {svc.name} ({svc.shippingAccountName})
                      </option>
                    ))
                  )}
                </select>
                {servicesError && (
                  <Text size="xsmall" className="text-ui-fg-error">
                    {servicesError}
                  </Text>
                )}
              </div>

              <div className="flex flex-col gap-y-1">
                <Label size="small" weight="plus">
                  Service Register Code (Optional)
                </Label>
                <Input
                  size="small"
                  maxLength={2}
                  value={serviceRegisterCode}
                  onChange={(e) => setServiceRegisterCode(e.target.value)}
                  placeholder="Leave blank unless required by OBA contract (e.g. 01)"
                />
              </div>

              {step2Error && (
                <div className="rounded-md border border-ui-border-error bg-ui-bg-subtle p-3 text-xs text-ui-fg-error">
                  <strong>Error: </strong>
                  {step2Error}
                </div>
              )}
            </Drawer.Body>

            <Drawer.Footer>
              <Drawer.Close asChild>
                <Button size="small" variant="secondary" type="button">
                  Cancel
                </Button>
              </Drawer.Close>
              <Button
                size="small"
                variant="primary"
                disabled={
                  isApplyingPostage ||
                  servicesLoading ||
                  !serviceCode ||
                  !step2Format
                }
                isLoading={isApplyingPostage}
                onClick={() => void handleStep2ApplyPostage()}
              >
                Apply Postage
              </Button>
            </Drawer.Footer>
          </div>
        </Drawer.Content>
      </Drawer>

      {/* STEP 3 DRAWER: Create 6×4 Thermal PDF Label on Royal Mail */}
      <Drawer open={Boolean(step3Target)} onOpenChange={(open) => !open && setStep3Target(null)}>
        <Drawer.Content className="flex flex-col">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>Step 3: Create Label</Heading>
            </Drawer.Title>
            <Drawer.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                Click &amp; Drop Order #{step3Target?.order_identifier} ({step3Target?.order_reference}) •{" "}
                {step3Target?.service_code}
              </Text>
            </Drawer.Description>
          </Drawer.Header>

          <div className="flex flex-1 flex-col justify-between overflow-y-auto">
            <Drawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto p-6">
              <div className="flex flex-col gap-y-1 rounded-md bg-ui-bg-subtle p-3 shadow-elevation-card-rest">
                <Text size="small" leading="compact" weight="plus">
                  {step3Target?.carrier || `Royal Mail OBA (${step3Target?.service_code})`}
                </Text>
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  {step3Target?.package_format_label || step3Target?.package_format} (
                  {step3Target?.weight_in_grams}g) &bull;{" "}
                  {[shipping.city, shipping.postal_code, countryCode].filter(Boolean).join(", ")}
                </Text>
              </div>

              <div className="flex flex-col gap-y-3 rounded-md border border-ui-border-base p-4">
                <Label weight="plus" size="small">
                  Royal Mail OBA Label Options
                </Label>

                <div className="flex items-center gap-x-2">
                  <Checkbox
                    id="rm-step3-auto-download"
                    checked={autoDownloadPdf}
                    onCheckedChange={(checked) => setAutoDownloadPdf(checked === true)}
                  />
                  <Label htmlFor="rm-step3-auto-download" size="small">
                    Generate 6&times;4 thermal PDF label in API response (auto-download PDF)
                  </Label>
                </div>

                {!isUkOrder && (
                  <>
                    <div className="flex items-center gap-x-2">
                      <Checkbox
                        id="rm-step3-include-cn"
                        checked={includeCN}
                        onCheckedChange={(checked) => setIncludeCN(checked === true)}
                      />
                      <Label htmlFor="rm-step3-include-cn" size="small">
                        Include CN22 / CN23 Customs Declaration
                      </Label>
                    </div>

                    <div className="flex items-center gap-x-2">
                      <Checkbox
                        id="rm-step3-include-invoice"
                        checked={includeCommercialInvoice}
                        onCheckedChange={(checked) => setIncludeCommercialInvoice(checked === true)}
                      />
                      <Label htmlFor="rm-step3-include-invoice" size="small">
                        Include Commercial Invoice
                      </Label>
                    </div>
                  </>
                )}

                <div className="flex items-center gap-x-2">
                  <Checkbox
                    id="rm-step3-include-returns"
                    checked={includeReturnsLabel}
                    onCheckedChange={(checked) => setIncludeReturnsLabel(checked === true)}
                  />
                  <Label htmlFor="rm-step3-include-returns" size="small">
                    Include Returns Label
                  </Label>
                </div>
              </div>

              {step3Error && (
                <div className="rounded-md border border-ui-border-error bg-ui-bg-subtle p-3 text-xs text-ui-fg-error">
                  <strong>Error: </strong>
                  {step3Error}
                </div>
              )}
            </Drawer.Body>

            <Drawer.Footer>
              <Drawer.Close asChild>
                <Button size="small" variant="secondary" type="button">
                  Cancel
                </Button>
              </Drawer.Close>
              <Button
                size="small"
                variant="primary"
                disabled={isCreatingLabel}
                isLoading={isCreatingLabel}
                onClick={() => void handleStep3CreateLabel()}
              >
                Create 6&times;4 PDF Label
              </Button>
            </Drawer.Footer>
          </div>
        </Drawer.Content>
      </Drawer>
    </Container>
  )
}

export default OrderRoyalMailFulfillmentWidget

export const config = defineWidgetConfig({
  zone: "order.details.before",
})
