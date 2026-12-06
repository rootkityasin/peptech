import {
  buildClickAndDropOrderPayload,
  clearRoyalMailServicesCache,
  createClickAndDropOrder,
  deleteClickAndDropOrder,
  fetchClickAndDropLabel,
  fetchRoyalMailServices,
  formatOrderIdentifierPath,
  normalizePackageFormatForService,
  normalizeRoyalMailServiceCode,
  resolveCarrierName,
  suggestPackagingProfileId,
  suggestServiceCode,
} from "../royal-mail"

describe("Royal Mail Click & Drop OBA client", () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    clearRoyalMailServicesCache()
  })

  afterEach(() => {
    global.fetch = originalFetch
    jest.restoreAllMocks()
  })

  it("normalizes legacy TPN/TPS service codes to OBA TPN24/TPS48", () => {
    expect(normalizeRoyalMailServiceCode("TPN")).toBe("TPN24")
    expect(normalizeRoyalMailServiceCode("TPS")).toBe("TPS48")
    expect(normalizeRoyalMailServiceCode("tpn24")).toBe("TPN24")
    expect(normalizeRoyalMailServiceCode(undefined)).toBe("AUTO")
    expect(resolveCarrierName("TPN", true)).toBe("Royal Mail Tracked 24")
    expect(normalizePackageFormatForService("smallParcel", "TPN24")).toBe("parcel")
    expect(normalizePackageFormatForService("largeLetter", "TPN24")).toBe("largeLetter")
    expect(normalizePackageFormatForService("smallParcel", "OLP1")).toBe("smallParcel")
  })

  it("formats numeric and string order identifiers safely", () => {
    expect(formatOrderIdentifierPath(12345678)).toBe("12345678")
    expect(formatOrderIdentifierPath("PEP-1042")).toBe("%22PEP-1042%22")
  })

  it("suggests appropriate OBA service code and packaging profile from order details", () => {
    expect(suggestServiceCode("GB", "Royal Mail Tracked 24")).toBe("TPN24")
    expect(suggestServiceCode("GB", "Royal Mail Tracked 48")).toBe("TPS48")
    expect(suggestServiceCode("US", "International Tracked")).toBe("OTA")
    expect(suggestServiceCode("DE", undefined)).toBe("OTA")

    expect(suggestPackagingProfileId([{ title: "GHK-Cu Complete Pen Set", quantity: 1 }])).toBe("pen-set")
    expect(suggestPackagingProfileId([{ title: "BPC-157 Refill Cartridge", quantity: 1 }])).toBe("refill-letter")
    expect(suggestPackagingProfileId([{ title: "TB-500 Freeze-Dried Vial", quantity: 1 }])).toBe("vials-letter")
    expect(suggestPackagingProfileId([{ title: "Vial", quantity: 3 }])).toBe("multi-parcel")
  })

  it("preserves zero shippingCostCharged for free shipping orders", () => {
    const payload = buildClickAndDropOrderPayload({
      orderReference: "PEP-1001",
      serviceCode: "TPN24",
      shippingAccountName: "Royal Mail OBA",
      order: {
        id: "ord_123",
        display_id: 1001,
        subtotal: 150,
        total: 150,
        currency_code: "gbp",
        email: "researcher@example.com",
        shipping_methods: [{ amount: 0 }],
        shipping_address: {
          first_name: "Alice",
          last_name: "Smith",
          address_1: "10 Downing Street",
          city: "London",
          postal_code: "SW1A 2AA",
          country_code: "gb",
          phone: "07700900123",
        },
        items: [
          {
            title: "Complete Pen Set",
            variant_sku: "PEP-PEN-01",
            quantity: 1,
            unit_price: 150,
          },
        ],
      },
    })

    const item = payload.items[0]
    expect(item.shippingCostCharged).toBe(0)
    expect(item.currencyCode).toBe("GBP")
    expect(item.postageDetails?.serviceCode).toBe("TPN24")
    expect(item.postageDetails?.shippingAccountName).toBe("Royal Mail OBA")
    expect(item.label.includeCN).toBe(false)
    expect(item.label.includeLabelInResponse).toBe(true)
  })

  it("includes customs declaration fields and CN22/CN23 flag for international orders", () => {
    const payload = buildClickAndDropOrderPayload({
      orderReference: "PEP-1002",
      serviceCode: "OTA",
      order: {
        id: "ord_124",
        subtotal: 80,
        total: 95,
        currency_code: "gbp",
        email: "intl@example.com",
        shipping_methods: [{ amount: 15 }],
        shipping_address: {
          first_name: "Bob",
          last_name: "Jones",
          address_1: "350 Fifth Ave",
          city: "New York",
          province: "NY",
          postal_code: "10118",
          country_code: "us",
        },
        items: [
          {
            title: "Freeze-Dried Vial",
            variant_sku: "PEP-VIAL-01",
            quantity: 2,
            unit_price: 40,
          },
        ],
      },
    })

    const item = payload.items[0]
    expect(item.customsDeclarationCategory).toBe("eCommerceSaleOfGoods")
    expect(item.label.includeCN).toBe(true)
    expect(item.packages[0].contents[0].customsCode).toBe("29371900")
    expect(item.packages[0].contents[0].customsDeclarationCategory).toBe("saleOfGoods")
  })

  it("fetches OBA services from Click & Drop API", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          carrierName: "Royal Mail OBA",
          shippingAccountName: "Royal Mail OBA",
          services: [
            { serviceCode: "TPN24", serviceName: "Tracked 24" },
            { serviceCode: "OTA", serviceName: "International Tracked On Account" },
          ],
        },
      ],
    }) as any

    const result = await fetchRoyalMailServices(
      { CLICKANDDROP_AUTH_KEY: "test-token" } as any,
      true
    )

    expect(result.live).toBe(true)
    expect(result.shippingAccountName).toBe("Royal Mail OBA")
    expect(result.services.some((s) => s.code === "TPN24" && s.region === "UK")).toBe(true)
    expect(result.services.some((s) => s.code === "OTA" && s.region === "INTL")).toBe(true)
  })

  it("creates order, fetches PDF label, and deletes order cleanly", async () => {
    const mockFetch = jest
      .fn()
      // 1. GET /services
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            carrierName: "Royal Mail OBA",
            shippingAccountName: "Royal Mail OBA",
            services: [{ serviceCode: "TPN24", serviceName: "Tracked 24" }],
          },
        ],
      })
      // 2. POST /orders
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          successCount: 1,
          errorsCount: 0,
          createdOrders: [
            {
              orderIdentifier: 98765432,
              trackingNumber: "AB123456789GB",
              label: "JVBERi0xLjQK",
            },
          ],
        }),
      })
      // 3. GET /orders/{id}/label
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => "application/pdf" },
        arrayBuffer: async () => Buffer.from("%PDF-1.4"),
      })
      // 4. DELETE /orders/{id}
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ deletedOrders: [{ orderIdentifier: 98765432 }], errors: [] }),
      })

    global.fetch = mockFetch as any
    const env = { CLICKANDDROP_AUTH_KEY: "test-token" } as any

    const created = await createClickAndDropOrder(
      {
        orderReference: "PEP-9999",
        serviceCode: "TPN",
        order: {
          subtotal: 50,
          total: 50,
          shipping_address: {
            first_name: "Test",
            last_name: "User",
            address_1: "1 Test St",
            city: "Leeds",
            postal_code: "LS8 5DR",
            country_code: "GB",
          },
          items: [{ title: "Vial", quantity: 1, unit_price: 50 }],
        },
      },
      env
    )

    expect(created.effectiveServiceCode).toBe("TPN24")
    expect(created.createdOrder.orderIdentifier).toBe(98765432)
    expect(created.createdOrder.trackingNumber).toBe("AB123456789GB")

    const label = await fetchClickAndDropLabel(98765432, { documentType: "postageLabel" }, env)
    expect(label.labelBase64).toBe(Buffer.from("%PDF-1.4").toString("base64"))

    const del = await deleteClickAndDropOrder(98765432, env)
    expect(del.ok).toBe(true)
    expect(del.deletedOrders).toHaveLength(1)
  })
})
