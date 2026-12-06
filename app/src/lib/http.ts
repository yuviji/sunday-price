import { CACHE_TTL_MS, FETCH_TIMEOUT_MS } from "./constants.ts";

export type HttpResult = {
  status: number | null;
  json: unknown;
  text: string;
  /** Network error or timeout, when there was no HTTP status at all. */
  error: string | null;
  at: string;
};

export async function getJson(url: string, headers: Record<string, string> = {}, init: RequestInit = {}): Promise<HttpResult> {
  const at = new Date().toISOString();
  try {
    const res = await fetch(url, {
      ...init,
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text: text.slice(0, 2000), error: null, at: new Date().toISOString() };
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    const error = name === "TimeoutError" || name === "AbortError" ? `timed out after ${FETCH_TIMEOUT_MS / 1000}s` : String(err);
    return { status: null, json: null, text: "", error, at };
  }
}

type Entry<T> = { at: number; value: Promise<T> };
const store = new Map<string, Entry<unknown>>();

/**
 * Small in-memory cache so a burst of visitors makes one upstream call per key per TTL. In-flight
 * calls are shared. A result the caller marks as not cacheable (an outage) is dropped once it settles.
 */
export function cached<T>(key: string, load: () => Promise<T>, keep: (value: T) => boolean = () => true, ttlMs = CACHE_TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && now - hit.at < ttlMs) return hit.value;
  const value = load();
  store.set(key, { at: now, value });
  value.then(
    (v) => {
      if (!keep(v) && store.get(key)?.value === value) store.delete(key);
    },
    () => {
      if (store.get(key)?.value === value) store.delete(key);
    },
  );
  if (store.size > 500) {
    for (const [k, e] of store) if (now - e.at >= ttlMs) store.delete(k);
  }
  return value;
}

export function dig(obj: unknown, ...path: (string | number)[]): unknown {
  let cur: unknown = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}

export function num(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}
