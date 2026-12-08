import "server-only";
import { HttpError } from "./http";

// Fixed-window counters in memory. Fine for one process on one VM; they reset
// on restart, which is acceptable for keeping out spam and password guessing.
type Window = { count: number; resetAt: number };
const store = ((globalThis as unknown as { __rateLimits?: Map<string, Window> }).__rateLimits ??= new Map());

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (store.size > 10_000) {
    for (const [k, w] of store) if (w.resetAt <= now) store.delete(k);
  }
  let w = store.get(key);
  if (!w || w.resetAt <= now) {
    w = { count: 0, resetAt: now + windowMs };
    store.set(key, w);
  }
  w.count += 1;
  if (w.count > limit) throw new HttpError(429, "too many tries, wait a bit");
}

export function resetRateLimit(key: string) {
  store.delete(key);
}
