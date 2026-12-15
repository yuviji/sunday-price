import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PAGE_TITLE } from "@/lib/constants.ts";
import { genericMetadata } from "@/lib/share-meta.ts";
import { siteUrl } from "@/lib/site.ts";
import "./globals.css";
import { Dock } from "./dock.tsx";

const franklin = localFont({ src: "./fonts/LibreFranklin.ttf", weight: "100 900", variable: "--font-franklin", display: "swap" });

const DESCRIPTION = "What a tokenized stock on Solana sells for right now, next to its Friday on-chain price.";

// The site-wide share image has no figure. Only a name's page with a dated, recent share (shareMetadata) carries one.
const site = genericMetadata();
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: PAGE_TITLE,
  description: DESCRIPTION,
  openGraph: site.openGraph,
  twitter: site.twitter,
};

export const viewport: Viewport = { themeColor: "#f3b299", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={franklin.variable}>
      <body>
        {children}
        <Dock />
      </body>
    </html>
  );
}
