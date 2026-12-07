import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PAGE_TITLE } from "@/lib/constants.ts";
import { siteUrl } from "@/lib/site.ts";
import "./globals.css";

const franklin = localFont({ src: "./fonts/LibreFranklin.ttf", weight: "100 900", variable: "--font-franklin", display: "swap" });

const DESCRIPTION = "What a tokenized stock on Solana sells for right now, next to its Friday on-chain price.";

// No site-wide og:image: a share image shows a live figure, so only a name's own page (with its amount) carries one.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: PAGE_TITLE,
  description: DESCRIPTION,
  openGraph: { title: PAGE_TITLE, description: DESCRIPTION, type: "website" },
};

export const viewport: Viewport = { themeColor: "#f3b299", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={franklin.variable}>
      <body>{children}</body>
    </html>
  );
}
