import { MAX_CHUNK_BYTES } from "./config.js";
import { gzipAsync, gzipBytes } from "./gzip.js";
import { isRetryable, jitterDelay, retryAfterMs } from "./retry.js";
import type { JitterOptions } from "./retry.js";

export interface ChunkerOptions {
  /** POST /v1/replay URL (without query). */
  url: string;
  apiKey: string;
  fetch: typeof fetch;
  ids: () => { sessionId: string; windowId: string };
  chunkBytes: number;
  flushMs: number;
  /** Hold everything back (min_duration_ms) until release(). */
  hold?: boolean;
  /** Called after the gateway accepted a chunk (session id, uncompressed bytes). */
  onSent?: (sessionId: string, bytes: number) => void;
  /** Called when the session id changed since the last chunk (caller takes a fresh full snapshot). */
  onSessionChange?: () => void;
  /** Called when a chunk was given up on (rejected or retries spent): the stream has a hole, so the caller takes a fresh full snapshot. */
  onGap?: () => void;
  /** Give up on a chunk this long (ms, default 10 min) after its first failed attempt. */
  giveUpMs?: number;
  /** Cap on unsent bytes (open chunk plus queued chunks, default 10 MB); the oldest queued chunks are dropped beyond it. */
  maxBufferBytes?: number;
  backoff?: JitterOptions;
  log?: (...a: unknown[]) => void;
}

interface Chunk {
  json: string;
  /** The serialized events, kept so an oversized pagehide beacon can be split. */
  parts: string[];
  window: string;
  session: string;
  seq: number;
  tries: number;
  firstFailAt?: number;
}

const MAX_PENDING_BYTES = 8_000_000;
const MAX_BUFFER_BYTES = 10_000_000;
const GIVE_UP_MS = 600_000;
const BEACON_LIMIT = 60_000;

/**
 * Collects serialized rrweb events into chunks (flush at chunkBytes or every flushMs), numbers
 * them (`seq` monotonic per window, reset when the session rotates), gzips and POSTs them in
 * order with retry/backoff, and beacons what is left on pagehide.
 */
