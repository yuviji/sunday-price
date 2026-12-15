"use client";

import { useState } from "react";

/** A quiet text control that copies this page's own link. Success shows as the copy glyph turning into a tick for 2s, never as text. */
export function CopyLink() {
  const [state, setState] = useState<"" | "ok" | "no">("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setState("ok");
      setTimeout(() => setState(""), 2000);
    } catch {
      setState("no");
      setTimeout(() => setState(""), 5000);
    }
  };
  return (
    <button type="button" className={`ui-btn ui-secondary rc-copy${state === "ok" ? " is-done" : ""}`} onClick={copy}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {state === "ok" ? <path d="M5 12.5l4.5 4.5L19 7" /> : <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>}
      </svg>
      {state === "no" ? "Copy it from the address bar" : "Copy link"}
    </button>
  );
}
