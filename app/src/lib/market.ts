// US equity market state from the clock, in America/New_York. Regular session 9:30 AM to 4:00 PM ET on weekdays.
// Holidays and early closes: NYSE's published calendar for 2026 and 2027 (nyse.com/markets/hours-calendars).

/** Full-day closures, ET dates. */
const HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);

/** Early closes at 1:00 PM ET. */
const EARLY_CLOSE = new Set(["2026-11-27", "2026-12-24", "2027-11-26"]);

const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const EARLY_MIN = 13 * 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type MarketState =
  | { kind: "open"; closes: string }
  | { kind: "closed"; until: string; reason: "weekend" | "night" };

/** The ET calendar date and minute of the day for an instant. */
function etParts(ms: number): { date: string; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const nextDate = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const isTradingDay = (date: string) => weekday(date) !== 0 && weekday(date) !== 6 && !HOLIDAYS.has(date);
const closeMinute = (date: string) => (EARLY_CLOSE.has(date) ? EARLY_MIN : CLOSE_MIN);
const clock = (minute: number) => {
  const h = Math.floor(minute / 60), m = minute % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};

export function marketState(ms: number): MarketState {
  const { date, minute } = etParts(ms);
  if (isTradingDay(date)) {
    if (minute < OPEN_MIN) return { kind: "closed", until: clock(OPEN_MIN), reason: "night" };
    if (minute < closeMinute(date)) return { kind: "open", closes: clock(closeMinute(date)) };
  }
  let next = nextDate(date);
  while (!isTradingDay(next)) next = nextDate(next);
  const gap = Math.round((Date.parse(`${next}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000);
  if (gap === 1 && isTradingDay(date)) return { kind: "closed", until: clock(OPEN_MIN), reason: "night" };
  // A bare "Friday" never renders (it reads like the reference day), so a Friday open carries its date: "Friday, Nov 27".
  const day = DAYS[weekday(next)];
  return { kind: "closed", until: day === "Friday" ? `Friday, ${MONTHS[Number(next.slice(5, 7)) - 1]} ${Number(next.slice(8, 10))}` : day, reason: "weekend" };
}

/** "Wall Street is open till 4 PM.", "Wall Street is closed till 9:30 AM.", "Wall Street is closed till Monday." */
export function marketHeadline(ms: number): string {
  const s = marketState(ms);
  return s.kind === "open" ? `Wall Street is open till ${s.closes}.` : `Wall Street is closed till ${s.until}.`;
}

export type MarketArt = "open" | "closed" | "weekend";

/** Which exchange still sits by the headline: doors open, chained for the night, or shut till the next trading day. */
export function marketArt(ms: number): MarketArt {
  const s = marketState(ms);
  return s.kind === "open" ? "open" : s.reason === "night" ? "closed" : "weekend";
}