export function createChunker(o: ChunkerOptions) {
  let parts: string[] = [];
  let bytes = 0;
  let seq = 0;
  let lastSession: string | undefined;
  let held = !!o.hold;
  let dead = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pumping: Promise<void> | undefined;
  const pending: Chunk[] = [];
  let inflight: Chunk | undefined;
  let gap: { chunks: number; bytes: number; from: number; to: number } | undefined; // lost since the last marker
  let enforcing = false;
  const stats = { droppedChunks: 0, droppedBytes: 0, errors: {} as Record<string, number> };

  const pendingBytes = (): number => pending.reduce((n, c) => n + c.json.length, 0);

  /** Record a lost chunk; a `$replay_gap` marker rides on the next chunk so the player shows the hole. */
  const lose = (c: Chunk): void => {
    stats.droppedChunks++;
    stats.droppedBytes += c.json.length;
    gap = gap
      ? { chunks: gap.chunks + 1, bytes: gap.bytes + c.json.length, from: Math.min(gap.from, c.seq), to: Math.max(gap.to, c.seq) }
      : { chunks: 1, bytes: c.json.length, from: c.seq, to: c.seq };
  };

  const marker = (): string => {
    const g = gap as NonNullable<typeof gap>;
    gap = undefined;
    const payload = { dropped_chunks: g.chunks, dropped_bytes: g.bytes, from_seq: g.from, to_seq: g.to };
    return JSON.stringify({ type: 5, timestamp: Date.now(), data: { tag: "$replay_gap", payload } });
  };

  const seal = (): void => {
    if (!parts.length) return;
    if (gap) parts.unshift(marker());
    const { sessionId, windowId } = o.ids();
    if (lastSession && lastSession !== sessionId) {
      seq = 0;
      o.onSessionChange?.();
    }
    lastSession = sessionId;
    pending.push({ json: render(sessionId, windowId, seq, parts), parts, window: windowId, session: sessionId, seq: seq++, tries: 0 });
    parts = [];
    bytes = 0;
    enforce();
  };

  const render = (sessionId: string, windowId: string, n: number, events: string[]): string =>
    `{"api_key":${JSON.stringify(o.apiKey)},"session_id":${JSON.stringify(sessionId)},` +
    `"window_id":${JSON.stringify(windowId)},"seq":${n},"events":[${events.join(",")}]}`;

  // Retry-After (seconds or HTTP-date, capped at 5 min) is a floor under the backoff delay.
  let serverWaitMs = 0;
  const post = async (c: Chunk): Promise<number> => {
    try {
      const z = await gzipAsync(c.json);
      const r = await o.fetch(`${o.url}?compression=gzip`, {
        method: "POST",
        body: z,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        credentials: "omit",
        keepalive: z.length < BEACON_LIMIT,
      });
      serverWaitMs = retryAfterMs(r.headers?.get?.("Retry-After"));
      return r.status;
    } catch {
      return 0;
    }
  };

  const pump = (): Promise<void> => {
    if (held || dead) return Promise.resolve();
    pumping ??= (async () => {
      while (pending.length && !held && !dead) {
        const c = pending[0] as Chunk;
        inflight = c;
        const status = await post(c);
        inflight = undefined;
        if (dead) return;
        if (status >= 200 && status < 300) {
          pending.splice(pending.indexOf(c), 1);
          o.onSent?.(c.session, c.json.length);
          continue;
        }
        stats.errors[status] = (stats.errors[status] ?? 0) + 1;
        const now = Date.now();
        c.firstFailAt ??= now;
        if (!isRetryable(status) || now - c.firstFailAt > (o.giveUpMs ?? GIVE_UP_MS)) {
          o.log?.("replay chunk dropped", c.seq, status);
          pending.splice(pending.indexOf(c), 1);
          lose(c);
          o.onGap?.();
        } else await new Promise((r) => setTimeout(r, Math.max(serverWaitMs, jitterDelay(c.tries++, o.backoff))));
      }
    })().finally(() => {
      pumping = undefined;
    });
    return pumping;
  };

  /** Keep unsent data under the cap: drop the oldest queued chunks (never the one in flight). */
  const enforce = (): void => {
    if (enforcing) return;
    const cap = o.maxBufferBytes ?? MAX_BUFFER_BYTES;
    let dropped = false;
    while (bytes + pendingBytes() > cap) {
      const i = pending.findIndex((c) => c !== inflight);
      if (i < 0) break;
      lose(pending.splice(i, 1)[0] as Chunk);
      dropped = true;
    }
    if (!dropped) return;
    enforcing = true; // the fresh snapshot is itself added through here
    try {
      o.onGap?.();
    } finally {
      enforcing = false;
    }
  };

  const arm = (): void => {
    timer ??= setTimeout(() => {
      timer = undefined;
      void flush();
    }, o.flushMs);
  };

  const flush = (): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    seal();
    if (held && pendingBytes() > MAX_PENDING_BYTES) held = false; // never grow unbounded
    return pump();
  };

  return {
    /** Add one rrweb event. Events too large for the gateway are dropped. */
    add(event: unknown): void {
      if (dead) return;
      const s = JSON.stringify(event);
      if (s.length > MAX_CHUNK_BYTES - 4096) return o.log?.("replay event too large", s.length);
      if (bytes && bytes + s.length > o.chunkBytes) void flush();
      parts.push(s);
      bytes += s.length + 1;
      enforce();
      if (bytes >= o.chunkBytes) void flush();
      else arm();
    },
    flush,
    /** Pagehide: send everything unsent through sendBeacon. No-op while held (session too short). */
    beacon(): void {
      if (held || dead) return;
      seal();
      let n = pending[0]?.seq ?? 0;
      let sess = pending[0]?.session;
      for (const c of pending.splice(0)) {
        if (c.session !== sess) [sess, n] = [c.session, c.seq];
        // sendBeacon refuses bodies over ~64 KB: split a chunk (pieces renumbered, still in order) until each fits.
        const send = (events: string[]): void => {
          const z = gzipBytes(render(c.session, c.window, n, events));
          if (z.length > BEACON_LIMIT && events.length > 1) {
            send(events.slice(0, events.length >> 1));
            send(events.slice(events.length >> 1));
            return;
          }
          n++;
          navigator.sendBeacon?.(`${o.url}?compression=gzip`, new Blob([z], { type: "text/plain" }));
        };
        send(c.parts);
      }
      seq = Math.max(seq, n);
    },
    /** min_duration_ms reached: start sending. */
    release(): void {
      held = false;
      void flush();
    },
    /** Drop everything (consent revoked, session too short). */
    discard(): void {
      dead = true;
      parts = [];
      pending.length = 0;
      if (timer !== undefined) clearTimeout(timer);
    },
    /** Uncompressed bytes not yet accepted by the gateway (open chunk plus queued chunks). */
    get unsent(): number {
      return bytes + pendingBytes();
    },
    /** Upload health for the page: chunks and bytes lost, and failed attempts per status (0 = network error). */
    get stats(): { droppedChunks: number; droppedBytes: number; errors: Record<string, number> } {
      return stats;
    },
    get seq(): number {
      return seq;
    },
    get held(): boolean {
      return held;
    },
  };
}

export type Chunker = ReturnType<typeof createChunker>;
