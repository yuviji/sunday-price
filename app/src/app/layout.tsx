import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PAGE_TITLE } from "@/lib/constants.ts";
import "./globals.css";

const franklin = localFont({ src: "./fonts/LibreFranklin.ttf", weight: "100 900", variable: "--font-franklin", display: "swap" });

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: "What a tokenized stock on Solana sells for right now, next to its Friday on-chain price.",
};

export const viewport: Viewport = { themeColor: "#f3b299", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={franklin.variable}>
      <body>{children}</body>
    </html>
  );
}
