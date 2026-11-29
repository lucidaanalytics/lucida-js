import { viewportBucket } from "../heatmaps/index.js";
import type { HeatBins, HeatElement, HeatFilter, HeatType, ScrollReach, ToolbarApi, ToolbarFlag } from "./api.js";
import { BREAKDOWNS, breakdownParam, confettiLegend, drawConfetti } from "./confetti.js";
import { btn, el, input, labelled, pageBox, select } from "./dom.js";

const docSize = () => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight });

/** The page path the server bins by (lc_replay::normalize_url: no query, no trailing slash). */
export const pagePath = (p = location.pathname): string => (p.length > 1 ? p.replace(/\/+$/, "") || "/" : "/");

/** The `from`/`to` of a "last N days" choice, as ISO instants. */
export function rangeFilter(days: number, now = Date.now()): HeatFilter {
  return { from: new Date(now - days * 86_400_000).toISOString(), to: new Date(now).toISOString() };
}

/** Binned points as a heat layer over the whole document: cell (x, y) covers 1/x_bins of the width and y_bin_px rows; `users` weighs bins by distinct people. */
export function drawHeat(d: HeatBins, users = false, opacity = 0.75): HTMLCanvasElement {
  const { w, h } = docSize();
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.setAttribute("data-lc-ignore", "");
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", `Heatmap of ${d.total} events`);
  c.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px;pointer-events:none;z-index:2147483645;opacity:${opacity}`;
  const g = c.getContext("2d");
  if (!g) return c;
  // x was recorded as a share of the viewport width
  const cw = (document.documentElement.clientWidth || w) / Math.max(1, d.x_bins);
  const weight = (b: HeatBins["bins"][number]) => (users ? (b.users ?? b.sessions) : b.count);
  const max = users ? Math.max(0, ...d.bins.map(weight)) : d.max;
  for (const b of d.bins) {
    const t = max > 0 ? weight(b) / max : 0;
    g.fillStyle = `hsla(${Math.round((1 - t) * 55)}, 95%, 52%, ${(0.25 + 0.55 * t).toFixed(2)})`;
    g.fillRect(b.x * cw, b.y * d.y_bin_px, cw, d.y_bin_px);
  }
  return c;
}

/** Scrollmap: one band per 10% of the page, shaded and labelled with the share of sessions that reached it. */
export function drawScroll(r: ScrollReach): HTMLDivElement {
  const { h } = docSize();
  const wrap = el("div", undefined, `position:absolute;left:0;top:0;width:100%;height:${h}px;pointer-events:none;z-index:2147483645`);
  wrap.setAttribute("data-lc-ignore", "");
  for (const band of r.reach) {
    const share = r.sessions > 0 ? band.sessions / r.sessions : 0;
    const d = el(
      "div",
      `${Math.round(share * 100)}% reached`,
      `position:absolute;left:0;width:100%;top:${((band.depth_pct - 10) / 100) * h}px;height:${h / 10}px;` +
        `background:hsla(${Math.round(share * 120)},80%,50%,.25);font:bold 11px system-ui;color:#000;padding:2px`,
    );
    wrap.append(d);
  }
  return wrap;
}

/** Elements a click-rank row names: a selector, or with `byHref` the links that go there. */
export function rowElements(row: HeatElement, byHref: boolean): Element[] {
  try {
    const found = byHref
      ? Array.from(document.querySelectorAll("a[href]")).filter((a) => a.getAttribute("href") === row.selector)
      : Array.from(document.querySelectorAll(row.selector));
    return found.filter((e) => !e.closest("[data-lc-ignore]"));
  } catch {
    return []; // a recorded selector this browser cannot parse
  }
}

interface Opts {
  api: ToolbarApi;
  note: (t: string) => void;
  /** "Create action" on a box: the element it marks. */
  onPick: (e: Element) => void;
}

/**
 * Toolbar heatmap parity: type switch (click, rage, dead, move, scroll), click confetti coloured by a breakdown with a
 * toggleable legend (N-DXA-3), click-rank boxes numbered on the page with
 * clicks and rage counts (click one to start an action from it), "Load more" / "Load all" paging and link matching,
 * plus date range, unique users, a `*` URL pattern, a flag variant and layer opacity.
 */
