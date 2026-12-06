import {
  applyClickAndDropPostage,
  buildClickAndDropOrderPayload,
  buildPackageFormatProfiles,
  createClickAndDropDraftOrder,
  deleteClickAndDropOrder,
  fetchRoyalMailServices,
  formatOrderIdentifierPath,
  generateClickAndDropLabel,
  isMobilePhoneForSms,
  toIsoAlpha3,
  updateClickAndDropOrderStatus,
  validatePackageSpec,
} from "../royal-mail"

describe("Royal Mail Click & Drop OBA 3-Step Client (strict, zero fallbacks)", () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
    jest.restoreAllMocks()
  })

  const sampleUkOrder = {
    id: "ord_123",
    display_id: 1001,
    subtotal: 150,
    total: 150,
    currency_code: "gbp",
    email: "researcher@example.com",
    shipping_methods: [{ amount: 0 }],
    shipping_address: {
      first_name: "Sarah",
      last_name: "Mitchell",
      company: "Oxford Lab",
      address_1: "South Parks Road",
      city: "Oxford",
      postal_code: "OX1 3QU",
      country_code: "gb",
      phone: "+44 1865 270000",
    },
    items: [
      {
        id: "item_1",
        title: "Complete Pen Set",
        variant_sku: "PEP-PEN-01",
        quantity: 1,
        unit_price: 150,
      },
    ],
  }

  const sampleUsOrder = {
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
        id: "item_2",
        title: "Freeze-Dried Vial",
        variant_sku: "PEP-VIAL-01",
        quantity: 2,
        unit_price: 40,
      },
    ],
  }

  it("builds official Royal Mail Packaging Profiles and validates dimensions/weight", () => {
    const profiles = buildPackageFormatProfiles({
      largeLetter: {
        weightInGrams: 110,
        dimensions: { heightInMms: 22, widthInMms: 130, depthInMms: 190 },
        isDefault: true,
      },
    })

    const largeLetter = profiles.find((p) => p.packageFormatIdentifier === "largeLetter")
    const parcel = profiles.find((p) => p.packageFormatIdentifier === "parcel")

    expect(largeLetter?.label).toBe("Large Letter")
    expect(largeLetter?.weightInGrams).toBe(110)
    expect(largeLetter?.dimensions).toEqual({ heightInMms: 22, widthInMms: 130, depthInMms: 190 })
    expect(largeLetter?.isDefault).toBe(true)
    expect(parcel?.isDefault).toBe(false)

    // Rejects parcel dimensions (80mm height) on Large Letter (max 25mm thickness)
    expect(() =>
      validatePackageSpec("largeLetter", 95, { heightInMms: 80, widthInMms: 160, depthInMms: 220 })
    ).toThrow(/exceed Royal Mail maximum/)

    // Rejects unsupported packageFormatIdentifier
    expect(() => validatePackageSpec("unknownBox", 100)).toThrow(/Unsupported Royal Mail/)
  })

  it("validates ISO 3166-1 country codes and UK SMS mobile numbers", () => {
    expect(toIsoAlpha3("gb")).toBe("GBR")
    expect(toIsoAlpha3("US")).toBe("USA")
    expect(() => toIsoAlpha3("XX")).toThrow(/Unrecognized destination country code/)

    expect(isMobilePhoneForSms("+44 7700 900123", "GB")).toBe(true)
    expect(isMobilePhoneForSms("07700900123", "GB")).toBe(true)
    expect(isMobilePhoneForSms("+44 1865 270000", "GB")).toBe(false)
  })

  it("formats numeric and string order identifiers safely", () => {
    expect(formatOrderIdentifierPath(1003)).toBe("1003")
    expect(formatOrderIdentifierPath("PEP-1042")).toBe("%22PEP-1042%22")
    expect(() => formatOrderIdentifierPath("")).toThrow(/orderIdentifier is required/)
  })

  it("fetches destination-scoped OBA services without synthetic AUTO or fallback services", async () => {
    await expect(fetchRoyalMailServices({}, {} as any)).rejects.toThrow(/not configured/)

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          carrierGuid: "ce6e495d-f2cc-4efd-bf69-0784d25bb322",
          carrierName: "Royal Mail OBA",
          shippingAccountName: "Royal Mail OBA",
          services: [
            {
              carrierServiceGuid: "svc-1",
              serviceCode: "TPN24",
              serviceName: "Tracked 24",
            },
          ],
        },
      ],
    })
    global.fetch = mockFetch as any

    const result = await fetchRoyalMailServices(
      {
        countryCode: "gb",
        postcode: "OX1 3QU",
        packageFormatIdentifier: "parcel",
        weightInGrams: 240,
      },
      { CLICKANDDROP_AUTH_KEY: "test-token" } as any
    )

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "/services?destinationCountryCode=GBR&destinationPostcode=OX1+3QU&packagingFormat=Parcel&packageWeight=240"
      ),
      expect.any(Object)
    )
    expect(result.shippingAccountName).toBe("Royal Mail OBA")
    expect(result.services).toHaveLength(1)
    expect(result.services[0].code).toBe("TPN24")
    expect(result.services.some((s) => s.code === "AUTO")).toBe(false)
  })

  it("separates Step 1 draft payload (no postageDetails) from Step 2 postaged payload", () => {
    // Step 1 draft omits postageDetails and label
    const draftPayload = buildClickAndDropOrderPayload({
      orderReference: "PEP-1001",
      weightInGrams: 240,
      packageFormatIdentifier: "parcel",
      dimensions: { heightInMms: 80, widthInMms: 160, depthInMms: 220 },
      order: sampleUkOrder,
    })

    const draftItem = draftPayload.items[0] as any
    expect(draftItem.postageDetails).toBeUndefined()
    expect(draftItem.label).toBeUndefined()
    expect(draftItem.packages[0].packageFormatIdentifier).toBe("parcel")

    // Step 2 rejects synthetic AUTO serviceCode
    expect(() =>
      buildClickAndDropOrderPayload({
        orderReference: "PEP-1001",
        serviceCode: "AUTO",
        weightInGrams: 240,
        packageFormatIdentifier: "parcel",
        order: sampleUkOrder,
      })
    ).toThrow(/explicit Royal Mail OBA serviceCode is required/)

    // Step 2 includes postageDetails + label.includeLabelInResponse=false
    const postagedPayload = buildClickAndDropOrderPayload({
      orderReference: "PEP-1001",
      serviceCode: "TPN24",
      serviceRegisterCode: "01",
      shippingAccountName: "Royal Mail OBA",
      weightInGrams: 240,
      packageFormatIdentifier: "parcel",
      dimensions: { heightInMms: 80, widthInMms: 160, depthInMms: 220 },
      order: sampleUkOrder,
    })

    const postagedItem = postagedPayload.items[0] as any
    expect(postagedItem.isRecipientABusiness).toBe(true)
    expect(postagedItem.postageDetails.serviceCode).toBe("TPN24")
    expect(postagedItem.postageDetails.serviceRegisterCode).toBe("01")
    expect(postagedItem.postageDetails.shippingAccountName).toBe("Royal Mail OBA")
    expect(postagedItem.postageDetails.receiveSmsNotification).toBe(false)
    expect(postagedItem.label.includeLabelInResponse).toBe(false)
  })

  it("includes customs declaration and NonStandardisedManufacturerId for international orders", () => {
    const payload = buildClickAndDropOrderPayload({
      orderReference: "PEP-1002",
      serviceCode: "MPR",
      weightInGrams: 240,
      packageFormatIdentifier: "parcel",
      order: sampleUsOrder,
    })

    const item = payload.items[0] as any
    expect(item.customsDeclarationCategory).toBe("eCommerceSaleOfGoods")
    expect(item.label.includeLabelInResponse).toBe(false)
    expect(item.label.includeCN).toBe(true)
    expect(item.packages[0].contents[0].NonStandardisedManufacturerId).toBe("PEP-VIAL-01")
    expect(item.packages[0].contents[0].originCountryCode).toBe("GB")
    expect(item.packages[0].contents[0].customsDeclarationCategory).toBe("saleOfGoods")
  })

  it("executes Step 1 (createClickAndDropDraftOrder) and verifies via GET /orders/{id}", async () => {
    const env = { CLICKANDDROP_AUTH_KEY: "test-token" } as any
    const mockFetch = jest
      .fn()
      // 1. POST /orders (without postageDetails)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          successCount: 1,
          errorsCount: 0,
          createdOrders: [{ orderIdentifier: 2001, orderReference: "PEP-1001" }],
        }),
      })
      // 2. GET /orders/2001 verification
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          orderIdentifier: 2001,
          orderReference: "PEP-1001",
          createdOn: "2026-12-06T12:00:00Z",
        }),
      })
    global.fetch = mockFetch as any

    const draft = await createClickAndDropDraftOrder(
      {
        orderReference: "PEP-1001",
        weightInGrams: 240,
        packageFormatIdentifier: "parcel",
        order: sampleUkOrder,
      },
      env
    )

    expect(draft.orderIdentifier).toBe(2001)
    expect(draft.verifiedAt).toBeTruthy()
    const postedBody = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(postedBody.items[0].postageDetails).toBeUndefined()
    expect(mockFetch.mock.calls[1][0]).toContain("/orders/2001")
  })

  it("executes Step 2 (applyClickAndDropPostage) with live /services check, verification, and rollback compensation", async () => {
    const env = { CLICKANDDROP_AUTH_KEY: "test-token" } as any

    // Case A: Rejects ineligible service (OTA for USA) BEFORE touching DELETE /orders
    const mockReject = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          shippingAccountName: "Royal Mail OBA",
          services: [{ serviceCode: "MPR", serviceName: "International Tracked" }],
        },
      ],
    })
    global.fetch = mockReject as any

    await expect(
      applyClickAndDropPostage(
        {
          order: sampleUsOrder,
          orderReference: "PEP-1002",
          existingOrderIdentifier: 2001,
          serviceCode: "OTA",
          weightInGrams: 240,
          packageFormatIdentifier: "parcel",
        },
        env
      )
    ).rejects.toThrow(/Service 'OTA' is not eligible/)
    expect(mockReject).toHaveBeenCalledTimes(1)

    // Case B: Rollback compensation restores un-postaged Step 1 draft if POST with postage fails
    const mockRollback = jest
      .fn()
      // 1. GET /services
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            shippingAccountName: "Royal Mail OBA",
            services: [{ serviceCode: "MPR", serviceName: "International Tracked" }],
          },
        ],
      })
      // 2. DELETE /orders/2001
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ deletedOrders: [{ orderIdentifier: 2001 }] }),
      })
      // 3. POST /orders (with postageDetails) -> fails validation
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          successCount: 0,
          errorsCount: 1,
          createdOrders: [],
          failedOrders: [
            {
              errors: [
                {
                  errorCode: 400,
                  errorMessage: "Invalid serviceRegisterCode",
                  fields: [{ fieldName: "serviceRegisterCode", value: "99" }],
                },
              ],
            },
          ],
        }),
      })
      // 4. Compensation POST /orders (un-postaged draft restored -> #2002)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          successCount: 1,
          errorsCount: 0,
          createdOrders: [{ orderIdentifier: 2002, orderReference: "PEP-1002" }],
        }),
      })
    global.fetch = mockRollback as any

    let caughtErr: any
    try {
      await applyClickAndDropPostage(
        {
          order: sampleUsOrder,
          orderReference: "PEP-1002",
          existingOrderIdentifier: 2001,
          serviceCode: "MPR",
          serviceRegisterCode: "99",
          weightInGrams: 240,
          packageFormatIdentifier: "parcel",
        },
        env
      )
    } catch (e) {
      caughtErr = e
    }
    expect(caughtErr?.message).toContain("Invalid serviceRegisterCode [serviceRegisterCode: 99]")
    expect(caughtErr?.restoredOrderIdentifier).toBe(2002)
    // Verify compensation POST omitted postageDetails (restored Step 1 'New' draft)
    const compensationBody = JSON.parse(mockRollback.mock.calls[3][1].body)
    expect(compensationBody.items[0].postageDetails).toBeUndefined()

    // Case C: Happy path Step 2 -> GET /services -> DELETE #2002 -> POST postaged -> GET #2003 verification
    const mockSuccess = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            shippingAccountName: "Royal Mail OBA",
            services: [{ serviceCode: "MPR", serviceName: "International Tracked" }],
          },
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ deletedOrders: [{ orderIdentifier: 2002 }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          successCount: 1,
          errorsCount: 0,
          createdOrders: [{ orderIdentifier: 2003, orderReference: "PEP-1002" }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          orderIdentifier: 2003,
          orderReference: "PEP-1002",
          trackingNumber: "RN123456789GB",
          createdOn: "2026-12-06T12:05:00Z",
        }),
      })
    global.fetch = mockSuccess as any

    const postaged = await applyClickAndDropPostage(
      {
        order: sampleUsOrder,
        orderReference: "PEP-1002",
        existingOrderIdentifier: 2002,
        serviceCode: "MPR",
        weightInGrams: 240,
        packageFormatIdentifier: "parcel",
      },
      env
    )

    expect(postaged.orderIdentifier).toBe(2003)
    expect(postaged.serviceCode).toBe("MPR")
    expect(postaged.trackingNumber).toBe("RN123456789GB")
    expect(postaged.verifiedAt).toBeTruthy()
  })

  it("executes Step 3 label generation (%PDF- verification), despatch status update, and deletion", async () => {
    const mockFetch = jest
      .fn()
      // Step 3: GET /orders/2003/label -> valid %PDF-1.4
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => "application/pdf" },
        arrayBuffer: async () => Buffer.from("%PDF-1.4\n..."),
      })
      // Step 3 verification failure if non-PDF bytes returned
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => "application/pdf" },
        arrayBuffer: async () => Buffer.from("NOT-A-PDF"),
      })
      // Step 3 error check: GET /orders/1003/label -> 400 OrderValidationError
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify([
            {
              code: "OrderValidationError",
              message: "Label generation only available for orders with postage applied status",
            },
          ]),
      })
      // Despatch: PUT /orders/status -> despatched
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ updatedOrders: [{ orderIdentifier: 2003 }] }),
      })
      // Delete: DELETE /orders/2003
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ deletedOrders: [{ orderIdentifier: 2003 }] }),
      })
    global.fetch = mockFetch as any

    const env = { CLICKANDDROP_AUTH_KEY: "test-token" } as any

    const label = await generateClickAndDropLabel(
      2003,
      { documentType: "postageLabel", includeCN: false },
      env
    )
    expect(Buffer.from(label.labelBase64, "base64").toString("utf8")).toContain("%PDF-1.4")

    await expect(
      generateClickAndDropLabel(2003, { documentType: "postageLabel" }, env)
    ).rejects.toThrow(/not a valid PDF document/)

    await expect(
      generateClickAndDropLabel(1003, { documentType: "postageLabel" }, env)
    ).rejects.toThrow("Label generation only available for orders with postage applied status")

    const statusRes = await updateClickAndDropOrderStatus(
      [{ orderIdentifier: 2003, status: "despatched", trackingNumber: "RN123456789GB" }],
      env
    )
    expect(statusRes.updatedOrders).toHaveLength(1)

    const delRes = await deleteClickAndDropOrder(2003, env)
    expect(delRes.deletedOrders).toHaveLength(1)
  })
})
