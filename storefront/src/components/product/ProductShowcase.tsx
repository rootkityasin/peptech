"use client"

import React, { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CatalogProduct } from "@/data/catalog"
import { ProductGallery } from "./ProductGallery"
import { ProductBuyBox } from "./ProductBuyBox"
import { ProductFormatSwitcher } from "./ProductFormatSwitcher"
import { ProductTechnicalSpecs } from "./ProductTechnicalSpecs"
import { PeptechJourney } from "./PeptechJourney"
import { CompleteSetsSection } from "./CompleteSetsSection"
import { RefillsSection } from "./RefillsSection"
import { VialsSection } from "./VialsSection"
import { TrustBadgesStrip } from "./TrustBadgesStrip"
import { QualityAssuranceSection } from "./QualityAssuranceSection"
import { ResourceCardsSection } from "./ResourceCardsSection"
import { ProductReviewsSection } from "./ProductReviewsSection"

interface ProductShowcaseProps {
  initialProduct: CatalogProduct
  penSetProduct?: CatalogProduct | null
  cartridgeProduct?: CatalogProduct | null
  vialProduct?: CatalogProduct | null
  allProducts?: CatalogProduct[]
}

export function ProductShowcase({
  initialProduct,
  penSetProduct,
  cartridgeProduct,
  vialProduct,
  allProducts,
}: ProductShowcaseProps) {
  const router = useRouter()
  const [currentProduct, setCurrentProduct] = useState<CatalogProduct>(initialProduct)

  // Sync state if initialProduct changes (e.g. from server component revalidation)
  useEffect(() => {
    queueMicrotask(() => {
      setCurrentProduct(initialProduct)
    })
  }, [initialProduct])

  // Automatically refresh server props when admin tabs back into the browser
  useEffect(() => {
    const handleFocus = () => {
      router.refresh()
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [router])

  const handleSelectFormat = (newProduct: CatalogProduct) => {
    setCurrentProduct(newProduct)
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `/products/${newProduct.handle}`)
    }
  }

  const categoryHref =
    currentProduct.format === "refill-cartridge"
      ? "/refills"
      : currentProduct.format === "freeze-dried-vial"
      ? "/vials"
      : "/pen-sets"

  const categoryName =
    currentProduct.format === "refill-cartridge"
      ? "Refill Cartridges"
      : currentProduct.format === "freeze-dried-vial"
      ? "Freeze-Dried Vials"
      : "Complete Pen Sets"

  const galleryImages =
    currentProduct.images && currentProduct.images.length > 0
      ? currentProduct.images
      : currentProduct.image
      ? [currentProduct.image]
      : []

  return (
    <div className="bg-white min-h-screen text-slate-900">
      
      {/* Breadcrumbs Section */}
      <div className="bg-white flex items-start justify-center py-3.5 sm:py-[18px] w-full border-b border-[#e2e8f0]" data-name="Breadcrumbs Section">
        <nav aria-label="Breadcrumb" className="flex items-center max-w-[1240px] w-full px-4 sm:px-6 min-w-0" data-name="Breadcrumb Inner">
          <div className="flex flex-wrap items-center gap-x-[8px] gap-y-1 min-w-0 text-[12px] sm:text-[13px]">
            <Link href="/" className="font-normal text-[#64748b] hover:text-[#0b1f3a] transition-colors shrink-0">
              Home
            </Link>
            <span className="font-normal text-[#cbd5e1] text-[11px] sm:text-[12px] shrink-0" aria-hidden="true">{`>`}</span>
            <Link href="/shop" className="font-normal text-[#64748b] hover:text-[#0b1f3a] transition-colors shrink-0">
              Shop
            </Link>
            <span className="font-normal text-[#cbd5e1] text-[11px] sm:text-[12px] shrink-0" aria-hidden="true">{`>`}</span>
            <Link href={categoryHref} className="font-normal text-[#64748b] hover:text-[#0b1f3a] transition-colors shrink-0">
              {categoryName}
            </Link>
            <span className="font-normal text-[#cbd5e1] text-[11px] sm:text-[12px] shrink-0" aria-hidden="true">{`>`}</span>
            <span className="font-medium text-[#0b1f3a] truncate max-w-full sm:max-w-[340px]">
              {currentProduct.name.replace("\n", " ")}
            </span>
          </div>
        </nav>
      </div>

      {/* Main Product Showcase */}
      <section className="bg-white flex flex-col items-center justify-center pb-[48px] pt-[24px] w-full" data-name="Main Product Showcase">
        <div className="flex flex-col lg:flex-row items-start justify-between max-w-[1240px] w-full px-4 sm:px-6 gap-[40px] lg:gap-[60px]" data-name="Showcase Inner">
          
          {/* Left: Product Gallery */}
          <div className="w-full lg:flex-1 lg:max-w-[580px]">
            <ProductGallery images={galleryImages} title={currentProduct.name} />
          </div>

          {/* Right: Buy Box */}
          <div className="w-full lg:flex-1 lg:max-w-[600px]">
            <ProductFormatSwitcher
              currentFormat={currentProduct.format}
              penSet={penSetProduct || undefined}
              cartridge={cartridgeProduct || undefined}
              vial={vialProduct || undefined}
              onSelectFormat={handleSelectFormat}
              accentColor={currentProduct.accentColor}
            />

            <ProductBuyBox
                product={currentProduct}
                title={currentProduct.name}
                subtitle={currentProduct.contents || ""}
                description={currentProduct.description || ""}
                price={currentProduct.price}
                subscribePrice={currentProduct.subscribePrice}
                tag={
                  currentProduct.format === "freeze-dried-vial"
                    ? "FREEZE-DRIED VIAL"
                    : currentProduct.format === "refill-cartridge"
                    ? "REFILL CARTRIDGE"
                    : "COMPLETE PEN SET"
                }
                allProducts={allProducts}
                defaultCartridge={cartridgeProduct}
              />
          </div>

        </div>
      </section>

      {/* Format-Specific Specifications & Cross-Link Sections */}
      <ProductTechnicalSpecs product={currentProduct} />

      {currentProduct.format === "complete-pen-set" && (
        <>
          <PeptechJourney />
          <RefillsSection currentProduct={currentProduct} products={allProducts} />
          <VialsSection currentProduct={currentProduct} products={allProducts} />
        </>
      )}

      {currentProduct.format === "refill-cartridge" && (
        <>
          <CompleteSetsSection currentProduct={currentProduct} products={allProducts} />
          <VialsSection currentProduct={currentProduct} products={allProducts} />
        </>
      )}

      {currentProduct.format === "freeze-dried-vial" && (
        <>
          <RefillsSection currentProduct={currentProduct} products={allProducts} />
          <CompleteSetsSection currentProduct={currentProduct} products={allProducts} />
        </>
      )}

      {/* 5 Guarantee Badges Strip */}
      <TrustBadgesStrip />

      {/* Verified Product Reviews Section with Multi-Step Animated Modal */}
      <ProductReviewsSection
        productHandle={currentProduct.handle}
        productTitle={currentProduct.name}
      />

      {/* Quality Assurance & Analytical Standards */}
      <QualityAssuranceSection />

      {/* Action Resource Cards */}
      <ResourceCardsSection />

    </div>
  )
}
