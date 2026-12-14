import type { Metadata, Viewport } from "next"
import { Geist } from "next/font/google"
import "./globals.css"
import { CustomerProvider } from "@/context/CustomerContext"
import { SoundProvider } from "@/context/SoundContext"
import { CartProvider } from "@/components/cart/CartContext"
import { CartDrawer } from "@/components/cart/CartDrawer"
import { CustomDialogProvider } from "@/components/ui/CustomDialog"
import { Header } from "@/components/layout/Header"
import { Footer } from "@/components/layout/Footer"
import { WhatsappFloatingCard } from "@/components/layout/WhatsappFloatingCard"
import { GoogleTagManager } from "@/components/analytics/GoogleTagManager"
import { MetaPixel } from "@/components/analytics/MetaPixel"
import { TikTokPixel } from "@/components/analytics/TikTokPixel"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
  preload: false,
})

export const metadata: Metadata = {
  metadataBase: new URL("https://peptech.bio"),
  title: {
    default: "PEPTECH® | Quality. Safety. Precision.",
    template: "%s | PEPTECH®",
  },
  description: "The Complete PEPTECH® System. Reusable precision pen systems, prefilled refill cartridges, and batch-tested freeze-dried vials.",
  icons: {
    icon: [
      { url: "/favicon.ico", type: "image/x-icon" },
      { url: "/images/stripe-icon.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    locale: "en_GB",
    url: "https://peptech.bio",
    siteName: "PEPTECH®",
    title: "PEPTECH® | Quality. Safety. Precision.",
    description: "The Complete PEPTECH® System. Reusable precision pen systems, prefilled refill cartridges, and batch-tested freeze-dried vials.",
  },
  twitter: {
    card: "summary_large_image",
    title: "PEPTECH® | Quality. Safety. Precision.",
    description: "The Complete PEPTECH® System. Reusable precision pen systems, prefilled refill cartridges, and batch-tested freeze-dried vials.",
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} h-full antialiased font-sans`}
      suppressHydrationWarning
    >
      <body
        className="min-h-full flex flex-col bg-white text-slate-900 font-sans overflow-x-hidden max-w-full"
        suppressHydrationWarning
      >
        <GoogleTagManager />
        <MetaPixel pixelId={process.env.META_PIXEL_ID} />
        <TikTokPixel pixelId={process.env.TIKTOK_PIXEL_ID} />
        <CustomDialogProvider>
          <CustomerProvider>
            <CartProvider>
              <SoundProvider>
                <Header />
                <div className="flex-1">{children}</div>
                <Footer />
                <CartDrawer />
                <WhatsappFloatingCard />
              </SoundProvider>
            </CartProvider>
          </CustomerProvider>
        </CustomDialogProvider>
      </body>
    </html>
  )
}
