"use client";
import { useState } from "react";
import { Chart } from "../../ui/Chart.tsx";

type Point = { name: string; kept: number | null; line: string };

/** One stock's weekends as the shared chart: $1,000 kept from Sunday to Monday, each weekend. Scrubbing names the weekend. */
export function RecordChart({ ticker, points }: { ticker: string; points: Point[] }) {
  const now = Math.max(0, points.map((p) => p.kept !== null).lastIndexOf(true));
  const [at, setAt] = useState<number | null>(null);
  const i = at ?? now;
  return (
    <div className="rec-chart">
      <p className="rec-chart-line" aria-live="polite">{points[i]?.line}</p>
      <Chart
        values={points.map((p) => p.kept)}
        index={i}
        onScrub={setAt}
        onRelease={() => setAt(null)}
        reference={{ value: 0, label: "Even" }}
        label={`${ticker}, $1,000 kept from Sunday to Monday, each weekend`}
        valueText={(k) => points[k]?.line ?? ""}
        start={points[0]?.name.split(" ")[0]}
        end={points[points.length - 1]?.name.split(" ")[0]}
        height={140}
      />
    </div>
  );
}
