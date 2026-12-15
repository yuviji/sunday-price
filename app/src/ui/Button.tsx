import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "icon";
type Common = { variant?: Variant; children: ReactNode; className?: string };

const cls = (variant: Variant, className = "") => `ui-btn ui-${variant} ${className}`.trim();

/** primary: 56px pill. secondary: text, no underline, 44px target. icon: 40px round. Press scale 0.97 over 100ms. Disabled: aria-disabled, 72% mix. */
export function Button({ variant = "primary", className, children, disabled, ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={cls(variant, className)} aria-disabled={disabled || rest["aria-disabled"] || undefined}>
      {children}
    </button>
  );
}

/** The same button as a link to one of our own screens. Never underlined text. */
export function ButtonLink({ variant = "secondary", className, children, ...rest }: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a {...rest} className={cls(variant, className)}>
      {children}
    </a>
  );
}

/** A secondary button with an arrow-out icon, for a page outside the app ("See it on GeckoTerminal"). */
export function ExternalButton({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls("secondary", `ui-ext ${className ?? ""}`)}>
      {children}
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5" />
      </svg>
    </a>
  );
}
