"use client";
import { useState } from "react";
import { fridayLine, TICKERS, type Ticker } from "@/lib/constants.ts";
import { fridayDateLabel, fridayRef } from "@/lib/friday.ts";
import { STOCK_NAMES } from "@/lib/replay.ts";
import { Art } from "../ui/Art.tsx";
import { Card, Carousel } from "../ui/Carousel.tsx";
import { price } from "../ui/fmt.ts";
import { Header } from "../ui/Header.tsx";
import { Screen } from "../ui/Screen.tsx";
import { Stamp } from "../ui/Stamp.tsx";

/** The stock picker as its own full screen: Back, the tickets, then one card per stock with its committed on-chain price. A new pick stamps its ticket, then returns with it. */
const DATE = fridayDateLabel();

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
        {DATE && <p className="picker-line t-small">{fridayLine(DATE)}</p>}
        <Carousel label="Stocks">
          {TICKERS.map((t) => {
            const ref = fridayRef(t);
            const value = ref.ok ? price(ref.priceUiShare) : "No price";
            return (
              <Card
                key={t}
                data-symbol={t}
                logo={t}
                symbol={t}
                value={value}
                label={`${t}, ${STOCK_NAMES[t]}, ${ref.ok ? `${value} on ${DATE}` : "no price"}`}
                current={t === (picked ?? current)}
                onClick={() => choose(t)}
              />
            );
          })}
        </Carousel>
      </main>
    </Screen>
  );
}
