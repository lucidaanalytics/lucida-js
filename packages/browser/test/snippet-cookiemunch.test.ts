import { afterEach, describe, expect, it, vi } from "vitest";
import type { Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";

type W = { lucidaQueue?: [string, ...unknown[]][]; lucida?: Client };
const g = window as unknown as Record<string, unknown>;
const cm = (v: unknown): void => void (g.CookieMunch = v);
const fire = (): boolean => window.dispatchEvent(new Event("CookieMunchOnChange"));
const clearCookies = (): void => document.cookie.split("; ").forEach((c) => (document.cookie = `${c.split("=")[0]}=; Max-Age=0; Path=/`));

let w: W;
afterEach(async () => {
  await w?.lucida?.shutdown();
  delete g.CookieMunch;
  delete (document as unknown as Record<string, unknown>).currentScript;
  clearCookies();
  vi.resetModules();
});

/** Load the loader fresh (optionally as if from `<script data-consent=... data-category=...>`), init it, return client + transport. */
async function boot(cfg: Record<string, unknown> = {}, tag?: Record<string, string>) {
  vi.resetModules();
  if (tag) Object.defineProperty(document, "currentScript", { configurable: true, value: { src: "https://lucidace.com/lucida.js", dataset: tag } });
  const { drain } = await import("../src/snippet.js");
  const t = fakeTransport();
  w = { lucidaQueue: [["init", "lc_pk_test", { persistence: "memory", transport: t, offlineQueue: false, apiHost: "https://ingest.test", ...cfg }]] };
  await drain(w as never);
  return { c: w.lucida!, t };
}

describe("script loader: Cookie Munch auto-follow", () => {
  it.each([
    ["cookieMunch: true", { cookieMunch: true }, undefined],
    ["data-consent=cookiemunch", {}, { consent: "cookiemunch" }],
  ])("%s: no answer sends and stores nothing, grant starts, revoke stops", async (_n, cfg, tag) => {
    cm({ hasResponse: false, consent: { statistics: false } });
    const { c, t } = await boot(cfg, tag);
    c.capture("early");
    await c.flush();
    expect(t.calls).toEqual([]);
    expect(c.consentStatus()).toBe("pending");
    expect(document.cookie).not.toMatch(/lc_/);
    cm({ hasResponse: true, consent: { statistics: true } });
    fire();
    expect(c.consentStatus()).toBe("granted");
    c.capture("after_grant");
    await c.flush();
    expect(t.events().map((e) => e.event)).toContain("after_grant");
    expect(t.events().map((e) => e.event)).not.toContain("early");
    cm({ hasResponse: true, consent: { statistics: false } });
    fire();
    expect(c.consentStatus()).toBe("denied");
    t.calls.length = 0;
    c.capture("after_revoke");
    await c.flush();
    expect(t.events().map((e) => e.event)).not.toContain("after_revoke");
  });

  it("absent CookieMunch is no answer: nothing is sent", async () => {
    const { c, t } = await boot({ cookieMunch: true });
    c.capture("x");
    await c.flush();
    expect(t.calls).toEqual([]);
    expect(c.consentStatus()).toBe("pending");
  });

  it("data-category names the granting category; statistics alone is not enough", async () => {
    cm({ hasResponse: true, consent: { statistics: true, product_analytics: false } });
    const { c } = await boot({}, { consent: "cookiemunch", category: "product_analytics" });
    expect(c.consentStatus()).not.toBe("granted");
    cm({ hasResponse: true, consent: { statistics: false, product_analytics: true } });
    fire();
    expect(c.consentStatus()).toBe("granted");
  });

  it("cookieMunch: { category } works without the tag", async () => {
    cm({ hasResponse: true, consent: { statistics: false, analytics_x: true } });
    const { c } = await boot({ cookieMunch: { category: "analytics_x" } });
    expect(c.consentStatus()).toBe("granted");
  });

  it("a decision stored before Cookie Munch answers does not count", async () => {
    document.cookie = "x=1"; // jsdom storage: persist a stored grant via localStorage
    const first = await boot({ persistence: "localStorage", cookieMunch: false, consent: { mode: "opt_in" } });
    first.c.optIn();
    expect(first.c.consentStatus()).toBe("granted");
    await first.c.shutdown();
    cm({ hasResponse: false, consent: { statistics: false } });
    const { c } = await boot({ persistence: "localStorage", cookieMunch: true });
    expect(c.consentStatus()).toBe("pending");
    localStorage.clear();
  });
});
