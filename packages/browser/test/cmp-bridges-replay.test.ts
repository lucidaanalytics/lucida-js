import { afterEach, describe, expect, it, vi } from "vitest";
import { cookieMunchConsent, cookiebotConsent, gcmConsent, oneTrustConsent, osanoConsent, tcfConsent, usercentricsConsent } from "../src/consent/index.js";
import { init, type Client, type Module } from "../src/index.js";
import { replay } from "../src/replay/index.js";
import { fakeTransport } from "./helpers.js";

// LC-11 regression: a bridge passed to init() alongside replay with crossOriginIframes must apply consent already given.
let live: Client | undefined;
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  for (const k of ["CookieMunch", "Cookiebot", "OnetrustActiveGroups", "Osano", "UC_UI", "__tcfapi", "dataLayer"]) delete (window as unknown as Record<string, unknown>)[k];
  vi.unstubAllGlobals();
});

const bridges: Array<[string, Module, () => void]> = [
  ["Cookie Munch", cookieMunchConsent, () => ((window as unknown as Record<string, unknown>).CookieMunch = { hasResponse: true, consent: { statistics: true, marketing: true } })],
  ["Cookiebot", cookiebotConsent, () => ((window as unknown as Record<string, unknown>).Cookiebot = { hasResponse: true, consent: { statistics: true, marketing: true } })],
  ["OneTrust", oneTrustConsent, () => ((window as unknown as Record<string, unknown>).OnetrustActiveGroups = ",C0001,C0002,C0004,")],
  [
    "TCF",
    tcfConsent,
    () =>
      ((window as unknown as Record<string, unknown>).__tcfapi = (_c: string, _v: number, cb: (d: unknown, ok: boolean) => void) =>
        cb({ eventStatus: "tcloaded", gdprApplies: true, listenerId: 1, purpose: { consents: { 1: true, 4: true, 7: true, 8: true } } }, true)),
  ],
  ["Google Consent Mode", gcmConsent, () => ((window as unknown as Record<string, unknown>).dataLayer = [["consent", "default", { analytics_storage: "granted", ad_storage: "granted" }]])],
  ["Usercentrics", usercentricsConsent, () => ((window as unknown as Record<string, unknown>).UC_UI = { getServicesBaseInfo: () => [{ name: "Lucida", consent: { status: true } }] })],
  ["Osano", osanoConsent, () => ((window as unknown as Record<string, unknown>).Osano = { cm: { getConsent: () => ({ ANALYTICS: "ACCEPT", MARKETING: "ACCEPT" }), addEventListener: () => {} } })],
];

describe.each(bridges)("%s with replay crossOriginIframes", (_n, bridge, given) => {
  it("is granted on init and sends $pageview", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    given();
    const t = fakeTransport();
    live = init("lc_pk_test", { persistence: "memory", transport: t, offlineQueue: false, apiHost: "https://ingest.test", consent: { mode: "opt_in" }, replay: { crossOriginIframes: { allowedOrigins: ["https://formize.net"] } } } as never, [bridge, replay]);
    expect(live.consentStatus()).toBe("granted");
    await live.flush();
    expect(t.events().some((e) => e.event === "$pageview")).toBe(true);
  });

  it("is granted synchronously at init with the capture host unreachable, and events queue", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {}))); // never answers
    given();
    const t = fakeTransport();
    live = init("lc_pk_test", { persistence: "memory", transport: t, offlineQueue: false, apiHost: "https://unreachable.test", consent: { mode: "opt_in" }, replay: { crossOriginIframes: { allowedOrigins: ["https://formize.net"] } } } as never, [bridge, replay]);
    expect(live.consentStatus()).toBe("granted");
    live.capture("queued");
    await live.flush();
    expect(t.events().some((e) => e.event === "queued")).toBe(true);
  });
});
