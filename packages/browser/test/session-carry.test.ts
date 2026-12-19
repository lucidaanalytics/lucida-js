import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "../src/index.js";
import { sessionEngagement } from "../src/autocapture/engagement.js";
import { start } from "./helpers.js";

let live: Client | undefined;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  history.replaceState({}, "", "/");
});

type T = { events: () => Array<{ event: string; properties: Record<string, unknown> }> };
const ev = (t: T, name: string) => t.events().filter((e) => e.event === name);

describe("campaignParamsOn: session (O-9)", () => {
  it("carries the landing's campaign params on later events of the session, SPA routes included", async () => {
    history.replaceState({}, "", "/enter?gw=g1&utm_source=discord");
    const { client, t } = start({ autocapture: false, customCampaignParams: ["gw"], campaignParamsOn: "session" });
    live = client;
    await vi.waitFor(async () => (await client.flush(), expect(ev(t, "$pageview")).toHaveLength(1)));
    history.pushState({}, "", "/thanks");
    client.capture("signed_up");
    await client.flush();
    await vi.waitFor(async () => (await client.flush(), expect(ev(t, "$pageview")).toHaveLength(2)));
    expect(ev(t, "signed_up")[0]!.properties).toMatchObject({ $gw: "g1", $utm_source: "discord" });
    expect(ev(t, "$pageview")[1]!.properties).toMatchObject({ $gw: "g1" });
  });

  it("default: only the landing $pageview carries them", async () => {
    history.replaceState({}, "", "/enter?gw=g1");
    const { client, t } = start({ autocapture: false, customCampaignParams: ["gw"] });
    live = client;
    await vi.waitFor(async () => (await client.flush(), expect(ev(t, "$pageview")).toHaveLength(1)));
    client.capture("signed_up");
    await client.flush();
    expect(ev(t, "signed_up")[0]!.properties).not.toHaveProperty("$gw");
  });
});

describe("$session_engagement_time_ms (O-10b)", () => {
  it("adds up visible time across SPA pages of the session", async () => {
    history.replaceState({}, "", "/enter");
    const { client, t } = start({ autocapture: false });
    live = client;
    await vi.waitFor(async () => (await client.flush(), expect(ev(t, "$pageview")).toHaveLength(1)));
    await new Promise((r) => setTimeout(r, 40));
    client.capture("entered");
    history.pushState({}, "", "/thanks");
    client.capture("thanked");
    await client.flush();
    const a = ev(t, "entered")[0]!.properties;
    const b = ev(t, "thanked")[0]!.properties;
    expect(a.$session_engagement_time_ms as number).toBeGreaterThanOrEqual(35);
    expect(b.$session_engagement_time_ms as number).toBeGreaterThanOrEqual(a.$session_engagement_time_ms as number);
    expect(b.$engagement_time_ms as number).toBeLessThan(35); // the page timer restarted
    expect(typeof ev(t, "$pageleave")[0]!.properties.$session_engagement_time_ms).toBe("number");
  });

  it("continues the stored total on the next page load of the same session, restarts for a new session", () => {
    const m = new Map<string, string>();
    const storage = { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
    let page = 0;
    const first = sessionEngagement(storage, () => page);
    page = 5000;
    expect(first.read("s1")).toBe(5000);
    first.save();
    page = 1000; // next full page load: a fresh page timer
    const second = sessionEngagement(storage, () => page);
    expect(second.read("s1")).toBe(6000);
    second.bank(); // SPA route: the page timer resets to 0
    page = 0;
    expect(second.read("s1")).toBe(6000);
    page = 500;
    expect(second.read("s2")).toBe(0); // session rotated mid-page
    page = 800;
    expect(second.read("s2")).toBe(300);
    expect(sessionEngagement(storage, () => 0).read("s3")).toBe(0);
  });
});
