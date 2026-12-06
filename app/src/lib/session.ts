// Are US regular hours open? Pyth's US-equity session clock first (hours only, no price), as
// capture.py capture_session_clock. If Pyth is unreachable, the NYSE calendar below decides, and the
// server logs that it did.
import { PYTH_HERMES, PYTH_SESSION_FEED } from "./constants.ts";
import { cached, dig, getJson } from "./http.ts";

export type SessionClock = { regularHoursOpen: boolean; source: "pyth" | "calendar"; note: string | null };

/**
 * NYSE regular hours in Pyth's schedule format, copied from Hermes' Equity.US.NVDA/USD `schedule` on
 * Sat Dec 5 2026: weekdays 09:30–16:00 ET, full holidays (C) and 13:00 early closes, by MMDD. It lists
 * Dec 2026 through Jul 2027. Refresh it from Hermes before then.
 */
export const NYSE_SCHEDULE =
  "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;0907/C,1126/C,1127/0930-1300,1224/0930-1300,1225/C,0101/C,0118/C,0215/C,0326/C,0531/C,0618/C,0705/C";

type Hours = { open: number; close: number } | null;

function parseHours(text: string): Hours {
  if (text === "C") return null;
  const m = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(text);
  if (!m) throw new Error(`bad hours ${text}`);
  return { open: Number(m[1]) * 60 + Number(m[2]), close: Number(m[3]) * 60 + Number(m[4]) };
}

export function calendarRegularHoursOpen(at: Date, schedule = NYSE_SCHEDULE): boolean {
  const [tz, week, exceptions] = schedule.split(";");
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const mmdd = `${parts.month}${parts.day}`;
  const special = (exceptions ?? "").split(",").find((e) => e.startsWith(`${mmdd}/`));
  const dayIndex = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  const hours = parseHours(special ? special.slice(5) : week.split(",")[dayIndex]);
  if (!hours) return false;
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return minute >= hours.open && minute < hours.close;
}

export async function sessionClock(now = new Date()): Promise<SessionClock> {
  const reply = await cached("pyth-session", () => getJson(`${PYTH_HERMES}/${PYTH_SESSION_FEED}`), (r) => r.status === 200, 60_000);
  const isOpen = reply.status === 200 ? dig(reply.json, "market_hours", "is_open") : undefined;
  if (typeof isOpen === "boolean") return { regularHoursOpen: isOpen, source: "pyth", note: null };
  const why = reply.error ?? `HTTP ${reply.status}`;
  console.warn(`[session] Pyth session clock unavailable (${why}); regular hours from the stored NYSE calendar`);
  return { regularHoursOpen: calendarRegularHoursOpen(now), source: "calendar", note: `Pyth session clock unavailable (${why})` };
}
