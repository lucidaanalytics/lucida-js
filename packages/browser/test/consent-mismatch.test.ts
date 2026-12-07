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

  it("reports a /v1/config timeout once and tags later events", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetch);
    const t = fakeTransport();
    live = init("lc_pk_test", { persistence: "memory", transport: t, offlineQueue: false, apiHost: "https://ingest.test", capturePageview: false, autocapture: false, consent: { mode: "opt_out", geo: true } } as never);
    await vi.advanceTimersByTimeAsync(3100);
    const sent = fetch.mock.calls.filter((c) => String(c[1]?.body ?? "").includes("$consent_config_timeout"));
    expect(sent).toHaveLength(1);
    expect(live.consentStatus()).toBe("pending");
    live.setConsent({ analytics: true });
    live.capture("after");
    await live.flush();
    expect(t.events().find((e) => e.event === "after")!.properties).toMatchObject({ $consent_fallback: "config_timeout" });
  });
});
