import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../src/client.js";
import { replay } from "../src/replay/index.js";
import type { Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";
import { decode, type Posted, until } from "./replay-helpers.js";

type Opts = Record<string, unknown> & { emit: (e: unknown, c?: boolean) => void };
const calls: Opts[] = [];
const stopped: Opts[] = [];
vi.mock("@rrweb/record", () => {
  const record = Object.assign(
    (o: Opts) => {
      calls.push(o);
      // each rrweb start opens with a full snapshot; the prelude's is tagged so the test can find it
      o.emit({ type: 2, timestamp: Date.now(), data: { prelude: o.checkoutEveryNms === undefined } }, true);
      return () => void stopped.push(o);
    },
    { addCustomEvent: () => undefined, takeFullSnapshot: () => undefined },
  );
  return { record };
});

let live: Client | undefined;
afterEach(async () => {
  calls.length = 0;
  stopped.length = 0;
  await live?.shutdown();
  live = undefined;
});

/** The config request hangs until the test calls `answer()`: the page is loaded, the config is not. */
function heldConfig(config: unknown) {
  const posts: Posted[] = [];
  let answer!: () => void;
  const gate = new Promise<void>((r) => (answer = r));
  const fn = (async (url: string, init?: RequestInit) => {
    if (url.includes("/v1/config")) {
      await gate;
      return new Response(JSON.stringify(config), { status: 200 });
    }
    if (url.includes("/v1/replay")) posts.push(decode(url, init?.body as Uint8Array));
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  return { fn, posts, answer };
}

const boot = (fn: typeof fetch): void => {
  live = createClient(
    "lc_pk_test",
    { persistence: "memory", apiHost: "https://ingest.test", transport: fakeTransport(), fetch: fn, capturePageview: false, replay: { flush_interval_ms: 50 } },
    [replay],
  );
};
const preludeCall = (): Opts | undefined => calls.find((c) => c.checkoutEveryNms === undefined);
const realCall = (): Opts | undefined => calls.find((c) => c.checkoutEveryNms !== undefined);

describe("first pageview buffered while the replay config loads", () => {
  it("records everything masked, then sends it ahead of the real recording", async () => {
    const f = heldConfig({});
    boot(f.fn);
    await until(() => !!preludeCall());
    const pre = preludeCall();
    expect(pre?.maskTextSelector).toBe("*");
    expect(pre?.maskAllInputs).toBe(true);
    expect(String(pre?.blockSelector)).toContain("img");
    expect(realCall(), "nothing real before the config").toBeUndefined();
    f.answer();
    await until(() => f.posts.length > 0);
    const snaps = f.posts.flatMap((p) => p.chunk.events).filter((e) => e.type === 2);
    expect(snaps.map((e) => (e.data as { prelude: boolean }).prelude)).toEqual([true, false]);
  });

  it("drops it when the config turns replay off", async () => {
    const f = heldConfig({ session_recording: false });
    boot(f.fn);
    await until(() => !!preludeCall());
    f.answer();
    await until(() => stopped.includes(preludeCall() as Opts)); // the config answered and the prelude was taken
    await live?.flush();
    expect(realCall()).toBeUndefined();
    expect(f.posts).toHaveLength(0);
  });
});
