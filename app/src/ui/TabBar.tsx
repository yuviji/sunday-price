"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export type Tab = { href: string; label: string; match: (path: string) => boolean; icon: ReactNode };

/** The bottom bar: one object icon per section. The selected one lifts 4px, scales 1.1 and shows its label; the rest are icons at 60%. */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  const path = usePathname() ?? "/";
  const active = tabs.findIndex((t) => t.match(path));
  return (
    <nav className="ui-tabbar" data-chrome="tabbar" aria-label="Sections">
      {tabs.map((t, i) => (
        <Link key={t.href} href={t.href} className={`ui-tab${i === active ? " is-on" : ""}`} aria-current={i === active ? "page" : undefined}>
          <span className="ui-tab-icon" aria-hidden="true">{t.icon}</span>
          <span className="ui-tab-label">{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
