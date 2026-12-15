"use client";

import { useState } from "react";

/** A quiet text control that copies this page's own link. */
export function CopyLink() {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch {
      window.prompt("Copy this link", window.location.href);
    }
  };
  return (
    <button type="button" className="btn ghost small rc-copy" onClick={copy}>
      {done ? "Link copied" : "Copy link"}
    </button>
  );
}
