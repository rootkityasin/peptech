"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useCart, getItemSubtitle } from "@/components/cart/CartContext";
import { useCustomer } from "@/context/CustomerContext";
import { CustomerAuthPanel } from "@/components/auth/CustomerAuthPanel";
import {
  fetchPaymentGateways,
  prepareCheckout,
  type PaymentGatewayOption,
} from "@/lib/commerce-checkout";
import { getCustomerOrders, getCustomerAddresses } from "@/lib/customer-api";
import {
  findCountryByCode,
  findCountryByName,
  formatCountryCode,
} from "@/lib/regions";
import { CheckoutSkeleton } from "@/components/ui/Skeletons";
import { resolveProductImage } from "@/lib/product-images";
import { CustomSelect } from "@/components/ui/CustomSelect";
import { VisaBadge, MastercardBadge } from "@/components/ui/PaymentBadges";
import { trackAddShippingInfo, trackAddPaymentInfo, trackBeginCheckout } from "@/lib/tracking";

function CheckoutContent() {
  const {
    items,
    subtotal,
    subscriptionSavings,
    promoDiscount,
    totalSavings,
    finalSubtotal,
    appliedPromo,
    applyPromoCode,
    removePromoCode,
    autoSavings,
    promoPlacements,
    shippingCost,
    destination,
    country,
    setCountry,
    countryCode,
    countryOptions,
    currency,
    removeItem,
    convertSubscriptionsToOneTime,
    shippingOptions,
    shippingOptionId,
    setShippingOptionId,
    selectedShippingOption,
    shippingAvailable,
    shippingReady,
    isOptionEligibleForFree,
  } = useCart();

  const {
    customer,
    token,
    isAuthenticated,
    isLoading: isAuthLoading,
    logout,
  } = useCustomer();

  // Checkout states
  const [termsAccepted, setTermsAccepted] = useState(false);

  // GA4 / CAPI E-Commerce: Begin Checkout tracking
  const hasTrackedBeginCheckoutRef = React.useRef(false);
  useEffect(() => {
    if (items.length > 0 && finalSubtotal > 0 && !hasTrackedBeginCheckoutRef.current) {
      hasTrackedBeginCheckoutRef.current = true;
      trackBeginCheckout(
        items.map((it) => ({
          item_id: it.id,
          item_name: it.title,
          price: it.price,
          quantity: it.quantity,
          format: it.format,
          subscription_type: it.isSubscription ? "28_day_subscription" : "one_time",
        })),
        finalSubtotal
      );
    }
  }, [items, finalSubtotal]);
  const [recurring, setRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [availableGateways, setAvailableGateways] = useState<PaymentGatewayOption[]>([
    { id: "card", name: "Debit / Credit Card (3-D Secure)" },
  ]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>("card");
  const [gatewaysLoaded, setGatewaysLoaded] = useState<boolean>(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPaymentGateways().then((res) => {
      if (!active) return;
      setGatewaysLoaded(true);
      setAvailableGateways(res.gateways);
      if (res.gateways.length > 0) {
        setSelectedPaymentMethod((current) =>
          res.gateways.some((g) => g.id === current) ? current : res.gateways[0].id
        );
      } else {
        setSelectedPaymentMethod("");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep coupon input in sync with applied promo code
  useEffect(() => {
    if (appliedPromo?.code && !couponCode) {
      setCouponCode(appliedPromo.code);
    }
  }, [appliedPromo?.code]);

  // Selected Address State (Auto-filled from customer)
  const [selectedAddressIndex, setSelectedAddressIndex] = useState(0);
  const [remoteOrders, setRemoteOrders] = useState<any[]>([]);
  const [remoteAddresses, setRemoteAddresses] = useState<any[]>([]);
  const [customAddress, setCustomAddress] = useState({
    first_name: "",
    last_name: "",
    address_1: "",
    address_2: "",
    city: "",
    postal_code: "",
    province: "",
    phone: "",
  });
  const [useCustomAddress, setUseCustomAddress] = useState(false);
  const isUserManualCountryChangeRef = React.useRef(false);

  const handleCountryChange = (newCountryName: string) => {
    isUserManualCountryChangeRef.current = true;
    setCountry(newCountryName);

    const newCountryCode = (
      findCountryByName(countryOptions, newCountryName)?.code || countryCode
    ).toLowerCase();

    // Check if researcher has a saved address in this selected country
    const matchingSavedIndex = availableAddresses.findIndex(
      (addr) =>
        addr.country_code && addr.country_code.toLowerCase() === newCountryCode,
    );

    if (matchingSavedIndex !== -1) {
      setSelectedAddressIndex(matchingSavedIndex);
      setUseCustomAddress(false);
    } else {
      // Switching to a destination country without a saved profile address:
      // Enable custom address entry so researcher can provide the destination address
      setUseCustomAddress(true);
    }
  };

  // Fetch remote orders and addresses when customer or token is active
  useEffect(() => {
    if (!customer?.id) return;
    const activeToken =
      token ||
      (typeof window !== "undefined"
        ? localStorage.getItem("peptech_customer_token")
        : null);

    // Load customer order history to extract delivery destinations
    getCustomerOrders(activeToken || undefined, customer.id, customer.email)
      .then((orders) => {
        if (Array.isArray(orders) && orders.length > 0) {
          setRemoteOrders(orders);
        }
      })
      .catch(() => {});

    // Load registered customer addresses
    if (activeToken) {
      getCustomerAddresses(activeToken)
        .then((addrs) => {
          if (Array.isArray(addrs) && addrs.length > 0) {
            setRemoteAddresses(addrs);
          }
        })
        .catch(() => {});
    }
  }, [customer?.id, customer?.email, token]);

  // Derived available addresses from customer profile, remote addresses, orders, or local fallback
  const availableAddresses = React.useMemo(() => {
    const direct = [...(customer?.addresses || []), ...remoteAddresses];

    const allSources: any[] = [...direct];

    // Add addresses extracted from remote orders
    for (const o of remoteOrders) {
      const addr =
        typeof o.shippingAddress === "object"
          ? o.shippingAddress
          : typeof o.shipping_address === "object"
            ? o.shipping_address
            : null;
      if (addr && (addr.address_1 || addr.address1)) {
        allSources.push(addr);
      }
    }

    // Add cached local storage orders
    if (typeof window !== "undefined" && customer?.id) {
      try {
        const stored = JSON.parse(
          localStorage.getItem(`peptech_customer_orders_${customer.id}`) ||
            "[]",
        );
        for (const o of stored) {
          const addr =
            typeof o.shippingAddress === "object"
              ? o.shippingAddress
              : typeof o.shipping_address === "object"
                ? o.shipping_address
                : null;
          if (addr && (addr.address_1 || addr.address1)) {
            allSources.push(addr);
          }
        }
      } catch {}
    }

    // Add last saved delivery address fallback
    if (typeof window !== "undefined") {
      try {
        const last = JSON.parse(
          localStorage.getItem("peptech_last_delivery_address") || "null",
        );
        if (last && (last.address_1 || last.address1)) {
          allSources.push(last);
        }
      } catch {}
    }

    const extracted: any[] = [];
    const seen = new Set<string>();
    for (const addr of allSources) {
      const addr1 = addr.address_1 || addr.address1 || "";
      const postCode = addr.postal_code || addr.postalCode || "";
      if (!addr1 && !postCode) continue;
      const key = `${addr1.trim().toLowerCase()}_${postCode.trim().toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        extracted.push({
          id: addr.id || `addr_${extracted.length + 1}`,
          first_name: addr.first_name || customer?.first_name || "",
          last_name: addr.last_name || customer?.last_name || "",
          company: addr.company || customer?.company_name || "",
          address_1: addr1,
          address_2: addr.address_2 || addr.address2 || "",
          city: addr.city || "",
          postal_code: postCode,
          province: addr.province || "",
          country_code: addr.country_code || "gb",
          phone: addr.phone || customer?.phone || "",
        });
      }
    }

    return extracted;
  }, [
    customer?.addresses,
    remoteAddresses,
    remoteOrders,
    customer?.id,
    customer?.first_name,
    customer?.last_name,
    customer?.company_name,
    customer?.phone,
  ]);

  // Auto-fill address from customer profile when customer or availableAddresses load
  useEffect(() => {
    if (customer) {
      if (availableAddresses.length > 0) {
        const defaultShippingIdx = availableAddresses.findIndex(
          (a) => a.is_default_shipping,
        );
        const activeIdx =
          selectedAddressIndex >= 0 &&
          selectedAddressIndex < availableAddresses.length
            ? selectedAddressIndex
            : defaultShippingIdx !== -1
              ? defaultShippingIdx
              : 0;

        const defaultAddr =
          availableAddresses[activeIdx] || availableAddresses[0];
        setCustomAddress({
          first_name: defaultAddr.first_name || customer.first_name || "",
          last_name: defaultAddr.last_name || customer.last_name || "",
          address_1: defaultAddr.address_1 || "",
          address_2: defaultAddr.address_2 || "",
          city: defaultAddr.city || "",
          postal_code: defaultAddr.postal_code || "",
          province: defaultAddr.province || "",
          phone: defaultAddr.phone || customer.phone || "",
        });
        if (!isUserManualCountryChangeRef.current && defaultAddr.country_code) {
          const matched = findCountryByCode(
            countryOptions,
            defaultAddr.country_code,
          );
          if (matched && country !== matched.name) setCountry(matched.name);
        }
      } else {
        setCustomAddress((prev) => ({
          ...prev,
          first_name: prev.first_name || customer.first_name || "",
          last_name: prev.last_name || customer.last_name || "",
          phone: prev.phone || customer.phone || "",
        }));
      }
    }
  }, [customer, availableAddresses, selectedAddressIndex, countryOptions]);

  const hasSubscription = items.some((i) => i.isSubscription);
  const money = (n: number) =>
    new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(n);

  const isSquareSelected = selectedPaymentMethod === "square";
  const totalDue = finalSubtotal + (shippingAvailable ? shippingCost : 0);

  // Start Order / Payment Checkout Process
  async function handleProceedToPayment(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !token || !customer) return;

    if (!items.length) {
      setError("Your basket is empty.");
      return;
    }
    if (gatewaysLoaded && availableGateways.length === 0) {
      setError("Card payment processing is temporarily unavailable. Please try again later or contact support@peptech.bio.");
      return;
    }
    if (isSquareSelected && hasSubscription) {
      setError("28-day Subscribe & Save items cannot be paid by Debit / Credit Card yet. Convert items to a one-time purchase above to continue.");
      return;
    }
    if (hasSubscription && !isSquareSelected && !recurring) {
      setError("Please authorise the 28-day recurring refill consent checkbox before continuing.");
      return;
    }
    if (!termsAccepted) {
      setError("Please accept the Terms of Sale and Privacy Policy before continuing.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      if (!shippingReady) {
        throw new Error(
          "Shipping rates are still loading. Please try again in a moment.",
        );
      }
      if (countryOptions.length === 0) {
        throw new Error(
          "Delivery countries could not be loaded from Medusa regions. Please refresh and try again.",
        );
      }
      if (!shippingAvailable || !shippingOptionId) {
        throw new Error(
          "Shipping is unavailable for this destination. Choose another destination.",
        );
      }

      const currentCountryCode = (
        findCountryByName(countryOptions, country)?.code || countryCode
      ).toLowerCase();
      const selectedAddr = availableAddresses[selectedAddressIndex];
      const isSavedAddrCountryMatching =
        selectedAddr?.country_code &&
        selectedAddr.country_code.toLowerCase() === currentCountryCode;
      const useSaved =
        availableAddresses.length > 0 &&
        !useCustomAddress &&
        isSavedAddrCountryMatching;
      const deliveryCountryCode = currentCountryCode;

      const resolvedAddress = useSaved
        ? {
            id: selectedAddr?.id,
            first_name: selectedAddr?.first_name || customer.first_name || "",
            last_name: selectedAddr?.last_name || customer.last_name || "",
            company:
              selectedAddr?.company || customer.company_name || undefined,
            address_1: selectedAddr?.address_1 || "",
            address_2: selectedAddr?.address_2 || undefined,
            city: selectedAddr?.city || "",
            postal_code: selectedAddr?.postal_code || "",
            country_code: deliveryCountryCode,
            province: selectedAddr?.province || undefined,
            phone: selectedAddr?.phone || customer.phone || undefined,
          }
        : {
            first_name: customAddress.first_name || customer.first_name || "",
            last_name: customAddress.last_name || customer.last_name || "",
            company: customer.company_name || undefined,
            address_1: customAddress.address_1,
            address_2: customAddress.address_2 || undefined,
            city: customAddress.city,
            postal_code: customAddress.postal_code,
            country_code: deliveryCountryCode,
            province: customAddress.province || undefined,
            phone: customAddress.phone || customer.phone || undefined,
          };

      trackAddPaymentInfo(
        items.map((it) => ({
          item_id: it.id,
          item_name: it.title,
          price: it.price,
          quantity: it.quantity,
          format: it.format,
          subscription_type: it.isSubscription ? "28_day_subscription" : "one_time",
        })),
        totalDue,
        selectedPaymentMethod
      );

      const session = await prepareCheckout({
        items,
        token,
        email: customer.email,
        countryCode: deliveryCountryCode,
        address: resolvedAddress.address_1 ? resolvedAddress : undefined,
        termsAccepted,
        recurringAccepted: !isSquareSelected && recurring,
        paymentMethod: selectedPaymentMethod || "card",
        uiMode: "hosted_page",
        shippingOptionId,
        promoCode: appliedPromo?.code || undefined,
      });

      if (session.checkoutUrl) {
        window.location.assign(session.checkoutUrl);
      } else if (
        ["processing", "paid", "confirmed", "held"].includes(session.state)
      ) {
        window.location.assign(
          `/checkout/success?attempt_id=${encodeURIComponent(session.attemptId)}`,
        );
      } else {
        throw new Error(
          "This checkout session could not be opened. Please refresh and retry.",
        );
      }
    } catch (e: any) {
      setError(
        e instanceof Error
          ? e.message
          : "Checkout could not open. Please retry.",
      );
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1F3A] text-slate-100 flex flex-col lg:flex-row overflow-x-clip">
      {/* ========================================================================= */}
      {/* LEFT COLUMN: Dark Navy Summary & Cart Items (#0B1F3A)                     */}
      {/* ========================================================================= */}
      <aside aria-label="Order Summary" className="w-full lg:w-[48%] min-w-0 min-h-0 lg:min-h-screen bg-[#0B1F3A] p-4 sm:p-10 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800">
        <div className="max-w-xl mx-auto w-full min-w-0 flex flex-col gap-6">
          {/* Brand Header */}
          <div className="flex items-center justify-between">
            <Link
              href="/cart"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              <span>Return</span>
            </Link>
            <img
              src="/images/figma/peptech-logo.png"
              alt="PEPTECH®"
              className="h-5 sm:h-6 w-auto object-contain block brightness-0 invert"
            />
          </div>

          {/* Total Due Big Display */}
          <div className="pt-2">
            <p className="text-sm font-medium text-slate-400">
              Total due today
            </p>
            <h2 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight mt-1">
              {money(finalSubtotal + (shippingAvailable ? shippingCost : 0))}
            </h2>
          </div>

          {/* Itemized Cart List */}
          {!items.length ? (
            <div className="py-8 text-center text-slate-400">
              <p>Your basket is empty.</p>
              <Link
                href="/shop"
                className="inline-block mt-3 text-sm text-[#00C5A0] underline"
              >
                Browse catalogue
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/80 my-2">
              {items.map((item) => (
                <li
                  key={`${item.id}:${item.isSubscription}`}
                  className="py-4 flex gap-4 items-center"
                >
                  <div className="w-14 h-14 rounded-xl bg-slate-800/60 border border-slate-700/60 overflow-hidden flex items-center justify-center p-1.5 shrink-0">
                    <img
                      src={resolveProductImage(item)}
                      alt={item.title}
                      className="w-full h-full object-contain"
                      onError={(e) => {
                        const target = e.currentTarget as HTMLImageElement;
                        const fallback = "/images/placeholder.svg";
                        if (!target.src.endsWith(fallback)) {
                          target.src = fallback;
                        }
                      }}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-white text-sm truncate">
                        {item.title}
                      </p>
                      <p className="font-bold text-white text-sm whitespace-nowrap">
                        {money(item.price * item.quantity)}
                      </p>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {getItemSubtitle(item)}
                    </p>
                    {item.isSubscription && (
                      <p className="text-[11px] text-[#00C5A0] mt-0.5 font-medium">
                        Every 28 days ·{" "}
                        {item.discountPercent
                          ? `${item.discountPercent}% auto-savings`
                          : autoSavings.text}
                      </p>
                    )}
                    {item.options
                      ?.filter(
                        (o) => !o.label.toLowerCase().includes("cartridge"),
                      )
                      .map((opt, idx) => (
                        <p
                          key={idx}
                          className="text-[11px] text-slate-400 mt-0.5"
                        >
                          <span className="text-slate-300 font-medium">
                            {opt.label}:
                          </span>{" "}
                          <span className="text-[#00C5A0]">{opt.value}</span>
                        </p>
                      ))}

                    <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-400">
                      <span>Qty: {item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id, item.isSubscription)}
                        className="text-slate-500 hover:text-rose-400 transition-colors underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Promo / Coupon Box */}
          <div className="space-y-2">
            {promoPlacements.checkout && !appliedPromo && (
              <div className="rounded-xl bg-slate-900/60 border border-slate-700/60 p-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="bg-[#16A6A3] text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                    CODE
                  </span>
                  <span className="text-xs text-slate-300 truncate">
                    Active promo:{" "}
                    <strong className="text-white">{promoPlacements.checkout.code}</strong>{" "}
                    ({promoPlacements.checkout.badgeText})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!promoPlacements.checkout) return;
                    const code = promoPlacements.checkout.code;
                    setCouponLoading(true);
                    setCouponError("");
                    const res = await applyPromoCode(code);
                    setCouponLoading(false);
                    if (!res.success) {
                      setCouponError(res.message || "Failed to apply code.");
                    } else {
                      setCouponCode(code);
                    }
                  }}
                  className="text-xs text-[#00C5A0] hover:underline font-semibold shrink-0 ml-2 cursor-pointer"
                >
                  Apply
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <label htmlFor="checkout-promo-code" className="sr-only">
                Promo or coupon code
              </label>
              <input
                id="checkout-promo-code"
                name="promo_code"
                type="text"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={couponCode}
                onChange={(e) => {
                  setCouponCode(e.target.value);
                  if (couponError) setCouponError("");
                }}
                placeholder="Add promo or coupon code"
                className="flex-1 min-h-[48px] rounded-xl bg-slate-900/60 border border-slate-700/80 px-4 py-2.5 text-base sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#16A6A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
              />
              {appliedPromo &&
              (!couponCode.trim() ||
                couponCode.trim().toUpperCase() ===
                  appliedPromo.code.toUpperCase()) ? (
                <button
                  type="button"
                  onClick={() => {
                    removePromoCode();
                    setCouponCode("");
                    setCouponError("");
                  }}
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 hover:text-rose-300 text-slate-300 px-5 py-2.5 text-xs font-semibold tracking-wide border border-slate-700 transition-colors cursor-pointer"
                >
                  Remove
                </button>
              ) : (
                <button
                  type="button"
                  disabled={couponLoading || !couponCode.trim()}
                  onClick={async () => {
                    if (!couponCode.trim()) return;
                    setCouponLoading(true);
                    setCouponError("");
                    const res = await applyPromoCode(couponCode);
                    setCouponLoading(false);
                    if (!res.success) {
                      setCouponError(
                        res.message || "Invalid promotional code.",
                      );
                    } else {
                      setCouponCode(couponCode.trim().toUpperCase());
                    }
                  }}
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 text-white px-5 py-2.5 text-xs font-semibold tracking-wide border border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {couponLoading ? "Applying..." : "Apply"}
                </button>
              )}
            </div>

            {appliedPromo && (
              <p className="text-xs text-[#00C5A0] font-medium flex items-center gap-1.5 pt-0.5">
                <span>✓</span>
                <span>
                  {appliedPromo.code} applied (
                  {appliedPromo.discountType === "percentage"
                    ? `${appliedPromo.discountValue}% Off`
                    : money(appliedPromo.discountValue)}
                  )
                </span>
              </p>
            )}

            {couponError && (
              <p className="text-xs text-rose-400">{couponError}</p>
            )}
          </div>

          {/* Price Breakdown */}
          <div className="space-y-2.5 pt-4 border-t border-slate-800/80 text-sm">
            <div className="flex justify-between text-slate-300">
              <span>Subtotal</span>
              <span className="font-semibold text-white">
                {money(subtotal)}
              </span>
            </div>

            {/* Automatic Subscribe & Save Auto-Savings */}
            {subscriptionSavings > 0 && (
              <div className="flex justify-between text-[#00C5A0]">
                <span>Subscribe &amp; Save ({autoSavings.text})</span>
                <span className="font-semibold">
                  -{money(subscriptionSavings)}
                </span>
              </div>
            )}

            {/* Manual Promotional Code Discount */}
            {appliedPromo && promoDiscount > 0 && (
              <div className="flex justify-between text-[#00C5A0]">
                <span>Promo Code ({appliedPromo.code})</span>
                <span className="font-semibold">-{money(promoDiscount)}</span>
              </div>
            )}

            <div className="flex justify-between text-slate-300">
              <span>
                {shippingAvailable
                  ? selectedShippingOption?.name || "Shipping"
                  : "Shipping unavailable"}
              </span>
              <span className="font-semibold text-white">
                {!shippingAvailable
                  ? "—"
                  : shippingCost === 0
                    ? "FREE"
                    : money(shippingCost)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400 text-xs items-center gap-4">
              <span>Tax / Import Duties</span>
              <span className="text-right">£0.00 (Local duties/VAT on import if applicable)</span>
            </div>
            <div className="flex justify-between text-base font-bold text-white pt-3 border-t border-slate-800/80">
              <span>Total due today</span>
              <span className="text-xl text-[#00C5A0]">
                {money(finalSubtotal + (shippingAvailable ? shippingCost : 0))}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* RIGHT COLUMN: White Background (#FFFFFF) & Inline Auth / Payment Checkout */}
      {/* ========================================================================= */}
      <main className="w-full lg:w-[52%] min-w-0 min-h-0 lg:min-h-screen bg-white text-[#0B1F3A] p-4 sm:p-10 lg:p-14 flex flex-col justify-start lg:justify-center">
        <div className="max-w-xl mx-auto w-full min-w-0">
          {isAuthLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <div className="w-8 h-8 border-3 border-[#16A6A3] border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-semibold text-slate-600">
                Loading your account...
              </p>
            </div>
          ) : !isAuthenticated || !customer ? (
            /* ===================================================================== */
            /* STATE A: UNAUTHENTICATED INLINE AUTH PORTAL                           */
            /* ===================================================================== */
            <div className="animate-in fade-in duration-200">
              <CustomerAuthPanel variant="checkout" />
            </div>
          ) : (
            /* ===================================================================== */
            /* STATE B: AUTHENTICATED CHECKOUT (DELIVERY & PAYMENT METHOD SELECTION) */
            /* ===================================================================== */
            <form
              onSubmit={handleProceedToPayment}
              className="flex flex-col gap-5 w-full min-w-0 animate-in fade-in duration-200"
            >
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F3A] tracking-tight">
                Delivery &amp; Payment Checkout
              </h1>

              {/* Authenticated Customer Badge */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-center justify-between gap-3 w-full min-w-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500 font-medium">
                    Signed in as
                  </p>
                  <p className="text-sm font-bold text-[#0B1F3A] break-words">
                    {[customer.first_name, customer.last_name].filter(Boolean).join(" ") || customer.email}
                    {customer.company_name ? ` · ${customer.company_name}` : ""}
                  </p>
                  <p className="text-xs text-slate-600 truncate">{customer.email}</p>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A] underline cursor-pointer shrink-0"
                >
                  Switch
                </button>
              </div>

              {/* Delivery Country Selection */}
              <div className="block">
                <label
                  htmlFor="checkout-delivery-country"
                  className="block text-xs font-bold text-[#0B1F3A] mb-1.5"
                >
                  Delivery Destination Country
                </label>
                <div className="font-normal">
                  <CustomSelect
                    id="checkout-delivery-country"
                    value={country}
                    onChange={(val) => handleCountryChange(val)}
                    disabled={busy || countryOptions.length === 0}
                    placeholder={countryOptions.length === 0 ? "Loading countries..." : "Select country"}
                    options={countryOptions.map((c) => ({ value: c.name, label: c.name }))}
                  />
                </div>
                {countryOptions.length === 0 && (
                  <span className="mt-1 block text-[11px] font-medium text-amber-700">
                    Loading countries&hellip;
                  </span>
                )}
                {destination === "INTL" && (
                  <div className="mt-2.5 flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                    <span className="text-[#16A6A3] font-bold">ℹ</span>
                    <span>
                      International orders are processed securely in{" "}
                      <strong>GBP (£)</strong>. Your card provider will convert automatically at live exchange rates.
                    </span>
                  </div>
                )}
              </div>

              {/* Shipping Method Selection */}
              <fieldset className="block w-full min-w-0 max-w-full text-xs font-bold text-[#0B1F3A] border-0 p-0 m-0">
                <legend className="block w-full text-xs font-bold text-[#0B1F3A] mb-1.5">
                  Shipping Method
                </legend>
                {!shippingReady ? (
                  <div className="rounded-xl border border-slate-200 p-3.5 text-sm text-slate-500 animate-pulse">
                    Loading available shipping methods&hellip;
                  </div>
                ) : shippingOptions.length === 0 ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-800 font-medium">
                    No shipping method is available for this destination. Choose
                    another country to continue.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 w-full min-w-0">
                    {shippingOptions.map((option) => {
                      const active = option.id === shippingOptionId;
                      const inputId = `shipping-option-${option.id}`;
                      return (
                        <div key={option.id} className="relative w-full min-w-0">
                          <input
                            id={inputId}
                            name="shipping_method"
                            type="radio"
                            value={option.id}
                            checked={active}
                            disabled={busy}
                            onChange={() => {
                              setShippingOptionId(option.id);
                              trackAddShippingInfo(
                                items.map((it) => ({
                                  item_id: it.id,
                                  item_name: it.title,
                                  price: it.price,
                                  quantity: it.quantity,
                                  format: it.format,
                                  subscription_type: it.isSubscription ? "28_day_subscription" : "one_time",
                                })),
                                finalSubtotal,
                                option.name
                              );
                            }}
                            className="sr-only peer"
                          />
                          <label
                            htmlFor={inputId}
                            className={`flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 w-full max-w-full rounded-xl border p-3.5 min-h-[48px] text-left transition-colors cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#16A6A3] ${
                              active
                                ? "border-[#16A6A3] bg-teal-50/60 ring-1 ring-[#16A6A3]"
                                : "border-slate-300 bg-white hover:border-slate-400"
                            }`}
                          >
                            <span className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                              <span
                                aria-hidden="true"
                                className={`mt-1 sm:mt-0 inline-block h-4 w-4 shrink-0 rounded-full border-2 ${
                                  active
                                    ? "border-[#16A6A3] bg-[#16A6A3]"
                                    : "border-slate-300"
                                }`}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-bold text-[#0B1F3A] leading-snug break-words">
                                  {option.name}
                                </span>
                                {option.description ? (
                                  <span className="block text-xs font-normal text-slate-500 mt-0.5 leading-snug break-words">
                                    {option.description}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            {(() => {
                              const isFree = isOptionEligibleForFree(option);
                              if (isFree) {
                                return (
                                  <span className="mt-0.5 sm:mt-0 text-sm font-bold text-[#00C5A0] shrink-0 text-right flex flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5">
                                    <span>FREE</span>
                                    {option.amount > 0 && (
                                      <span className="text-xs line-through text-slate-400 font-normal">
                                        {money(option.amount)}
                                      </span>
                                    )}
                                  </span>
                                );
                              }
                              return (
                                <span className="mt-0.5 sm:mt-0 text-sm font-bold text-[#0B1F3A] shrink-0 text-right">
                                  {option.amount === 0
                                    ? "FREE"
                                    : money(option.amount)}
                                </span>
                              );
                            })()}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              {/* Auto-filled Delivery Address Details */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B1F3A]">
                    Delivery Address
                  </span>
                  {availableAddresses.length > 0 && !useCustomAddress ? (
                    <span className="text-[11px] text-[#00C5A0] font-semibold">
                      ● Auto-filled from Profile
                    </span>
                  ) : customAddress.address_1 ? (
                    <span className="text-[11px] text-[#00C5A0] font-semibold">
                      ● Saved Details Loaded
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400 font-medium">
                      ● New Delivery Address
                    </span>
                  )}
                </div>

                {availableAddresses.length > 1 && !useCustomAddress && (
                  <div className="flex gap-2 items-center overflow-x-auto pb-1">
                    <span className="text-[11px] text-slate-500 shrink-0 font-medium">
                      Saved Addresses:
                    </span>
                    {availableAddresses.map((addr, idx) => (
                      <button
                        key={addr.id || idx}
                        type="button"
                        onClick={() => {
                          setSelectedAddressIndex(idx);
                          isUserManualCountryChangeRef.current = false;
                          setUseCustomAddress(false);
                          if (addr.country_code) {
                            const matched = findCountryByCode(
                              countryOptions,
                              addr.country_code,
                            );
                            if (matched) setCountry(matched.name);
                          }
                        }}
                        className={`text-xs px-2.5 py-1 rounded-md transition-colors cursor-pointer shrink-0 border ${
                          selectedAddressIndex === idx
                            ? "bg-[#0B1F3A] text-white border-[#0B1F3A] font-semibold"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {addr.address_1?.slice(0, 18) || `Address #${idx + 1}`}{" "}
                        ({addr.city || addr.postal_code})
                      </button>
                    ))}
                  </div>
                )}

                {availableAddresses.length > 0 && !useCustomAddress ? (
                  <div className="text-xs text-slate-700 space-y-1.5 bg-slate-50/80 p-3.5 rounded-lg border border-slate-100">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-[#0B1F3A]">
                        {availableAddresses[selectedAddressIndex]?.first_name}{" "}
                        {availableAddresses[selectedAddressIndex]?.last_name}
                      </p>
                      <span className="bg-[#e6fffa] border border-[#16a6a3]/40 text-[#0b1f3a] text-[10px] font-bold px-1.5 py-0.5 rounded">
                        DEFAULT DESTINATION
                      </span>
                    </div>
                    <p className="font-medium text-[#0f172a]">
                      {availableAddresses[selectedAddressIndex]?.address_1}
                    </p>
                    {availableAddresses[selectedAddressIndex]?.address_2 && (
                      <p className="text-slate-600">
                        {availableAddresses[selectedAddressIndex]?.address_2}
                      </p>
                    )}
                    <p className="text-slate-600">
                      {availableAddresses[selectedAddressIndex]?.city}
                      {availableAddresses[selectedAddressIndex]?.city
                        ? ", "
                        : ""}
                      {availableAddresses[selectedAddressIndex]?.postal_code}
                      {(() => {
                        const cCode =
                          availableAddresses[selectedAddressIndex]
                            ?.country_code;
                        const cName = formatCountryCode(cCode, countryOptions);
                        return cName ? ` · ${cName}` : "";
                      })()}
                    </p>
                    <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setUseCustomAddress(true)}
                        className="text-xs text-[#16A6A3] hover:text-[#138d8a] font-semibold underline cursor-pointer"
                      >
                        Edit or Enter Different Address
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    {availableAddresses.length > 0 && (
                      <div className="flex items-center justify-between pb-1">
                        <span className="text-[11.5px] text-slate-500 font-medium">
                          Custom Destination
                        </span>
                        <button
                          type="button"
                          onClick={() => setUseCustomAddress(false)}
                          className="text-xs text-[#16A6A3] hover:underline font-semibold cursor-pointer"
                        >
                          ← Use Saved Profile Address
                        </button>
                      </div>
                    )}
                    <div className="flex flex-col gap-1">
                      <label htmlFor="checkout-address-1" className="text-[11px] font-semibold text-[#0B1F3A]">
                        Street Address (Line 1) *
                      </label>
                      <input
                        id="checkout-address-1"
                        name="address_1"
                        type="text"
                        autoComplete="address-line1"
                        placeholder="e.g. 10 Innovation Way"
                        value={customAddress.address_1}
                        onChange={(e) =>
                          setCustomAddress({
                            ...customAddress,
                            address_1: e.target.value,
                          })
                        }
                        required
                        className="w-full min-h-[48px] border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-xs text-[#0B1F3A] outline-none focus:border-[#16A6A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="checkout-address-2" className="text-[11px] font-semibold text-[#0B1F3A]">
                        Apartment / Suite (Line 2)
                      </label>
                      <input
                        id="checkout-address-2"
                        name="address_2"
                        type="text"
                        autoComplete="address-line2"
                        placeholder="Apartment, suite, building (optional)"
                        value={customAddress.address_2}
                        onChange={(e) =>
                          setCustomAddress({
                            ...customAddress,
                            address_2: e.target.value,
                          })
                        }
                        className="w-full min-h-[48px] border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-xs text-[#0B1F3A] outline-none focus:border-[#16A6A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="checkout-city" className="text-[11px] font-semibold text-[#0B1F3A]">
                          City *
                        </label>
                        <input
                          id="checkout-city"
                          name="city"
                          type="text"
                          autoComplete="address-level2"
                          placeholder="City"
                          value={customAddress.city}
                          onChange={(e) =>
                            setCustomAddress({
                              ...customAddress,
                              city: e.target.value,
                            })
                          }
                          required
                          className="min-h-[48px] border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-xs text-[#0B1F3A] outline-none focus:border-[#16A6A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="checkout-postal-code" className="text-[11px] font-semibold text-[#0B1F3A]">
                          Postal Code *
                        </label>
                        <input
                          id="checkout-postal-code"
                          name="postal_code"
                          type="text"
                          autoComplete="postal-code"
                          autoCorrect="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          placeholder="Postal Code"
                          value={customAddress.postal_code}
                          onChange={(e) =>
                            setCustomAddress({
                              ...customAddress,
                              postal_code: e.target.value,
                            })
                          }
                          required
                          className="min-h-[48px] border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-xs text-[#0B1F3A] outline-none focus:border-[#16A6A3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Payment Method Selection */}
              <fieldset className="block w-full min-w-0 max-w-full border-0 p-0 m-0">
                <legend className="block w-full text-xs font-bold text-[#0B1F3A] mb-1.5">
                  Payment Method
                </legend>
                {gatewaysLoaded && availableGateways.length === 0 ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-900"
                  >
                    Card payment processing is temporarily unavailable. Please try again shortly or contact{" "}
                    <a href="mailto:support@peptech.bio" className="underline font-semibold">
                      support@peptech.bio
                    </a>
                    .
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {availableGateways.map((gw) => {
                      const active = selectedPaymentMethod === gw.id;
                      const inputId = `payment-gateway-${gw.id}`;
                      const isSquare = gw.id === "square";
                      return (
                        <div key={gw.id} className="relative">
                          <input
                            id={inputId}
                            name="payment_method"
                            type="radio"
                            value={gw.id}
                            checked={active}
                            disabled={busy}
                            onChange={() => {
                              setSelectedPaymentMethod(gw.id);
                              setError("");
                            }}
                            className="sr-only peer"
                          />
                          <label
                            htmlFor={inputId}
                            className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 min-h-[48px] text-left transition-colors cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#16A6A3] ${
                              active
                                ? "border-[#16A6A3] bg-teal-50/60 ring-1 ring-[#16A6A3]"
                                : "border-slate-300 bg-white hover:border-slate-400"
                            }`}
                          >
                            <span className="flex items-start gap-3 min-w-0">
                              <span
                                aria-hidden="true"
                                className={`mt-0.5 inline-block h-4 w-4 shrink-0 rounded-full border-2 ${
                                  active
                                    ? "border-[#16A6A3] bg-[#16A6A3]"
                                    : "border-slate-300"
                                }`}
                              />
                              <span className="min-w-0">
                                <span className="block text-sm font-bold text-[#0B1F3A]">
                                  {gw.name}
                                </span>
                                <span className="block text-xs font-normal text-slate-500 mt-0.5 leading-snug">
                                  {isSquare
                                    ? "Secure hosted Debit / Credit Card checkout for one-time orders."
                                    : "Authenticated 3-D Secure checkout supporting one-time purchases and 28-day Subscribe & Save refills."}
                                </span>
                              </span>
                            </span>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              {/* Subscription-vs-One-Time-Rail Guard Notice */}
              {hasSubscription && isSquareSelected && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5 text-xs text-amber-950"
                >
                  <p className="font-bold text-amber-900">
                    One-Time Purchase Required for Debit / Credit Card
                  </p>
                  <p className="leading-relaxed text-amber-900/90">
                    28-day automated Subscribe &amp; Save plans are not yet supported on Debit / Credit Card checkout. Convert the recurring items in your basket to a one-time order to pay by card.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      convertSubscriptionsToOneTime();
                      setRecurring(false);
                      setError("");
                    }}
                    className="min-h-[48px] px-4 py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#162A45] text-white font-semibold text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                  >
                    Convert All Items to One-Time Purchase
                  </button>
                </div>
              )}

              {/* 28-day Subscription Consent Checkbox (when recurring-capable card gateway active) */}
              {hasSubscription && !isSquareSelected && (
                <label className="flex gap-3 text-xs text-slate-700 bg-teal-50/60 border border-teal-200/80 p-3.5 rounded-xl cursor-pointer">
                  <input
                    id="checkout-recurring-consent"
                    name="recurring_accepted"
                    type="checkbox"
                    checked={recurring}
                    onChange={(e) => setRecurring(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#16A6A3] focus:ring-[#16A6A3]"
                  />
                  <span className="leading-snug">
                    I authorise payment today and recurring renewal charges every 28 days for subscription items at {autoSavings.badgeText} discounted subscription pricing plus delivery and applicable tax. I retain the statutory right to pause, skip intervals, adjust delivery dates, or cancel renewals at any time without penalty via the PEPTECH Account Portal or by contacting support@peptech.bio at least 3 business days prior to renewal.
                  </span>
                </label>
              )}

              {/* Terms of Sale & Privacy Consent Checkbox */}
              <label className="flex gap-3 text-xs text-slate-700 cursor-pointer">
                <input
                  id="checkout-terms-consent"
                  name="terms_accepted"
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => {
                    setTermsAccepted(e.target.checked);
                    if (e.target.checked && error.includes("Terms of Sale")) {
                      setError("");
                    }
                  }}
                  className="mt-0.5 rounded border-slate-300 text-[#16A6A3] focus:ring-[#16A6A3]"
                />
                <span className="leading-snug">
                  I agree to the{" "}
                  <Link
                    href="/terms-of-sale"
                    className="underline font-medium text-[#0B1F3A]"
                  >
                    Terms of Sale
                  </Link>{" "}
                  and{" "}
                  <Link
                    href="/privacy-policy"
                    className="underline font-medium text-[#0B1F3A]"
                  >
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>

              {/* Error Message */}
              {error && (
                <p
                  role="alert"
                  className="text-xs text-red-700 bg-red-50 p-3.5 rounded-lg border border-red-200 font-medium"
                >
                  {error}
                </p>
              )}

              {/* Submit CTA Button */}
              <button
                disabled={
                  busy ||
                  !items.length ||
                  !shippingReady ||
                  !shippingAvailable ||
                  (gatewaysLoaded && availableGateways.length === 0)
                }
                type="submit"
                className="w-full min-h-[52px] rounded-xl bg-[#0B1F3A] hover:bg-[#162A45] p-4 font-bold text-sm text-white disabled:opacity-50 transition-colors shadow-sm cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
              >
                {busy ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Opening Secure Payment Session…</span>
                  </>
                ) : (
                  <span>Continue to Card Payment · {money(totalDue)}</span>
                )}
              </button>

              {shippingReady && !shippingAvailable && (
                <p
                  role="alert"
                  className="text-xs text-amber-700 bg-amber-50 p-3 rounded-lg border border-amber-200"
                >
                  No shipping method is available for this destination. Select a
                  different delivery country.
                </p>
              )}

              <p className="text-center text-xs text-slate-500">
                Order confirmation and receipt details will be sent to your account email.
              </p>
            </form>
          )}

          {/* Merchant Disclosure Card (Acquirer & Consumer Transparency) */}
          <article className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 sm:p-5 text-xs text-slate-600 space-y-3">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
              <div>
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#0B1F3A]">
                  Merchant &amp; Settlement Disclosure
                </h2>
                <p className="text-[11px] font-semibold text-slate-700 mt-0.5">
                  PEPTECH LIMITED · Statement Descriptor:{" "}
                  <span className="font-mono text-[#0B1F3A]">PEPTECH.BIO</span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <VisaBadge />
                <MastercardBadge />
              </div>
            </header>

            <dl className="grid grid-cols-1 gap-1.5 text-[11px] leading-relaxed">
              <div>
                <dt className="inline font-semibold text-[#0B1F3A]">
                  Merchant Support:{" "}
                </dt>
                <dd className="inline">
                  <a
                    href="mailto:support@peptech.bio"
                    className="text-[#16A6A3] font-semibold underline rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                  >
                    support@peptech.bio
                  </a>{" "}
                  · Approved refunds settle in 5–10 business days to the original payment method.
                </dd>
              </div>
            </dl>

            <footer className="pt-2 border-t border-slate-200/80">
              <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600">
                <li>
                  <Link
                    href="/terms-of-sale"
                    className="underline hover:text-[#0B1F3A] rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                  >
                    Terms of Sale
                  </Link>
                </li>
                <li>
                  <Link
                    href="/privacy-policy"
                    className="underline hover:text-[#0B1F3A] rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                  >
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link
                    href="/shipping-returns"
                    className="underline hover:text-[#0B1F3A] rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A6A3]"
                  >
                    Shipping &amp; Returns
                  </Link>
                </li>
              </ul>
            </footer>
          </article>
        </div>
      </main>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <CheckoutContent />
    </Suspense>
  );
}
