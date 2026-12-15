"use client";
import { useState } from "react";
import { TICKERS, type Ticker } from "@/lib/constants.ts";
import { STOCK_NAMES } from "@/lib/replay.ts";
import { Art } from "../ui/Art.tsx";
import { Header } from "../ui/Header.tsx";
import { Row } from "../ui/Row.tsx";
import { Screen } from "../ui/Screen.tsx";
import { Stamp } from "../ui/Stamp.tsx";

/** The stock picker as its own full screen: Back, the tickets, then one row per stock. A new pick stamps its ticket, then returns with it. */
export function PickerScreen({ current, onPick, onBack }: { current: Ticker; onPick: (t: Ticker) => void; onBack: () => void }) {
  const [picked, setPicked] = useState<Ticker | null>(null);
  const choose = (t: Ticker) => {
    if (picked) return;
    if (t === current) onPick(t);
    else setPicked(t);
  };
  return (
    <Screen pushed name="picker">
      <Header title="Pick a stock" onBack={onBack} heading />
      <main className="picker-main">
        <div className="picker-art" aria-live="polite">
          {picked ? <Stamp onDone={() => onPick(picked)} /> : <Art name="picker-tickets" slot="picker" alt="A hand of paper tickets, one per stock" />}
        </div>
        <div className="ui-list">
          {TICKERS.map((t) => (
            <Row
              key={t}
              data-symbol={t}
              current={t === (picked ?? current)}
              icon={<span className="ui-ticker-mark">{t.slice(0, 1)}</span>}
              title={t}
              sub={STOCK_NAMES[t]}
              detail={t === (picked ?? current) ? <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="Picked"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : null}
              onClick={() => choose(t)}
            />
          ))}
        </div>
      </main>
    </Screen>
  );
}
