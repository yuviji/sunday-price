"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Errors only: success is confirmed by motion and the state change, never by text. */
export type NoticeMsg = { text: string };

/** The helper line under a screen's primary button: one message at a time, 5s, then back to its normal text. No toasts exist. */
export function Notice({ msg, idle = null, id }: { msg: NoticeMsg | null; idle?: string | null; id?: string }) {
  const text = msg?.text ?? idle;
  if (!text) return null;
  return (
    <p id={id} className={`ui-notice${msg ? " is-error" : ""}`} role={msg ? "status" : undefined}>
      {msg && (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.75" /><path d="M8 4.5v4M8 11v.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
      )}
      {text}
    </p>
  );
}

/** One notice per screen: show() replaces the current one and clears it after 5s; it clears on unmount (navigation). */
export function useNotice(ms = 5_000) {
  const [msg, setMsg] = useState<NoticeMsg | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: NoticeMsg) => {
    if (t.current) clearTimeout(t.current);
    setMsg(m);
    t.current = setTimeout(() => setMsg(null), ms);
  }, [ms]);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return { msg, show, clear: () => setMsg(null) };
}
