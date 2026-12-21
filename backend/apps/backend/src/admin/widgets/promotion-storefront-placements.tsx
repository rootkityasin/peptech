import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Spinner, Tag } from "@medusajs/icons"
import {
  Button,
  Container,
  Heading,
  Label,
  Select,
  StatusBadge,
  Text,
  Toaster,
  toast,
} from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import { sdk } from "../lib/sdk"

type PlacementSlot = "top_bar" | "cart" | "checkout" | "review_reward"

type PlacementsMap = Record<PlacementSlot, string | null>

interface EligiblePromoOption {
  id: string
  code: string
  title: string
  status: string
  used: number
  limit: number | null
  exhausted: boolean
  discount_type: string
  discount_value: number
  currency_code: string
  badge_text: string
  placements: PlacementSlot[]
}

interface PlacementsApiResponse {
  success: boolean
  has_explicit_config: boolean
  placements: PlacementsMap
  eligible_promotions: EligiblePromoOption[]
}

interface SavePlacementsResponse {
  success: boolean
  placements: PlacementsMap
  updated_count: number
}

const QUERY_KEY = ["peptech-promo-placements"] as const
const NONE_VALUE = "__none__"

const EMPTY_PLACEMENTS: PlacementsMap = {
  top_bar: null,
  cart: null,
  checkout: null,
  review_reward: null,
}

const PLACEMENT_FIELDS: Array<{
  key: PlacementSlot
  label: string
  description: string
}> = [
  {
    key: "top_bar",
    label: "Top Announcement Bar",
    description: "Header announcement banner (desktop bar & mobile marquee).",
  },
  {
    key: "cart",
    label: "Cart Page Suggestion",
    description: "Clickable promo suggestion chip on /cart.",
  },
  {
    key: "checkout",
    label: "Checkout Page Suggestion",
    description: "Clickable promo suggestion chip on /checkout.",
  },
  {
    key: "review_reward",
    label: "Review Reward Coupon",
    description: "Discount code highlighted inside the product review modal.",
  },
]

function formatOptionLabel(promo: EligiblePromoOption): string {
  const tags: string[] = []
  if (promo.status !== "active") tags.push("Inactive")
  if (promo.exhausted) tags.push("Limit reached")
  const suffix = tags.length > 0 ? ` (${tags.join(", ")})` : ""
  return `${promo.code} · ${promo.badge_text}${suffix}`
}

