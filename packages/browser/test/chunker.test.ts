import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChunker } from "../src/replay/chunker.js";
import { createRing } from "../src/replay/ring.js";
import { decode, replayFetch, until, wait } from "./replay-helpers.js";

const ids = () => ({ sessionId: "s1", windowId: "w1" });
const mk = (f: ReturnType<typeof replayFetch>, over = {}) =>
  createChunker({
    url: "https://x.test/v1/replay",
    apiKey: "k",
    fetch: f.fn,
    ids,
    chunkBytes: 20_000,
    flushMs: 30,
    backoff: { baseMs: 1, random: () => 0 },
    ...over,
  });

afterEach(() => vi.unstubAllGlobals());

// jsdom's Blob has no arrayBuffer()
const blobBytes = (b: Blob): Promise<Uint8Array> =>
  new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });

describe("chunker", () => {
  it("splits at the size cap, numbers chunks monotonically, keeps every event, stays under 10 MB", async () => {
    const f = replayFetch();
    const c = mk(f);
    const blob = "x".repeat(5000);
    for (let i = 0; i < 40; i++) c.add({ type: 3, i, blob });
    await c.flush();
    expect(f.posts.length).toBeGreaterThan(5);
    expect(f.posts.map((p) => p.chunk.seq)).toEqual(f.posts.map((_, i) => i));
    expect(f.posts.every((p) => p.raw.length < 10_000_000 && p.raw.length < 20_000 + 6000 + 300)).toBe(true);
    expect(f.posts.flatMap((p) => p.chunk.events)).toHaveLength(40);
    expect(f.posts[0]!.url).toContain("compression=gzip");
    expect(f.posts[0]!.chunk).toMatchObject({ api_key: "k", session_id: "s1", window_id: "w1" });
  });

  it("drops an event the gateway would reject (> 10 MB) instead of poisoning the stream", async () => {
    const f = replayFetch();
    const c = mk(f);
    c.add({ type: 2, big: "y".repeat(10_100_000) });
    c.add({ type: 3 });
    await c.flush();
    expect(f.posts.flatMap((p) => p.chunk.events)).toEqual([{ type: 3 }]);
  });

  it("flushes on the interval", async () => {
    const f = replayFetch();
    mk(f).add({ type: 3 });
    await until(() => f.posts.length === 1);
    expect(f.posts).toHaveLength(1);
  });

  it("retries a failing chunk with backoff, in order, without skipping seq", async () => {
    let n = 0;
    const f = replayFetch({}, () => (n++ < 2 ? 503 : 200));
    const c = mk(f);
    c.add({ type: 3, a: 1 });
    await c.flush();
    c.add({ type: 3, a: 2 });
    await c.flush();
    expect(f.posts.map((p) => p.chunk.seq)).toEqual([0, 1]);
    expect(n).toBe(4);
  });

  it("drops a chunk on a non-retryable status", async () => {
    const f = replayFetch({}, () => 400);
    const c = mk(f);
    c.add({ type: 3 });
    await c.flush();
    expect(f.posts).toHaveLength(0);
    c.add({ type: 3 });
    await c.flush(); // the next chunk still goes out, seq moved on
    expect(c.seq).toBe(2);
  });

  it("sends the rest through sendBeacon (gzipped) on pagehide", async () => {
    const f = replayFetch();
    const beacons: Array<{ url: string; blob: Blob }> = [];
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: (url: string, blob: Blob) => (beacons.push({ url, blob }), true) });
    const c = mk(f, { flushMs: 60_000 });
    c.add({ type: 3, last: true });
    c.beacon();
    expect(beacons).toHaveLength(1);
    expect(beacons[0]!.url).toContain("compression=gzip");
    const p = decode(beacons[0]!.url, await blobBytes(beacons[0]!.blob));
    expect(p.chunk.events).toEqual([{ type: 3, last: true }]);
    expect(f.posts).toHaveLength(0);
  });

  it("holds everything until released (min_duration_ms) and never beacons while held", async () => {
    const f = replayFetch();
    const beacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beacon });
    const c = mk(f, { hold: true });
    c.add({ type: 3 });
    await c.flush();
    c.beacon();
    await wait(60);
    expect(f.posts).toHaveLength(0);
    expect(beacon).not.toHaveBeenCalled();
    c.release();
    await until(() => f.posts.length === 1);
    expect(f.posts).toHaveLength(1);
  });

  it("splits an over-64KB pagehide beacon into ordered, renumbered pieces", async () => {
    const f = replayFetch();
    const beacons: Blob[] = [];
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: (_u: string, b: Blob) => (beacons.push(b), true) });
    const c = mk(f, { flushMs: 60_000, chunkBytes: 5_000_000 });
    let x = 12345; // LCG noise: gzip cannot shrink it
    const noise = (): string => Array.from({ length: 4000 }, () => ((x = (x * 1103515245 + 12345) % 2147483648), (x >> 8).toString(36))).join("");
    for (let i = 0; i < 60; i++) c.add({ type: 3, i, noise: noise() });
    c.beacon();
    const got = await Promise.all(beacons.map(async (b) => decode("x", await blobBytes(b)).chunk));
    expect(got.length).toBeGreaterThan(1);
    expect(got.every((_, i) => beacons[i]!.size <= 60_000)).toBe(true);
    expect(got.map((g) => g.seq)).toEqual(got.map((_, i) => i));
    expect(got.flatMap((g) => g.events.map((e) => (e as { i?: number }).i))).toEqual(Array.from({ length: 60 }, (_, i) => i));
  });

  it("honours Retry-After and asks for a fresh snapshot when a chunk is given up on", async () => {
    let n = 0;
    const calls: number[] = [];
    const fn = (async () => {
      calls.push(Date.now());
      return n++ === 0 ? new Response("{}", { status: 429, headers: { "Retry-After": "1" } }) : new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const c = createChunker({ url: "https://x.test/v1/replay", apiKey: "k", fetch: fn, ids, chunkBytes: 20_000, flushMs: 30, backoff: { baseMs: 1, random: () => 0 } });
    c.add({ type: 3 });
    await c.flush();
    expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(950);
    const onGap = vi.fn();
    const f = replayFetch({}, () => 413);
    const d = mk(f, { onGap });
    d.add({ type: 3 });
    await d.flush();
    expect(onGap).toHaveBeenCalledOnce();
  });

  it("restarts seq and asks for a snapshot when the session rotates", async () => {
    const f = replayFetch();
    let sid = "s1";
    const onSessionChange = vi.fn();
    const c = mk(f, { ids: () => ({ sessionId: sid, windowId: "w" }), onSessionChange });
    c.add({ type: 3 });
    await c.flush();
    sid = "s2";
    c.add({ type: 3 });
    await c.flush();
    expect(f.posts.map((p) => [p.chunk.session_id, p.chunk.seq])).toEqual([
      ["s1", 0],
      ["s2", 0],
    ]);
    expect(onSessionChange).toHaveBeenCalledOnce();
  });
});

