"use client";
import { useCallback, useEffect, useState } from "react";

/**
 * A pushed full screen kept in browser history, so the browser's Back closes it. While one is open the page renders
 * only that screen (one layer) and the TabBar hides (html[data-pushed]).
 */
export function usePushed(name: string) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sync = () => setOpen(window.history.state?.screen === name);
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [name]);
  useEffect(() => {
    if (open) document.documentElement.dataset.pushed = name;
    else if (document.documentElement.dataset.pushed === name) delete document.documentElement.dataset.pushed;
    if (open) window.scrollTo({ top: 0 });
  }, [open, name]);
  const push = useCallback(() => {
    window.history.pushState({ ...(window.history.state ?? {}), screen: name }, "");
    setOpen(true);
  }, [name]);
  const back = useCallback(() => {
    if (window.history.state?.screen === name) window.history.back();
    else setOpen(false);
  }, [name]);
  return { open, push, back };
}
