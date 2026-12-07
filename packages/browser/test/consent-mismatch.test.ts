import { afterEach, describe, expect, it, vi } from "vitest";
import { cookieMunchConsent } from "../src/consent/index.js";
import { cmpGranted, init, MISMATCH_EVENT, type Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";

let live: Client | undefined;
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  delete (window as unknown as Record<string, unknown>).CookieMunch;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const boot = (extra: Parameters<typeof init>[2] = []) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  live = init("lc_pk_test", { persistence: "memory", transport: fakeTransport(), offlineQueue: false, apiHost: "https://ingest.test", consent: { mode: "opt_in" } }, extra);
  const mismatch = () => fetch.mock.calls.filter((c) => String(c[1]?.body ?? "").includes(MISMATCH_EVENT));
  return { mismatch };
};

describe("consent mismatch alarm", () => {
  it("reads each CMP's yes", () => {
    expect(cmpGranted({ CookieMunch: { hasResponse: true, consent: { statistics: true } } })).toBe("cookiemunch");
    expect(cmpGranted({ CookieMunch: { hasResponse: false, consent: { statistics: true } } })).toBeUndefined();
    expect(cmpGranted({ Cookiebot: { hasResponse: true, consent: { statistics: true } } })).toBe("cookiebot");
    expect(cmpGranted({ OnetrustActiveGroups: ",C0001,C0002," })).toBe("onetrust");
    expect(cmpGranted({ Osano: { cm: { getConsent: () => ({ ANALYTICS: "ACCEPT" }) } } })).toBe("osano");
    expect(cmpGranted({ OnetrustActiveGroups: ",C0001," })).toBeUndefined();
  });

  it("sends one anonymous $consent_mismatch when the CMP says yes and no bridge applied it", async () => {
    vi.useFakeTimers();
    (window as unknown as Record<string, unknown>).CookieMunch = { hasResponse: true, consent: { statistics: true } };
    const { mismatch } = boot();
    await vi.advanceTimersByTimeAsync(6000);
    expect(mismatch()).toHaveLength(1);
    const body = JSON.parse(String(mismatch()[0]![1]!.body)) as { batch: Array<Record<string, unknown>> };
    expect(body.batch[0]).not.toHaveProperty("distinct_id");
    expect(body.batch[0]!.properties).toMatchObject({ cmp: "cookiemunch", consent_status: "pending" });
  });

  it("stays silent when the bridge applied the consent", async () => {
    vi.useFakeTimers();
    (window as unknown as Record<string, unknown>).CookieMunch = { hasResponse: true, consent: { statistics: true } };
    const { mismatch } = boot([cookieMunchConsent]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(mismatch()).toHaveLength(0);
  });

  it("stays silent without a CMP yes", async () => {
    vi.useFakeTimers();
    const { mismatch } = boot();
    await vi.advanceTimersByTimeAsync(6000);
    expect(mismatch()).toHaveLength(0);
  });
});
