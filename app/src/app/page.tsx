import { redirect } from "next/navigation";
import { TICKERS, isTicker } from "@/lib/constants.ts";
import { FRIDAY_FILE, fridayRef } from "@/lib/friday.ts";

/** "/" opens the file's deep pick when its Friday reference passes, else the first name that passes. */
export default function Home() {
  const deep = FRIDAY_FILE.deep_pick;
  const first = deep && isTicker(deep) && fridayRef(deep).ok ? deep : (TICKERS.find((t) => fridayRef(t).ok) ?? TICKERS[0]);
  redirect(`/${first}`);
}
