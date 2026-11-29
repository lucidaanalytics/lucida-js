import { afterEach, describe, expect, it, vi } from "vitest";
import { CONFIG_PRESETS } from "../src/index.js";
import { withDefaults } from "../src/defaults.js";
import { swipeDirection } from "../src/autocapture/index.js";
import { start, tick } from "./helpers.js";

const base = { capturePageview: false as const, autocapture: false as const, session: { idleMs: 60_000 } };
afterEach(() => vi.useRealTimers());

describe("session super properties, groups, consent reset, onEvent", () => {
  it("registerForSession props ride on events until the session rotates", async () => {
    const { client, t } = start(base);
    await tick(20);
    client.register({ plan: "pro" });
    client.registerForSession({ campaign: "spring", step: 1 });
    client.unregisterForSession("step");
    expect(client.getSessionProperty("campaign")).toBe("spring");
    client.capture("a");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000); // past the idle timeout: a new session
    client.capture("b");
    expect(client.getSessionProperty("campaign")).toBeUndefined();
    vi.useRealTimers();
    await client.flush();
    const [a, b] = t.events();
    expect(a!.properties).toMatchObject({ plan: "pro", campaign: "spring" });
    expect(a!.properties.step).toBeUndefined();
    expect(b!.properties.plan).toBe("pro");
    expect(b!.properties.campaign).toBeUndefined();
    await client.shutdown();
  });

  it("getGroups / resetGroups, clearConsent back to pending, onEvent with unsubscribe", async () => {
    const { client } = start({ ...base, consent: { mode: "opt_in" } });
    await tick(20);
    client.optIn();
    client.group("company", "acme");
    expect(client.getGroups()).toEqual({ company: "acme" });
    client.resetGroups();
    expect(client.getGroups()).toEqual({});
    const seen: string[] = [];
    const off = client.onEvent((e) => seen.push(e.event));
    client.capture("x");
    off();
    client.capture("y");
    expect(seen).toEqual(["x"]);
    expect(client.consentStatus()).toBe("granted");
    client.clearConsent();
    expect(client.consentStatus()).toBe("pending");
    expect(client.getConsent().analytics).toBe(false); // opt_in mode: undecided means not granted
    await client.shutdown();
  });

  it("deviceIdProvider supplies $device_id; a bad result falls back", async () => {
    const good = start({ ...base, deviceIdProvider: (anon) => `dev-${anon.length > 0}` });
    await tick(20);
    good.client.capture("x");
    await good.client.flush();
    expect(good.t.events()[0]!.properties.$device_id).toBe("dev-true");
    const bad = start({ ...base, deviceIdProvider: () => "" });
    await tick(20);
    bad.client.capture("x");
    await bad.client.flush();
    expect(bad.t.events()[0]!.properties.$device_id).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  });
});

describe("defaults presets, pageview ids, dead swipes", () => {
  it("applies the newest preset on or before the date under the page config", () => {
    expect(CONFIG_PRESETS.length).toBeGreaterThan(0);
    expect(withDefaults({})).toEqual({});
    expect(withDefaults({ defaults: "2020-01-01" }).autocapture).toBeUndefined();
    expect(withDefaults({ defaults: "2026-12-31" }).autocapture).toEqual({ deadSwipes: {} });
    expect(withDefaults({ defaults: "2026-12-31", autocapture: { deadSwipes: false } }).autocapture).toEqual({ deadSwipes: false });
    expect(withDefaults({ defaults: "2026-12-31", autocapture: false }).autocapture).toBe(false);
  });

  it("$pageview_id on the pageview and later events, $prev_pageview_id on the next pageview", async () => {
    history.replaceState({}, "", "/one");
    const { client, t } = start({ autocapture: false });
    await tick(900);
    client.capture("mid");
    history.pushState({}, "", "/two");
    await tick(20);
    await client.flush();
    const ev = t.events();
    const pv = ev.filter((e) => e.event === "$pageview");
    const id1 = pv[0]!.properties.$pageview_id;
    expect(id1).toEqual(expect.any(String));
    expect(ev.find((e) => e.event === "mid")!.properties.$pageview_id).toBe(id1);
    expect(ev.find((e) => e.event === "$pageleave")!.properties.$prev_pageview_id).toBe(id1);
    expect(pv[1]!.properties.$prev_pageview_id).toBe(id1);
    expect(pv[1]!.properties.$pageview_id).not.toBe(id1);
    await client.shutdown();
  });

  it("swipeDirection follows the mobile SDKs", () => {
    expect(swipeDirection(-50, 5)).toBe("left");
    expect(swipeDirection(0, 40)).toBe("down");
  });

  it("sends $dead_swipe after a quiet swipe, capped per page", async () => {
    const { client, t } = start({ capturePageview: false, autocapture: { deadSwipes: { thresholdPx: 30, maxPerPage: 1, waitMs: 20 } } });
    await tick(20);
    const touch = (type: string, x: number, y: number) => {
      const e = new Event(type, { bubbles: true }) as Event & { touches: unknown[]; changedTouches: unknown[] };
      e.touches = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
      e.changedTouches = [{ clientX: x, clientY: y }];
      document.body.dispatchEvent(e);
    };
    for (let i = 0; i < 2; i++) {
      touch("touchstart", 100, 100);
      touch("touchend", 20, 105);
    }
    touch("touchstart", 100, 100);
    touch("touchend", 95, 100); // too short
    await tick(60);
    await client.flush();
    const dead = t.events().filter((e) => e.event === "$dead_swipe");
    expect(dead).toHaveLength(1);
    expect(dead[0]!.properties).toMatchObject({ $swipe_direction: "left", $swipe_distance: 80 });
    await client.shutdown();
  });
});
