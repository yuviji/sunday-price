"use client";
/* eslint-disable @next/next/no-img-element */
import { TabBar, type Tab } from "../ui/TabBar.tsx";

/** A tab's ink drawing at 28px. The tab's own label names it, so the image itself is silent. */
const icon = (name: string) => (
  <img src={`/art/tab-${name}-alpha@1x.webp`} srcSet={`/art/tab-${name}-alpha@1x.webp 1x, /art/tab-${name}-alpha@2x.webp 2x`} width={28} height={28} alt="" decoding="async" />
);

const TABS: Tab[] = [
  { href: "/replay", label: "Weekends", match: (p: string) => p.startsWith("/replay") || p.startsWith("/record"), icon: icon("weekends") },
  { href: "/", label: "Today", match: (p: string) => p === "/" || /^\/[A-Za-z]{3,5}x$/.test(p), icon: icon("today") },
  { href: "/stocks", label: "Stocks", match: (p: string) => p.startsWith("/stocks"), icon: icon("stocks") },
  { href: "/holdings", label: "Wallet", match: (p: string) => p.startsWith("/holdings"), icon: icon("wallet") },
];

/** The shared TabBar with the four sections. A receipt marks no tab. */
export function Dock() {
  return <TabBar tabs={TABS} />;
}