const StorefrontPromoPlacementsWidget = () => {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<PlacementsMap>(EMPTY_PLACEMENTS)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () =>
      sdk.client.fetch<PlacementsApiResponse>(
        "/admin/custom/promotions/placements"
      ),
  })

  useEffect(() => {
    if (data?.placements) {
      setDraft({
        top_bar: data.placements.top_bar ?? null,
        cart: data.placements.cart ?? null,
        checkout: data.placements.checkout ?? null,
        review_reward: data.placements.review_reward ?? null,
      })
    }
  }, [data])

  const eligiblePromotions = data?.eligible_promotions || []
  const savedPlacements = data?.placements || EMPTY_PLACEMENTS
  const hasExplicitConfig = Boolean(data?.has_explicit_config)

  const promoById = useMemo(() => {
    const map = new Map<string, EligiblePromoOption>()
    for (const promo of eligiblePromotions) {
      map.set(promo.id, promo)
    }
    return map
  }, [eligiblePromotions])

  const isDirty = useMemo(() => {
    return PLACEMENT_FIELDS.some(
      ({ key }) => (draft[key] ?? null) !== (savedPlacements[key] ?? null)
    )
  }, [draft, savedPlacements])

  const mutation = useMutation({
    mutationFn: async (placements: PlacementsMap) =>
      sdk.client.fetch<SavePlacementsResponse>(
        "/admin/custom/promotions/placements",
        {
          method: "POST",
          body: { placements },
        }
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      await queryClient.invalidateQueries({ queryKey: ["promotions"] })
      toast.success("Placements saved", {
        description:
          "Storefront promo code slots have been updated across the site.",
      })
    },
    onError: (err: any) => {
      toast.error("Failed to save placements", {
        description:
          err?.message || "Please verify your selection and try again.",
      })
    },
  })

  const handleSelectChange = (slot: PlacementSlot, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [slot]: value === NONE_VALUE ? null : value,
    }))
  }

  const handleReset = () => {
    setDraft({
      top_bar: savedPlacements.top_bar ?? null,
      cart: savedPlacements.cart ?? null,
      checkout: savedPlacements.checkout ?? null,
      review_reward: savedPlacements.review_reward ?? null,
    })
  }

  const handleSave = () => {
    mutation.mutate(draft)
  }

  return (
    <Container className="divide-y p-0">
      <Toaster />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4">
        <div className="flex items-start gap-3">
          <div className="size-8 rounded-md bg-ui-bg-subtle border border-ui-border-base flex items-center justify-center shrink-0 mt-0.5">
            <Tag className="size-4 text-ui-fg-subtle" />
          </div>
          <div className="flex flex-col gap-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Heading level="h2" className="text-sm font-semibold text-ui-fg-base">
                Storefront Promo Placements
              </Heading>
              <StatusBadge color={hasExplicitConfig ? "green" : "orange"}>
                {hasExplicitConfig ? "Custom" : "Auto (Latest)"}
              </StatusBadge>
            </div>
            <Text size="small" className="text-ui-fg-subtle">
              Choose which manual promotion code displays in each storefront location. Customers can still type any active code manually at checkout.
            </Text>
          </div>
        </div>

        <div className="flex items-center gap-x-2 shrink-0">
          {isDirty && (
            <Button
              type="button"
              size="small"
              variant="secondary"
              disabled={mutation.isPending}
              onClick={handleReset}
            >
              Reset
            </Button>
          )}
          <Button
            type="button"
            size="small"
            variant="primary"
            disabled={!isDirty || isLoading || mutation.isPending}
            isLoading={mutation.isPending}
            onClick={handleSave}
          >
            Save
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-x-2 px-6 py-8 text-ui-fg-subtle">
          <Spinner className="animate-spin" />
          <Text size="small">Loading promotion placements...</Text>
        </div>
      ) : isError ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-5">
          <Text size="small" className="text-ui-fg-error">
            {(error as Error)?.message ||
              "Could not load storefront promotion placements."}
          </Text>
          <Button
            type="button"
            size="small"
            variant="secondary"
            onClick={() => refetch()}
          >
            Retry
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-y-4 px-6 py-4">
          {!hasExplicitConfig && (
            <div className="rounded-md bg-ui-bg-subtle border border-ui-border-base px-4 py-3">
              <Text size="small" className="text-ui-fg-subtle">
                Currently showing the most recently updated active manual code in every slot. Click <span className="font-medium text-ui-fg-base">Save</span> after choosing codes to switch to explicit per-slot control (where <span className="font-medium text-ui-fg-base">None</span> hides a slot).
              </Text>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PLACEMENT_FIELDS.map(({ key, label, description }) => {
              const selectedId = draft[key]
              const selectedPromo = selectedId ? promoById.get(selectedId) : null
              const isSelectedInactive =
                selectedPromo &&
                (selectedPromo.status !== "active" || selectedPromo.exhausted)

              return (
                <div
                  key={key}
                  className="flex flex-col gap-y-2 rounded-lg bg-ui-bg-base border border-ui-border-base p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Label size="small" weight="plus" htmlFor={`placement-${key}`}>
                      {label}
                    </Label>
                    {selectedPromo ? (
                      <StatusBadge color={isSelectedInactive ? "red" : "green"}>
                        {isSelectedInactive
                          ? selectedPromo.exhausted
                            ? "Exhausted"
                            : "Inactive"
                          : selectedPromo.code}
                      </StatusBadge>
                    ) : (
                      <StatusBadge color="grey">Hidden</StatusBadge>
                    )}
                  </div>

                  <Select
                    size="small"
                    value={selectedId ?? NONE_VALUE}
                    onValueChange={(value) => handleSelectChange(key, value)}
                    disabled={mutation.isPending}
                  >
                    <Select.Trigger id={`placement-${key}`}>
                      <Select.Value placeholder="None (hidden)" />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value={NONE_VALUE}>None (hidden)</Select.Item>
                      {eligiblePromotions.map((promo) => (
                        <Select.Item key={promo.id} value={promo.id}>
                          {formatOptionLabel(promo)}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>

                  <Text size="small" className="text-ui-fg-subtle">
                    {description}
                    {isSelectedInactive
                      ? " Hidden on storefront until reactivated."
                      : ""}
                  </Text>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "promotion.list",
})

export default StorefrontPromoPlacementsWidget
