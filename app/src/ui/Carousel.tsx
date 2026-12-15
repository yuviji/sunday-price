"use client";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Every chip or pill set is this: a swipeable row of 120 by 140 cards, 24px apart, 20px side padding, snapping to each
 * card, no scrollbar, no dots. When the cards don't all fit, their width is tuned (100 to 150px) so the next card always
 * peeks about 40px at the edge. Arrow buttons show on desktop hover only and are hidden from assistive tech.
 */
export function Carousel({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const size = () => {
      const n = el.children.length;
      const w = el.clientWidth;
      const pad = parseFloat(getComputedStyle(el).paddingLeft) || 20;
      // Side padding, 24px gaps, a 40px peek.
      if (n * 144 - 24 + 2 * pad <= w) return el.style.removeProperty("--card-w");
      const full = Math.max(1, Math.round((w - pad - 40) / 144));
      el.style.setProperty("--card-w", `${Math.min(150, Math.max(100, Math.floor((w - pad - 40) / full - 24)))}px`);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const step = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * 144, behavior: "smooth" });
  return (
    <div className={`ui-carousel-wrap${className ? ` ${className}` : ""}`}>
      <div ref={row} className="ui-carousel" data-carousel="" role="list" aria-label={label}>
        {children}
      </div>
      <button type="button" className="ui-carousel-arrow is-prev" aria-hidden="true" tabIndex={-1} onClick={() => step(-1)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <button type="button" className="ui-carousel-arrow is-next" aria-hidden="true" tabIndex={-1} onClick={() => step(1)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  );
}

type CardProps = { logo: string; symbol: string; value: string; label: string; current?: boolean; href?: string; onClick?: () => void; [k: `data-${string}`]: string | undefined };

/** One card: the token logo at 40px, the symbol and one value. A link or a button; the whole card is the press target. */
export function Card({ logo, symbol, value, label, current, href, onClick, ...data }: CardProps) {
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ui-card-logo" src={`/logos/${logo}.webp`} width={40} height={40} alt="" />
      <span className="ui-card-symbol">{symbol}</span>
      <span className="ui-card-value">{value}</span>
    </>
  );
  const cls = `ui-card${current ? " is-current" : ""}`;
  return (
    <div role="listitem" className="ui-card-slot" data-card="">
      {href ? (
        <a className={cls} href={href} aria-label={label} aria-current={current ? "page" : undefined} {...data}>{body}</a>
      ) : (
        <button type="button" className={cls} aria-label={label} aria-pressed={current ? "true" : "false"} onClick={onClick} {...data}>{body}</button>
      )}
    </div>
  );
}
