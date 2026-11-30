import { afterEach, describe, expect, it } from "vitest";
import { siteApps, vendorProps } from "../src/site-apps/index.js";
import type { Client } from "../src/index.js";
import { startWith, tick } from "./helpers.js";

let live: Client | undefined;
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  document.head.innerHTML = "";
  const w = window as unknown as Record<string, unknown>;
  delete w.dataLayer;
  delete w.__lucidaSiteApps;
});

const scripts = (): string[] => [...document.querySelectorAll("script")].map((s) => s.src);

const config = (site_apps: unknown[]) => ({ consent: { mode: "opt_in" as const }, _h: { "/v1/config": { site_apps } } }) as never;

describe("site apps", () => {
  it("loads a destination only after its consent category and forwards listed events without $ props", async () => {
    const gtm = { id: "d1", kind: "site_destination", template: "gtm", inputs: { container_id: "GTM-ABC1234", forward_events: ["signup"] }, consent_category: "marketing" };
    const { client } = startWith([siteApps], config([gtm]));
    live = client;
    client.optIn(["analytics"]);
    await tick(20);
    expect(scripts()).toEqual([]);
    client.optIn(["analytics", "marketing"]);
    await tick(20);
    expect(scripts()).toEqual(["https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234"]);
    client.capture("signup", { plan: "pro", $current_url: "https://x.test/" });
    client.capture("ignored");
    const layer = (window as unknown as { dataLayer: Array<Record<string, unknown>> }).dataLayer;
    expect(layer.filter((e) => e.event === "signup")).toEqual([{ plan: "pro", event: "signup" }]);
    expect(layer.some((e) => e.event === "ignored")).toBe(false);
  });

  it("refuses unknown templates and malformed account ids", async () => {
    const bad = [
      { id: "d1", kind: "site_destination", template: "gtm", inputs: { container_id: "x\"><script>" }, consent_category: "analytics" },
      { id: "d2", kind: "site_destination", template: "hotjar", inputs: { site_id: "1" }, consent_category: "analytics" },
    ];
    const { client } = startWith([siteApps], config(bad));
    live = client;
    client.optIn(["analytics"]);
    await tick(20);
    expect(scripts()).toEqual([]);
  });

  it("loads a site app from the gateway and calls it with the client and inputs", async () => {
    const app = { id: "a1", kind: "site_app", template: "custom", inputs: { color: "red" }, consent_category: "analytics" };
    const { client } = startWith([siteApps], config([app]));
    live = client;
    client.optIn(["analytics"]);
    await tick(20);
    const tag = document.querySelector("script") as HTMLScriptElement;
    expect(tag.src).toBe("https://ingest.test/v1/site-app.js?id=a1&api_key=lc_pk_test");
    const calls: unknown[][] = [];
    (window as unknown as { __lucidaSiteApps: Record<string, unknown> }).__lucidaSiteApps = { a1: (...args: unknown[]) => calls.push(args) };
    tag.dispatchEvent(new Event("load"));
    expect(calls).toEqual([[client, { color: "red" }]]);
  });

  it("keeps only primitive non-$ properties for vendors", () => {
    expect(vendorProps({ a: 1, b: "x", c: true, $lib: "web", d: { nested: 1 } })).toEqual({ a: 1, b: "x", c: true });
  });
});
