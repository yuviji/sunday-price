"use client";
import { usePathname } from "next/navigation";

const ITEMS = [
  {
    href: "/replay",
    label: "Weekends",
    match: (p: string) => p.startsWith("/replay") || p.startsWith("/record"),
    icon: (
      <>
        <path d="M4 6h12v13H6a2 2 0 0 1-2-2z" />
        <path d="M16 9h4v8a2 2 0 0 1-2 2h-2" />
        <path d="M7 10h6M7 14h6" />
      </>
    ),
  },
  {
    href: "/NVDAx",
    label: "Today",
    match: (p: string) => p === "/" || /^\/[A-Za-z]{3,5}x$/.test(p),
    icon: (
      <>
        <path d="M3 12.5V4h8.5L20 12.5 12.5 20z" />
        <circle cx="7.5" cy="8" r="1.3" />
      </>
    ),
  },
  {
    href: "/stocks",
    label: "Stocks",
    match: (p: string) => p.startsWith("/stocks"),
    icon: (
      <>
        <rect x="3" y="4" width="8" height="7" />
        <rect x="13" y="4" width="8" height="7" />
        <rect x="3" y="13" width="8" height="7" />
        <rect x="13" y="13" width="8" height="7" />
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

/** Four paper tabs, one tap each. The active tab is underlined in ink; the word shows under the icon on phones and beside it on wide screens. A receipt marks no tab. */
export function Dock() {
  const path = usePathname() ?? "/";
  const active = ITEMS.findIndex((it) => it.match(path));
  return (
    <nav className="dock" aria-label="Sections">
      {ITEMS.map((it, i) => (
        <a key={it.href} href={it.href} aria-label={it.label} className={i === active ? "is-on" : undefined} aria-current={i === active ? "page" : undefined}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {it.icon}
          </svg>
          <span className="dock-word">{it.label}</span>
        </a>
      ))}
    </nav>
  );
}
