import { afterEach, describe, expect, it, vi } from "vitest";
import { isBotUserAgent } from "../src/bot-ua.js";
import { start } from "./helpers.js";

afterEach(() => vi.restoreAllMocks());

describe("client-side bot blocking", () => {
  it("recognises crawler and headless user agents", () => {
    expect(isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/120.0 Safari/537.36")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15")).toBe(false);
    expect(isBotUserAgent("Mozilla/5.0 (Linux; Android 12; CUBOT X50) Chrome/120 Mobile Safari/537.36")).toBe(false);
    expect(isBotUserAgent("")).toBe(false);
  });

  it("covers named crawlers without a bot word and caller-supplied markers", () => {
    for (const ua of ["Mozilla/5.0 Cypress/13.1", "Mozilla/5.0 (compatible; Mediapartners-Google)", "ia_archiver", "Mozilla/5.0 Screaming Frog SEO Spider", "Mozilla/5.0 GoogleOther", "Mozilla/5.0 Lightpanda/1.0"]) {
      expect(isBotUserAgent(ua), ua).toBe(true);
    }
    expect(isBotUserAgent("Mozilla/5.0 (iPhone) Mobile/15D100 [Pinterest/iOS]")).toBe(false);
    expect(isBotUserAgent("Mozilla/5.0 AcmeScanner/2", ["acmescanner"])).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 AcmeScanner/2")).toBe(false);
  });

  it("sends nothing from a bot unless blockBots is false", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (compatible; AhrefsBot/7.0)");
    const blocked = start({ capturePageview: false, autocapture: false, persistence: "memory" });
    blocked.client.capture("x");
    await blocked.client.flush();
    expect(blocked.t.events()).toHaveLength(0);
    await blocked.client.shutdown();
    const kept = start({ capturePageview: false, autocapture: false, persistence: "memory", blockBots: false });
    kept.client.capture("x");
    await kept.client.flush();
    expect(kept.t.events().map((e) => e.event)).toEqual(["x"]);
    await kept.client.shutdown();
  });

  it("says why once, reports isBotFiltered(), and lets a synthetic check through with its token", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const blocked = start({ capturePageview: false, autocapture: false, persistence: "memory", allowBotToken: "qa-7f3" });
    expect(blocked.client.isBotFiltered()).toBe(true);
    expect(blocked.client.getConsentMode()).toBe("bot");
    expect(info.mock.calls.filter((c) => String(c[0]).startsWith("[lucida] not sending: automated browser"))).toHaveLength(1);
    await blocked.client.shutdown();
    history.replaceState(null, "", "/?lc_allow_bot=qa-7f3");
    const qa = start({ capturePageview: false, autocapture: false, persistence: "memory", allowBotToken: "qa-7f3" });
    expect(qa.client.isBotFiltered()).toBe(false);
    expect(qa.client.getConsentMode()).not.toBe("bot");
    qa.client.capture("synthetic");
    await qa.client.flush();
    expect(qa.t.events().map((e) => e.event)).toEqual(["synthetic"]);
    await qa.client.shutdown();
    history.replaceState(null, "", "/");
  });
});
