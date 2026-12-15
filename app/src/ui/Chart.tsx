"use client";
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

type Pt = { i: number; x: number; y: number };

/** Monotone cubic (Fritsch–Carlson) through the points of one unbroken run, as an SVG path. */
function monotone(run: Pt[]): string {
  if (run.length === 1) return `M${run[0].x},${run[0].y}`;
  const n = run.length;
  const d: number[] = [];
  const m: number[] = [];
  for (let k = 0; k < n - 1; k++) d.push((run[k + 1].y - run[k].y) / (run[k + 1].x - run[k].x));
  m.push(d[0]);
  for (let k = 1; k < n - 1; k++) m.push(d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2);
  m.push(d[n - 2]);
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) { m[k] = 0; m[k + 1] = 0; continue; }
    const a = m[k] / d[k];
    const b = m[k + 1] / d[k];
    const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[k] = t * a * d[k]; m[k + 1] = t * b * d[k]; }
  }
  let p = `M${run[0].x},${run[0].y}`;
  for (let k = 0; k < n - 1; k++) {
    const h = (run[k + 1].x - run[k].x) / 3;
    p += ` C${run[k].x + h},${run[k].y + m[k] * h} ${run[k + 1].x - h},${run[k + 1].y - m[k + 1] * h} ${run[k + 1].x},${run[k + 1].y}`;
  }
  return p;
}

/**
 * The one chart style (ROOT-FIX section 1, chart rules): one smooth series, 4px stroke, a flat 8% tint, clay beads for the
 * picked point and "now", an optional dashed reference line with a small pill, a 900ms draw-on, and press-and-drag
 * scrubbing that reports the point under the finger. No text inside the plot. Gaps (null) break the line.
 */
export function Chart({
  values,
  index,
  onScrub,
  onRelease,
  reference,
  label,
  valueText,
  start,
  end,
  height = 200,
}: {
  values: (number | null)[];
  index: number;
  onScrub?: (i: number) => void;
  onRelease?: () => void;
  reference?: { value: number; label: string };
  label: string;
  valueText: (i: number) => string;
  start?: string;
  end?: string;
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [drawn, setDrawn] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setDrawn(true), 950);
    return () => clearTimeout(t);
  }, []);

  const pad = 12;
  // The reference pill gets its own gutter on the right, so it never sits on the line.
  const right = reference ? 76 : pad;
  const { pts, lo, hi } = useMemo(() => {
    const ys = values.filter((v): v is number => v !== null);
    if (reference) ys.push(reference.value);
    let lo = Math.min(...ys);
    let hi = Math.max(...ys);
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const n = values.length;
    const x = (i: number) => pad + (n < 2 ? 0 : (i / (n - 1)) * (w - pad - right));
    const pts = values.map((v, i) => (v === null ? null : { i, x: x(i), y: pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2) }));
    return { pts, lo, hi };
  }, [values, w, height, reference, right]);

  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of pts) {
    if (p) cur.push(p);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  const line = runs.map(monotone).join(" ");
  const tint = runs.filter((r) => r.length > 1).map((r) => `${monotone(r)} L${r[r.length - 1].x},${height} L${r[0].x},${height} Z`).join(" ");
  const refY = reference ? pad + (1 - (reference.value - lo) / (hi - lo)) * (height - pad * 2) : null;
  const last = [...pts].reverse().find((p): p is Pt => p !== null) ?? null;
  const sel = pts[index] ?? null;

  const at = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || values.length < 2) return 0;
    const f = (clientX - r.left - pad) / (r.width - pad - right);
    return Math.min(values.length - 1, Math.max(0, Math.round(f * (values.length - 1))));
  };
  const [scrubbing, setScrubbing] = useState(false);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    onScrub?.(at(e.clientX));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) onScrub?.(at(e.clientX));
  };
  const up = () => {
    setScrubbing(false);
    onRelease?.();
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const lastI = values.length - 1;
    const to = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: lastI }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onScrub?.(Math.min(lastI, Math.max(0, to)));
  };

  return (
    <div className={`ui-chart${drawn ? " is-drawn" : ""}${scrubbing ? " is-scrubbing" : ""}`}>
      <div
        ref={box}
        className="ui-chart-plot"
        style={{ height }}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={values.length}
        aria-valuenow={index + 1}
        aria-valuetext={valueText(index)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
      >
        {w > 0 && (
          <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} aria-hidden="true">
            {tint && <path className="ui-chart-tint" d={tint} />}
            {refY !== null && <line className="ui-chart-ref" x1={0} x2={w - right + 4} y1={refY} y2={refY} />}
            {sel && <line className="ui-chart-hair" x1={sel.x} x2={sel.x} y1={0} y2={height} />}
            <path className="ui-chart-line" d={line} pathLength={1} />
            {last && <circle className="ui-chart-bead is-end" cx={last.x} cy={last.y} r={8} style={{ transformOrigin: `${last.x}px ${last.y}px` }} />}
            {sel && sel !== last && <circle className="ui-chart-bead" cx={sel.x} cy={sel.y} r={8} style={{ transformOrigin: `${sel.x}px ${sel.y}px` }} />}
          </svg>
        )}
        {reference && refY !== null && (
          <span className="ui-chart-pill" style={{ top: refY }} aria-hidden="true">
            {reference.label}
          </span>
        )}
      </div>
      {(start || end) && (
        <div className="ui-chart-ends" aria-hidden="true">
          <span>{start}</span>
          <span>{end}</span>
        </div>
      )}
    </div>
  );
}
