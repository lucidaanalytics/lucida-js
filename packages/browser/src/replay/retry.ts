import { isRetryable } from "@lucida-analytics/sdk-core";

export { isRetryable };

export interface JitterOptions {
  baseMs?: number;
  maxMs?: number;
  /** Returns [0,1); injectable for tests. */
  random?: () => number;
}

/** Full-jitter exponential backoff: uniform in [0, min(maxMs, baseMs * 2^attempt)], 1 s -> 60 s by default. */
export function jitterDelay(attempt: number, o: JitterOptions = {}): number {
  return Math.round((o.random ?? Math.random)() * Math.min(o.maxMs ?? 60_000, (o.baseMs ?? 1000) * 2 ** attempt));
}

const MAX_RETRY_AFTER_MS = 300_000;

/** `Retry-After` (whole seconds or an HTTP-date) in ms, capped at 5 min; 0 when absent or unparseable. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number {
  const v = header?.trim() ?? "";
  if (!v) return 0;
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : Date.parse(v) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS) : 0;
}
