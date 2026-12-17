import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { Transport } from "@lucida-analytics/sdk-core";
import type { AttemptInfo } from "./requests.js";

const gz = promisify(gzip);
/** Bodies under this size are not worth compressing. */
const MIN_GZIP_BYTES = 1024;

export interface NodeTransportOptions {
  fetch: typeof fetch;
  timeoutMs: number;
  headers?: Record<string, string>;
  /** Called after every try (used by `onRequest`); parses the body and response, so leave unset otherwise. */
  onAttempt?: (a: AttemptInfo) => void;
}

export const countEvents = (body: string): number => {
  try {
    const b = (JSON.parse(body) as { batch?: unknown[] }).batch;
    return Array.isArray(b) ? b.length : 0;
  } catch {
    return 0;
  }
};

/** fetch transport: JSON body, gzip above 1 KB flagged with `?compression=gzip`, per-request timeout. */
export function nodeTransport(o: NodeTransportOptions): Transport {
  return {
    async send(url, body) {
      const t0 = Date.now();
      let status = 0;
      let response: unknown;
      let sent = Buffer.byteLength(body);
      const zipped = body.length >= MIN_GZIP_BYTES;
      try {
        const z = zipped ? await gz(body) : undefined;
        if (z) sent = z.length;
        const r = await o.fetch(z ? `${url}${url.includes("?") ? "&" : "?"}compression=gzip` : url, {
          method: "POST",
          body: z ?? body,
          headers: { "Content-Type": "application/json", ...o.headers },
          signal: AbortSignal.timeout(o.timeoutMs),
        });
        status = r.status;
        if (o.onAttempt && status >= 200 && status < 300) response = await r.json().catch(() => undefined);
        const ra = Number(r.headers?.get("retry-after"));
        return { status, ...(ra > 0 ? { retryAfterMs: ra * 1000 } : {}) };
      } catch {
        return { status: 0 };
      } finally {
        const f = o.onAttempt;
        if (f) f({ status, latencyMs: Date.now() - t0, events: countEvents(body), bytes: sent, gzip: zipped, response });
      }
    },
  };
}
