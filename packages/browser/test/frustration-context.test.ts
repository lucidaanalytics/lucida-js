import { describe, expect, it, vi } from "vitest";
import { clickProps, landmarkOf } from "../src/autocapture/click.js";
import { watchDeadClick } from "../src/autocapture/frustration.js";
import { navFrustration } from "../src/autocapture/nav-frustration.js";
import type { Host } from "../src/index.js";

const mkHost = () => {
  const capture = vi.fn();
  return { capture, host: { client: { capture }, onUnload: () => {}, clickExtras: [] } as unknown as Host };
};

describe("navigation frustration hints", () => {
  it("A -> B -> A within 5 s is a rapid backtrack with the last transitions", () => {
    const { host, capture } = mkHost();
    let t = 0;
    const nav = navFrustration(host, () => t);
    nav("/a", "/b");
    t = 2000;
    nav("/b", "/a");
    expect(capture).toHaveBeenCalledWith("$rapid_backtrack_hint", {
      $frustration_paths: [
        { from: "/a", to: "/b" },
        { from: "/b", to: "/a" },
      ],
      $frustration_from: "/b",
      $frustration_to: "/a",
    });
  });

  it("a slow back-and-forth is not a backtrack", () => {
    const { host, capture } = mkHost();
    let t = 0;
    const nav = navFrustration(host, () => t);
    nav("/a", "/b");
    t = 9000;
    nav("/b", "/a");
    expect(capture).not.toHaveBeenCalled();
  });

  it("reaching the same path a third time sends one repeated_navigation hint, paths capped at 5", () => {
    const { host, capture } = mkHost();
    const nav = navFrustration(host, () => 0);
    for (const [f, to] of [["/a", "/p"], ["/p", "/b"], ["/b", "/p"], ["/p", "/c"], ["/c", "/d"], ["/d", "/p"]] as const) nav(f, to);
    const rep = capture.mock.calls.filter((c) => c[0] === "$repeated_navigation_hint");
    expect(rep).toHaveLength(1);
    expect(rep[0]![1]).toMatchObject({ $frustration_from: "/d", $frustration_to: "/p" });
    expect(rep[0]![1].$frustration_paths).toHaveLength(5);
    expect(rep[0]![1].$frustration_paths[0]).toEqual({ from: "/p", to: "/b" });
  });
});

describe("click frustration context", () => {
  it("finds the nearest landmark by role, else tag", () => {
    document.body.innerHTML = `<nav><div role="search"><button id="b">Go</button></div></nav><main><p id="p">x</p></main><div id="n">y</div>`;
    expect(landmarkOf(document.getElementById("b")!)).toBe("search");
    expect(landmarkOf(document.getElementById("p")!)).toBe("main");
    expect(landmarkOf(document.getElementById("n")!)).toBeUndefined();
  });

  it("clickProps carries selector and landmark; the dead-click hint adds the masked text and landmark", async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<footer><span id="s">Terms</span></footer>`;
    const { host, capture } = mkHost();
    const el = document.getElementById("s")!;
    const p = clickProps(host, { clientX: 1, clientY: 1, isTrusted: true, detail: 1 } as MouseEvent, el, false, { rageClicks: false }, "Terms");
    expect(p).toMatchObject({ $selector: "span#s", $landmark: "footer" });
    await vi.advanceTimersByTimeAsync(800);
    expect(capture).toHaveBeenCalledWith("$deadclick_hint", { $selector: "span#s", $el_text: "Terms", $landmark: "footer", $no_mutation_ms: 700 });
    capture.mockClear();
    watchDeadClick(host, "x", 10);
    await vi.advanceTimersByTimeAsync(20);
    expect(capture).toHaveBeenCalledWith("$deadclick_hint", { $selector: "x", $no_mutation_ms: 10 });
    vi.useRealTimers();
  });
});
