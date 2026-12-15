"use client";

import { useEffect, useState, type ReactNode } from "react";

// A paper object with a front and a back (spec M2). The whole face is a real button
// (`.flip-hit`) under the content; links, buttons and fields on a face stay clickable.
// Escape flips back. The hidden face is inert. Reduced motion crossfades (CSS).
export function Flip({
  front,
  back,
  className = "",
  frontLabel,
  backLabel,
  flipped,
  onFlippedChange,
  faceClassName = "",
}: {
  front: ReactNode;
  back: ReactNode;
  className?: string;
  frontLabel: string;
  backLabel: string;
  flipped?: boolean;
  onFlippedChange?: (back: boolean) => void;
  faceClassName?: string;
}) {
  const [own, setOwn] = useState(false);
  const [moved, setMoved] = useState(false);
  const isBack = flipped ?? own;
  const set = (v: boolean) => {
    setMoved(true);
    if (flipped === undefined) setOwn(v);
    onFlippedChange?.(v);
  };
  useEffect(() => {
    if (!isBack) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") set(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  return (
    <div className={`flip ${isBack ? "is-back" : ""} ${moved ? "is-moved" : ""} ${className}`}>
      <div className="flip-card">
        <div className={`face face-front ${faceClassName}`} inert={isBack} aria-hidden={isBack || undefined}>
          <button type="button" className="flip-hit" aria-label={frontLabel} onClick={() => set(true)} />
          <div className="flip-content">{front}</div>
        </div>
        <div className={`face face-back ${faceClassName}`} inert={!isBack} aria-hidden={!isBack || undefined}>
          <button type="button" className="flip-hit" aria-label={backLabel} onClick={() => set(false)} />
          <div className="flip-content">{back}</div>
        </div>
      </div>
    </div>
  );
}
