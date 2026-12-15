import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "./frustration-b-helpers.js";

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  history.replaceState({}, "", "/p");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("refresh_loop", () => {
  it("fires on the second reload within 60 s", () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" } as unknown as PerformanceEntry]);
    setup("refresh_loop");
    const s = setup("refresh_loop");
    expect(s.props()[0]).toMatchObject({ kind: "refresh_loop", reloads: 2, pathname: "/p" });
  });
});

describe("search_loop", () => {
  it("fires on the third query change, never carries the query", () => {
    const s = setup("search_loop");
    for (const q of ["a", "b", "c"]) {
      history.replaceState({}, "", `/p?q=${q}`);
      s.pageview();
    }
    expect(s.props()).toEqual([expect.objectContaining({ kind: "search_loop", searches: 3, param: "q", pathname: "/p" })]);
    expect(JSON.stringify(s.props())).not.toContain("q=");
  });
});

describe("tab_away_loop", () => {
  it("fires on the 4th return while a field was edited", () => {
    document.body.innerHTML = `<input id="i">`;
    const s = setup("tab_away_loop");
    document.querySelector("#i")!.dispatchEvent(new Event("input", { bubbles: true }));
    for (let i = 0; i < 4; i++) {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    expect(s.props()[0]).toMatchObject({ kind: "tab_away_loop", switches: 4 });
  });
});

describe("scroll_hunt", () => {
  it("fires on 4 reversals over 300 px", () => {
    const s = setup("scroll_hunt");
    for (const y of [800, 0, 800, 0, 800]) {
      Object.defineProperty(window, "scrollY", { value: y, configurable: true });
      window.dispatchEvent(new Event("scroll"));
    }
    expect(s.props()[0]).toMatchObject({ kind: "scroll_hunt", reversals: 4 });
  });
});

describe("pinch_zoom", () => {
  it("fires once when scale passes 1.2", () => {
    const vv = Object.assign(new EventTarget(), { scale: 1 });
    vi.stubGlobal("visualViewport", vv);
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5, configurable: true });
    const s = setup("pinch_zoom");
    vv.scale = 1.5;
    vv.dispatchEvent(new Event("resize"));
    vv.dispatchEvent(new Event("resize"));
    expect(s.props()).toEqual([expect.objectContaining({ kind: "pinch_zoom", scale: 1.5 })]);
  });
});

describe("rotate_loop", () => {
  it("fires on the second orientation change within 15 s", () => {
    const o = new EventTarget();
    vi.stubGlobal("screen", { orientation: o });
    const s = setup("rotate_loop");
    o.dispatchEvent(new Event("change"));
    vi.advanceTimersByTime(3000);
    o.dispatchEvent(new Event("change"));
    expect(s.props()[0]).toMatchObject({ kind: "rotate_loop", rotations: 2 });
  });
});
