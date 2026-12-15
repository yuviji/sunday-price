"use client";
import { useEffect, useRef, useState } from "react";
import { Art } from "./Art.tsx";

const ALT = "A ticket stamped with a check";
const HOLD_MS = 300;

/**
 * The ticket stamp: plays once, muted, and holds its end frame before onDone. With reduced motion it shows the
 * stamped still instead. If the video can't play, it stops waiting and calls onDone anyway.
 */
export function Stamp({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [still] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let fired = false;
    const finish = (after: number) => {
      if (fired) return;
      fired = true;
      timers.push(window.setTimeout(() => done.current(), after));
    };
    const timers: number[] = [];
    if (still) {
      finish(HOLD_MS * 2);
      return () => timers.forEach(clearTimeout);
    }
    const v = ref.current;
    if (!v) return;
    const ended = () => finish(HOLD_MS);
    v.addEventListener("ended", ended);
    timers.push(window.setTimeout(() => finish(0), 3_200));
    v.play().catch(() => finish(0));
    return () => {
      v.removeEventListener("ended", ended);
      timers.forEach(clearTimeout);
    };
  }, [still]);

  if (still) return <Art name="success-ticket-stamped" slot="spot" alt={ALT} />;
  return (
    <video ref={ref} className="ui-art art-spot" muted playsInline preload="auto" poster="/art/ticket-stamp-poster.webp" width={240} height={240} role="img" aria-label={ALT}>
      <source src="/art/ticket-stamp.webm" type="video/webm" />
      <source src="/art/ticket-stamp.mp4" type="video/mp4" />
    </video>
  );
}
