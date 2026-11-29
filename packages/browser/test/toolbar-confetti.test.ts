import { afterEach, describe, expect, it, vi } from "vitest";
import type { Confetti, ToolbarApi } from "../src/toolbar/api.js";
import { breakdownParam, confettiColour } from "../src/toolbar/confetti.js";
import { drawHeat, heatPanel, rangeFilter } from "../src/toolbar/heat.js";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const data: Confetti = {
  legend: [
    { value: "pro", clicks: 2 },
    { value: "(other)", clicks: 1 },
  ],
  dots: [
    [0.1, 10, 0],
    [0.2, 20, 0],
    [0.3, 30, 1],
  ],
};

describe("toolbar confetti (N-DXA-3)", () => {
  it("builds the breakdown param and greys out (other)", () => {
    expect(breakdownParam("person", " plan ")).toBe("person:plan");
    expect(breakdownParam("event", "")).toBe("");
    expect(breakdownParam("device", "ignored")).toBe("device");
    expect(confettiColour(1, data.legend)).toBe("#9e9e9e");
    expect(confettiColour(0, data.legend)).not.toBe("#9e9e9e");
  });

  it("draws click dots coloured by a property and the legend toggles a value off", async () => {
    const arcs: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      beginPath() {},
      fill() {},
      arc(_x: number, y: number) {
        arcs.push(y);
      },
    } as unknown as CanvasRenderingContext2D);
    const confetti = vi.fn(async () => data);
    const api = { confetti, flags: async () => [], elements: async () => ({ key: "selector", data: [], next_cursor: null }) } as unknown as ToolbarApi;
    const notes: string[] = [];
    const { node } = heatPanel({ api, note: (t) => notes.push(t), onPick: () => {} });
    document.body.append(node);
    const [, colourBy] = node.querySelectorAll("select");
    colourBy!.value = "person";
    node.querySelector<HTMLInputElement>('input[placeholder="property key"]')!.value = "plan";
    [...node.querySelectorAll("button")].find((b) => b.textContent === "Show heatmap")!.click();

    await vi.waitFor(() => expect(node.querySelector('[aria-label="Confetti legend"]')).toBeTruthy());
    expect(confetti).toHaveBeenCalledWith(expect.any(String), expect.any(String), "person:plan", expect.any(Object));
    expect(document.querySelector('canvas[aria-label="Confetti of 3 clicks"]')).toBeTruthy();
    expect(arcs).toEqual([10, 20, 30]);
    expect(node.textContent).toContain("pro (2)");

    arcs.length = 0;
    const pro = node.querySelector<HTMLInputElement>('[aria-label="Confetti legend"] input')!;
    pro.checked = false;
    pro.dispatchEvent(new Event("change"));
    expect(arcs).toEqual([30]);
    expect(notes.at(-1)).toContain("coloured by person:plan");
  });
});

describe("toolbar heatmap controls", () => {
  it("sends range, URL pattern and flag variant, and weighs by unique users with the chosen opacity", async () => {
    const fills: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect() {},
      set fillStyle(v: string) {
        fills.push(v);
      },
    } as unknown as CanvasRenderingContext2D);
    const bins = { bins: [{ x: 0, y: 0, count: 10, sessions: 2, users: 1 }, { x: 1, y: 0, count: 1, sessions: 1, users: 1 }], total: 11, max: 10, x_bins: 2, y_bin_px: 20 };
    const heat = vi.fn(async () => bins);
    const api = {
      heat,
      flags: async () => [{ key: "checkout", variants: [{ key: "test" }] }],
      elements: async () => ({ key: "selector", data: [], next_cursor: null }),
    } as unknown as ToolbarApi;
    const { node } = heatPanel({ api, note: () => {}, onPick: () => {} });
    document.body.append(node);
    const pick = (label: string) => [...node.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.querySelector<HTMLInputElement & HTMLSelectElement>("input, select")!;
    await vi.waitFor(() => expect(pick("Flag").options.length).toBe(2));
    pick("Flag").value = "checkout";
    pick("Flag").dispatchEvent(new Event("change"));
    pick("Variant").value = "test";
    pick("URL").value = "/blog/*";
    pick("Unique users").checked = true;
    pick("Opacity").value = "0.4";
    [...node.querySelectorAll("button")].find((b) => b.textContent === "Show heatmap")!.click();
    await vi.waitFor(() => expect(heat).toHaveBeenCalled());
    expect(heat).toHaveBeenLastCalledWith("/blog/*", expect.any(String), "click", expect.objectContaining({ flag: "checkout", variant: "test", from: expect.any(String) }));
    await vi.waitFor(() => expect(document.querySelector<HTMLCanvasElement>("canvas")?.style.opacity).toBe("0.4"));
    // both bins hold one user: equal weight, so equal colour
    expect(fills[0]).toBe(fills[1]);
    fills.length = 0;
    drawHeat(bins);
    expect(fills[0]).not.toBe(fills[1]);
    const r = rangeFilter(7, Date.parse("2026-03-08T00:00:00Z"));
    expect(r).toEqual({ from: "2026-03-01T00:00:00.000Z", to: "2026-03-08T00:00:00.000Z" });
  });
});
