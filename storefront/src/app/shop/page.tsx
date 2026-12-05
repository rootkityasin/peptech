import { Suspense } from "react"
import { ShopCatalog } from "@/components/catalog/ShopCatalog"
import { CatalogSkeleton } from "@/components/ui/Skeletons"
import { getCatalogProducts } from "@/lib/medusa"

export const revalidate = false

export const metadata = {
  title: "PEPTECH® Shop Catalog | Precision Pen Systems, Cartridges & Vials",
  description: "Browse the complete PEPTECH® catalog: Complete Pen Sets, Refill Cartridges, and Freeze-Dried Vials.",
}

export default async function ShopPage() {
  const products = await getCatalogProducts({ limit: 100 }).catch(() => [])

  return (
    <Suspense fallback={<CatalogSkeleton category="all" />}>
      <ShopCatalog key="all" initialCategory="all" initialProducts={products} />
    </Suspense>
  )
}
