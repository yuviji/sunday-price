"use client";

import { useState } from "react";

/** A quiet text control that copies this page's own link. */
export function CopyLink() {
  const [done, setDone] = useState<"" | "ok" | "no">("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setDone("ok");
    } catch {
      setDone("no");
    }
    setTimeout(() => setDone(""), 5000);
  };
  return (
    <button type="button" className="ui-btn ui-secondary rc-copy" onClick={copy}>
      {done === "ok" ? "Link copied" : done === "no" ? "Copy it from the address bar" : "Copy link"}
    </button>
  );
}
