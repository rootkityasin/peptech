import { Suspense } from "react"
import { ShopCatalog } from "@/components/catalog/ShopCatalog"
import { CatalogSkeleton } from "@/components/ui/Skeletons"
import { getCatalogProducts } from "@/lib/medusa"

export const revalidate = false

export const metadata = {
  title: "Freeze-Dried Vials | PEPTECH® Peptide Vials",
  description: "Lyophilised freeze-dried peptides in vacuum-sealed borosilicate glass vials.",
}

export default async function FreezeDriedVialsPage() {
  const products = await getCatalogProducts({ limit: 100 }).catch(() => [])

  return (
    <Suspense fallback={<CatalogSkeleton category="vials" />}>
      <ShopCatalog key="vials" initialCategory="vials" initialProducts={products} />
    </Suspense>
  )
}

