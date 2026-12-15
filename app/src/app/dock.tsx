"use client";
import { TabBar, type Tab } from "../ui/TabBar.tsx";

const TABS: Tab[] = [
  {
    href: "/replay",
    label: "Weekends",
    match: (p: string) => p.startsWith("/replay") || p.startsWith("/record"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 6h12v13H6a2 2 0 0 1-2-2z" />
        <path d="M16 9h4v8a2 2 0 0 1-2 2h-2" />
        <path d="M7 10h6M7 14h6" />
      </svg>
    ),
  },
  {
    href: "/",
    label: "Today",
    match: (p: string) => p === "/" || /^\/[A-Za-z]{3,5}x$/.test(p),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12.5V4h8.5L20 12.5 12.5 20z" />
        <circle cx="7.5" cy="8" r="1.3" />
      </svg>
    ),
  },
  {
    href: "/stocks",
    label: "Stocks",
    match: (p: string) => p.startsWith("/stocks"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="8" height="7" />
        <rect x="13" y="4" width="8" height="7" />
        <rect x="3" y="13" width="8" height="7" />
        <rect x="13" y="13" width="8" height="7" />
      </svg>
    ),
  },
  {
    href: "/holdings",
    label: "Wallet",
    match: (p: string) => p.startsWith("/holdings"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6" width="18" height="13" rx="2.5" />
        <path d="M3 9.5h13.5a2 2 0 0 1 2 2V12" />
        <circle cx="16.5" cy="13.5" r="1.2" />
      </svg>
    ),
  },
];

/** The shared TabBar with the four sections. A receipt marks no tab. */
export function Dock() {
  return <TabBar tabs={TABS} />;
}