export function heatPanel(o: Opts): { node: HTMLElement; teardown: () => void } {
  const node = el("div");
  const type = select([
    ["click", "Clicks"],
    ["rage", "Rage clicks"],
    ["dead", "Dead clicks"],
    ["move", "Mouse movement"],
    ["scroll", "Scrollmap"],
  ]);
  const colourBy = select(BREAKDOWNS);
  const propKey = input("", "property key");
  const byHref = Object.assign(el("input"), { type: "checkbox" });
  const days = select([["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]], "30");
  const uniq = Object.assign(el("input"), { type: "checkbox" });
  const url = input(pagePath(), "/path or /blog/*");
  const flag = select([["", "Any flag"]]);
  const variant = select([["", "Any variant"]]);
  const opacity = Object.assign(el("input"), { type: "range", min: "0.1", max: "1", step: "0.05", value: "0.75" });
  let flags: ToolbarFlag[] = [];
  void o.api.flags().then((f) => {
    flags = f;
    flag.append(...f.map((x) => Object.assign(el("option", x.key), { value: x.key })));
  });
  flag.onchange = () => {
    variant.replaceChildren(Object.assign(el("option", "Any variant"), { value: "" }));
    const vs = flags.find((x) => x.key === flag.value)?.variants ?? [];
    variant.append(...vs.map((v) => Object.assign(el("option", v.key), { value: v.key })));
    rerender();
  };
  const filter = (): HeatFilter => ({ ...rangeFilter(Number(days.value)), flag: flag.value, variant: variant.value });
  const path = () => url.value.trim() || pagePath();
  let shown = false;
  const rerender = (): void => {
    if (shown) void show();
  };
  days.onchange = rerender;
  uniq.onchange = rerender;
  variant.onchange = rerender;
  url.onchange = rerender;
  opacity.oninput = () => {
    if (layer) layer.style.opacity = opacity.value;
  };
  const legend = el("div");
  const list = el("div", undefined, "white-space:pre-wrap");
  let layer: HTMLElement | undefined;
  let boxes: HTMLElement[] = [];
  let cursor: string | null = null;
  let rows: HeatElement[] = [];
  const clear = (): void => {
    shown = false;
    layer?.remove();
    layer = undefined;
    for (const b of boxes) b.remove();
    boxes = [];
    rows = [];
    cursor = null;
    list.replaceChildren();
    legend.replaceChildren();
  };
  const vp = () => viewportBucket(window.innerWidth);
  const drawBoxes = (): void => {
    for (const b of boxes) b.remove();
    boxes = [];
    list.replaceChildren();
    rows.forEach((r, i) => {
      const label = `${i + 1}: ${r.clicks} clicks${r.rage_clicks ? `, ${r.rage_clicks} rage` : ""}`;
      const found = rowElements(r, byHref.checked);
      for (const e of found) {
        const b = pageBox(e.getBoundingClientRect(), label, r.rage_clicks ? "#f55" : "#4af");
        document.body.append(b);
        boxes.push(b);
      }
      const line = el("div", `${label} ${r.selector}${found.length ? "" : " (not on this page)"}`);
      if (found[0]) line.append(btn("Create action", () => o.onPick(found[0] as Element)));
      list.append(line);
    });
  };
  const more = async (all: boolean): Promise<void> => {
    do {
      const page = await o.api.elements(path(), vp(), cursor, byHref.checked, filter());
      if (!page) return o.note("Could not load elements");
      rows.push(...page.data);
      cursor = page.next_cursor;
    } while (all && cursor);
    drawBoxes();
    moreBtns.style.display = cursor ? "" : "none";
  };
  const show = async (): Promise<void> => {
    clear();
    shown = true;
    const t = type.value as HeatType;
    const by = breakdownParam(colourBy.value, propKey.value);
    if (t === "click" && by) {
      const d = await o.api.confetti(path(), vp(), by, filter());
      if (!d) return o.note("No confetti data");
      const hidden = new Set<number>();
      const canvas = drawConfetti(d, hidden);
      layer = canvas;
      legend.append(confettiLegend(d, hidden, () => void drawConfetti(d, hidden, canvas)));
      o.note(`${d.dots.length} clicks on ${path()} (${vp()}) coloured by ${by}`);
      await more(false);
    } else if (t === "scroll") {
      const r = await o.api.scroll(path(), vp(), filter());
      if (!r) return o.note("No scroll data");
      layer = drawScroll(r);
    } else {
      const d = await o.api.heat(path(), vp(), t, filter());
      if (!d) return o.note("No heatmap data");
      layer = drawHeat(d, uniq.checked, Number(opacity.value));
      o.note(`${d.total} ${t} events on ${path()} (${vp()})${uniq.checked ? ", weighted by unique users" : ""}`);
      if (t === "click" || t === "rage" || t === "dead") await more(false);
    }
    layer.style.opacity = opacity.value;
    document.body.append(layer);
  };
  const moreBtns = el("span");
  moreBtns.style.display = "none";
  moreBtns.append(btn("Load more", () => void more(false)), btn("Load all", () => void more(true)));
  node.append(
    el("b", "Heatmap"),
    labelled("Heatmap type", type),
    labelled("Colour by (clicks)", colourBy),
    labelled("Property", propKey),
    labelled("Match links by URL", byHref),
    labelled("Date range", days),
    labelled("Unique users", uniq),
    labelled("URL (exact or * pattern)", url),
    labelled("Flag", flag),
    labelled("Variant", variant),
    labelled("Opacity", opacity),
    btn("Show heatmap", () => void show()),
    btn("Hide heatmap", clear),
    moreBtns,
    legend,
    list,
  );
  return { node, teardown: clear };
}