describe("chunker upload resilience", () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => vi.stubGlobal("CompressionStream", undefined)); // the stream gzip does real I/O that fake timers cannot wait for
  const seqs = (f: ReturnType<typeof replayFetch>) => f.posts.map((p) => p.chunk.seq);
  const gaps = (f: ReturnType<typeof replayFetch>) =>
    f.posts
      .flatMap((p) => p.chunk.events)
      .filter((e) => e.type === 5 && (e.data as { tag?: string }).tag === "$replay_gap")
      .map((e) => (e.data as { payload: Record<string, number> }).payload);
  const gapOf = (f: ReturnType<typeof replayFetch>) => ({ payload: gaps(f)[0] });

  it("retries 503s with jittered backoff and then delivers, counting the errors", async () => {
    vi.useFakeTimers();
    let n = 0;
    const f = replayFetch({}, () => (n++ < 3 ? 503 : 200));
    const c = mk(f, { backoff: { random: () => 1 } });
    c.add({ type: 3 });
    const done = c.flush();
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 10);
    await done;
    expect(seqs(f)).toEqual([0]);
    expect(c.stats).toMatchObject({ droppedChunks: 0, errors: { "503": 3 } });
  });

  it("gives up 10 minutes after the first failure, counts it and marks the gap on the next chunk", async () => {
    vi.useFakeTimers();
    let down = true;
    const f = replayFetch({}, () => (down ? 503 : 200));
    const c = mk(f, { backoff: { random: () => 1 } });
    c.add({ type: 3 });
    const done = c.flush();
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    await done;
    expect(c.stats.droppedChunks).toBe(1);
    expect(c.stats.droppedBytes).toBeGreaterThan(0);
    expect(c.stats.errors["503"]).toBeGreaterThan(5);
    down = false;
    c.add({ type: 3 });
    await c.flush();
    expect(seqs(f)).toEqual([1]);
    expect(gapOf(f)?.payload).toMatchObject({ dropped_chunks: 1, from_seq: 0, to_seq: 0 });
  });

  it("honours an HTTP-date Retry-After as a floor", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    let n = 0;
    const calls: number[] = [];
    const fn = (async () => {
      calls.push(Date.now());
      return n++ === 0
        ? new Response("{}", { status: 503, headers: { "Retry-After": "Thu, 01 Jan 2026 00:00:20 GMT" } })
        : new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const c = mk(replayFetch(), { fetch: fn, backoff: { random: () => 0 } });
    c.add({ type: 3 });
    const done = c.flush();
    await vi.advanceTimersByTimeAsync(21_000);
    await done;
    expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(19_000);
  });

  it("caps unsent data by dropping the oldest queued chunks (never the one in flight) and marks the gap", async () => {
    vi.useFakeTimers();
    let down = true;
    const f = replayFetch({}, () => (down ? 503 : 200));
    const onGap = vi.fn();
    const c = mk(f, { chunkBytes: 5000, maxBufferBytes: 20_000, onGap, backoff: { random: () => 1 } });
    const blob = "x".repeat(4000);
    for (let i = 0; i < 30; i++) c.add({ type: 3, i, blob });
    await vi.advanceTimersByTimeAsync(10);
    expect(c.unsent).toBeLessThanOrEqual(20_000);
    expect(c.stats.droppedChunks).toBeGreaterThan(10);
    expect(onGap).toHaveBeenCalled();
    down = false;
    await vi.advanceTimersByTimeAsync(5000);
    await c.flush();
    expect(seqs(f)[0]).toBe(0); // the chunk in flight when the cap hit survived
    expect(f.posts.length).toBeLessThan(30);
    expect(gaps(f).reduce((n, g) => n + (g.dropped_chunks ?? 0), 0)).toBeGreaterThan(0); // losses after the last sealed chunk ride on the next one
    expect(gaps(f)[0]?.from_seq).toBeGreaterThan(0);
  });

  it("drops a non-retryable 4xx at once and counts it", async () => {
    const f = replayFetch({}, () => 400);
    const c = mk(f);
    c.add({ type: 3 });
    await c.flush();
    expect(c.stats).toMatchObject({ droppedChunks: 1, errors: { "400": 1 } });
  });
});

describe("ring buffer", () => {
  it("keeps the previous and the current snapshot segment, nothing older", () => {
    const r = createRing<string>();
    r.push("m1", false);
    r.push("f1", false);
    r.push("m2", true);
    r.push("f2", false);
    r.push("m3", true);
    r.push("i3", false);
    expect(r.drain()).toEqual(["m2", "f2", "m3", "i3"]);
    expect(r.size).toBe(0);
  });
});
