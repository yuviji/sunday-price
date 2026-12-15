"use client";
import { TICKERS, type Ticker } from "@/lib/constants.ts";
import { STOCK_NAMES } from "@/lib/replay.ts";
import { Header } from "../ui/Header.tsx";
import { Row } from "../ui/Row.tsx";
import { Screen } from "../ui/Screen.tsx";

/** The stock picker as its own full screen: Back, then one row per stock. Tapping one returns with it. */
export function PickerScreen({ current, onPick, onBack }: { current: Ticker; onPick: (t: Ticker) => void; onBack: () => void }) {
  return (
    <Screen pushed name="picker">
      <Header title="Pick a stock" onBack={onBack} heading />
      <main className="ui-list">
        {TICKERS.map((t) => (
          <Row
            key={t}
            data-symbol={t}
            current={t === current}
            icon={<span className="ui-ticker-mark">{t.slice(0, 1)}</span>}
            title={t}
            sub={STOCK_NAMES[t]}
            detail={t === current ? <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="Picked"><path d="M5 12.5l4.5 4.5L19 7" /></svg> : null}
            onClick={() => onPick(t)}
          />
        ))}
      </main>
    </Screen>
  );
}
