import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";


const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Tsumi - Send Me. Safely.",
    template: "%s | Tsumi",
  },
  description: "Request errands, track live, and pay securely via escrow. Tsumi connects you with verified runners across Ghana",
  keywords: [
    "delivery",
    "errands",
    "Ghana",
    "trusted delivery",
    "courier",
    "errand runner",
    "escrow",
    "parcel",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    title: "Tsumi - Send Me. Safely.",
    description:
      "Premium errand and delivery platform built for trust and speed",
    siteName: "Tsumi",
    locale: "en_GB",
  },
  twitter: {
    card: "summary_large_image",
    site: "@tsumi",
    creator: "@tsumi",
    title: "Tsumi - Send Me. Safely.",
    description:
      "Premium errand and delivery platform built for trust and speed",
  },
  category: "business",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0b" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${spaceGrotesk.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}


