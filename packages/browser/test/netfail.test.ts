import { afterEach, describe, expect, it, vi } from "vitest";
import { matchFailure, observeFailures } from "../src/netfail.js";
import { correlate } from "../src/watchtower/correlate.js";
import type { Client, WatchtowerLike } from "../src/index.js";
import { startWith, tick } from "./helpers.js";

const realFetch = window.fetch;
afterEach(() => {
  window.fetch = realFetch;
  vi.useRealTimers();
});

describe("observeFailures", () => {
  it("records status >= 400 and network errors, never 2xx, bodies, queries or the api host", async () => {
    window.fetch = vi.fn(async (u: RequestInfo | URL) => {
      if (String(u).includes("down")) throw new TypeError("Failed to fetch");
      return { status: String(u).includes("ok") ? 200 : 403 } as Response;
    }) as typeof fetch;
    const stub = window.fetch;
    const obs = observeFailures("https://api.lucida.test");
    await fetch("/ok");
    await fetch("/forbidden?key=secret#frag", { method: "post", body: "secret" });
    await fetch("https://api.lucida.test/e/");
    await fetch("https://other.test/down").catch(() => {});
    await tick(5);
    const r = obs.recent();
    expect(r.map((x) => [x.request_url, x.request_method, x.response_status])).toEqual([
      [`${location.origin}/forbidden`, "POST", 403],
      ["https://other.test/down", "GET", 0],
    ]);
    expect(JSON.stringify(r)).not.toContain("secret");
    obs.stop();
    expect(window.fetch).toBe(stub);
  });

  it("keeps 20 entries and drops those older than 10 s", async () => {
    vi.useFakeTimers();
    window.fetch = vi.fn(async () => ({ status: 500 }) as Response) as typeof fetch;
    const obs = observeFailures("");
    for (let i = 0; i < 25; i++) await fetch(`/r${i}`);
    expect(obs.recent()).toHaveLength(20);
    vi.advanceTimersByTime(10_001);
    expect(obs.recent()).toHaveLength(0);
    obs.stop();
  });
});

describe("matchFailure", () => {
  const f = (s: number, at: number, p = "/a") => ({ at, request_url: `https://x.test${p}`, request_method: "GET", response_status: s });
  it("takes the latest within 3 s, preferring the status named in the message", () => {
    const list = [f(403, 6000, "/old"), f(500, 9000, "/mid"), f(404, 9500, "/new")];
    expect(matchFailure(list, "boom", 10_000)?.request_url).toBe("https://x.test/new");
    expect(matchFailure(list, "Request failed with status 500", 10_000)?.request_url).toBe("https://x.test/mid");
    expect(matchFailure(list, "got 403", 10_000)).toMatchObject({ response_status: 404 }); // 403 is older than 3 s: falls back
    expect(matchFailure(list, "boom", 20_000)).toBeUndefined();
  });
});

describe("$exception_seen request context", () => {
  it("carries request_url, request_method, response_status and no query string", async () => {
    window.fetch = vi.fn(async () => ({ status: 403 }) as Response) as typeof fetch;
    let cb: (p: unknown) => void = () => {};
    const wt = { setAttribute: () => {}, on: (ev: string, f: typeof cb) => (ev === "error" && (cb = f), () => {}) } as unknown as WatchtowerLike;
    const { client, t } = startWith([correlate], { watchtower: { client: wt } });
    await tick(20);
    await fetch("https://api2.test/items?id=7", { method: "DELETE" });
    cb({ event_id: "e1", message: "Request failed: 403", handled: false });
    await client.flush();
    const ev = t.events().find((e) => e.event === "$exception_seen")!;
    expect(ev.properties).toMatchObject({ request_url: "https://api2.test/items", request_method: "DELETE", response_status: 403 });
    await (client as Client).shutdown();
  });
});
