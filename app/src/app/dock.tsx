"use client";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";

const ITEMS = [
  {
    href: "/replay",
    label: "Weekends",
    match: (p: string) => p === "/" || p.startsWith("/replay") || p.startsWith("/receipt") || p.startsWith("/record"),
    icon: (
      <>
        <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
        <path d="M3 4.5v4h4" />
        <path d="M12 8v4.2l2.8 1.8" />
      </>
    ),
  },
  {
    href: "/NVDAx",
    label: "Sell now",
    match: (p: string) => /^\/[A-Za-z]{3,5}x$/.test(p),
    icon: (
      <>
        <path d="M4 17l5-5 4 3 7-8" />
        <path d="M15 7h5v5" />
      </>
    ),
  },
  {
    href: "/stocks",
    label: "Stocks",
    match: (p: string) => p.startsWith("/stocks"),
    icon: (
      <>
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M21 20H3" />
      </>
    ),
  },
  {
    href: "/holdings",
    label: "Wallet",
    match: (p: string) => p.startsWith("/holdings"),
    icon: (
      <>
        <rect x="3" y="6" width="18" height="13" rx="2.5" />
        <path d="M3 9.5h13.5a2 2 0 0 1 2 2V12" />
        <circle cx="16.5" cy="13.5" r="1.2" />
      </>
    ),
  },
];

/** Four places, one tap each. Icons first; the word shows beside the icon only where there is room. */
export function Dock() {
  const path = usePathname() ?? "/";
  const active = ITEMS.findIndex((it) => it.match(path));
  return (
    <nav className="dock" aria-label="Sections" style={{ "--a": Math.max(0, active), "--on": active < 0 ? 0 : 1 } as CSSProperties}>
      <span className="dock-pill" aria-hidden="true" />
      {ITEMS.map((it, i) => (
        <a key={it.href} href={it.href} className={i === active ? "is-on" : undefined} aria-current={i === active ? "page" : undefined}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {it.icon}
          </svg>
          <span className="dock-word">{it.label}</span>
        </a>
      ))}
    </nav>
  );
}
