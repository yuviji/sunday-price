import type { ReactNode } from "react";

/** A full-viewport view with safe-area insets, on the flat page colour. One at a time; a pushed one slides in 24px and fades. */
export function Screen({ children, pushed = false, name, className = "" }: { children: ReactNode; pushed?: boolean; name?: string; className?: string }) {
  return (
    <div className={`ui-screen${pushed ? " is-pushed" : ""} ${className}`.trim()} data-screen={name}>
      {children}
    </div>
  );
}
