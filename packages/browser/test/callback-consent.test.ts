import { afterEach, expect, it, vi } from "vitest";
import { callbackConsent, type ConsentUpdate } from "../src/consent/index.js";
import { init, type Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";

let live: Client | undefined;
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  vi.unstubAllGlobals();
});

it("follows any consent tool through a callback, and stops on shutdown", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  let apply: ((u: ConsentUpdate) => void) | undefined;
  const off = vi.fn();
  live = init("lc_pk_test", { persistence: "memory", transport: fakeTransport(), offlineQueue: false, apiHost: "https://ingest.test", consent: { mode: "opt_in" } } as never, [
    callbackConsent((a) => {
      apply = a;
      return off;
    }),
  ]);
  expect(live.consentStatus()).toBe("pending");
  apply?.({ analytics: true, replay: true });
  expect(live.consentStatus()).toBe("granted");
  apply?.({ analytics: false, replay: false });
  expect(live.getConsent().analytics).toBe(false);
  await live.shutdown();
  expect(off).toHaveBeenCalled();
  live = undefined;
});

it("a throwing subscribe does not break init", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  live = init("lc_pk_test", { persistence: "memory", transport: fakeTransport(), offlineQueue: false } as never, [
    callbackConsent(() => {
      throw new Error("cmp missing");
    }),
  ]);
  expect(live).toBeDefined();
});
