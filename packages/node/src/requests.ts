import { isRetryable, type Transport } from "@lucida-analytics/sdk-core";
import { countEvents } from "./transport.js";

/** One finished /v1/batch send as `onRequest` sees it. Never carries the body or the key. */
export interface RequestInfo {
  /** Final HTTP status; 0 = network failure or timeout. */
  status: number;
  /** Time spent on the wire across all attempts (backoff waits excluded). */
  latencyMs: number;
  /** Tries made, including the first. */
  attempts: number;
  /** Events in the final try. */
  events: number;
  /** Bytes sent in the final try (after gzip). */
  bytes: number;
  gzip: boolean;
  /** From the gateway's response; null when absent (non-2xx, or a custom `transport` that returns no `json`). */
  accepted: number | null;
  rejected: { index: number; reason: string }[] | null;
  warnings: { index: number; kind: string; detail?: string }[] | null;
}

/** One transport try, reported by `nodeTransport`'s `onAttempt`. */
export interface AttemptInfo {
  status: number;
  latencyMs: number;
  events: number;
  bytes: number;
  gzip: boolean;
  response?: unknown;
}

/** Folds retried attempts into one `RequestInfo` per final outcome; hook errors are swallowed. */
export function requestReporter(hook: (info: RequestInfo) => unknown, maxRetries: number): (a: AttemptInfo) => void {
  let attempts = 0;
  let latencyMs = 0;
  return (a) => {
    attempts++;
    latencyMs += a.latencyMs;
    const ok = a.status >= 200 && a.status < 300;
    if (!ok && isRetryable(a.status) && attempts <= maxRetries) return;
    const r = (ok && a.response && typeof a.response === "object" ? a.response : {}) as Record<string, unknown>;
    const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : null);
    const info: RequestInfo = {
      status: a.status,
      latencyMs,
      attempts,
      events: a.events,
      bytes: a.bytes,
      gzip: a.gzip,
      accepted: typeof r.accepted === "number" ? r.accepted : null,
      rejected: arr(r.rejected),
      warnings: arr(r.warnings),
    };
    attempts = 0;
    latencyMs = 0;
    try {
      void Promise.resolve(hook(info)).catch(() => undefined);
    } catch {
      /* a throwing hook never affects delivery */
    }
  };
}

/**
 * Reports every try of a custom `transport` to `onRequest`. The transport may return `json` (the gateway's parsed
 * answer) next to `status` to fill `accepted`, `rejected` and `warnings`; `bytes` is the body before any gzip the
 * transport does, and `gzip` is false.
 */
export function reportingTransport(inner: Transport, onAttempt: (a: AttemptInfo) => void): Transport {
  return {
    async send(url, body, opts) {
      const t0 = Date.now();
      let r: Awaited<ReturnType<Transport["send"]>> & { json?: unknown };
      try {
        r = await inner.send(url, body, opts);
      } catch (e) {
        onAttempt({ status: 0, latencyMs: Date.now() - t0, events: countEvents(body), bytes: Buffer.byteLength(body), gzip: false });
        throw e;
      }
      onAttempt({ status: r.status, latencyMs: Date.now() - t0, events: countEvents(body), bytes: Buffer.byteLength(body), gzip: false, response: r.json });
      return r;
    },
  };
}
