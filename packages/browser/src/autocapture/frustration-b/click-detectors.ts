import { INTERACTIVE, on, slide, type Detector } from "./shared.js";
import { cssSelector } from "../click.js";

const DISABLED = ":disabled,[aria-disabled=true],fieldset[disabled]";

/** 1. Two clicks within 3 s on a disabled control. */
export const disabledClick: Detector = (_h, emit) => {
  const log = new Map<Element, number[]>();
  return on(document, "click", (ev: MouseEvent) => {
    const el = ev.target instanceof Element ? ev.target.closest(DISABLED) : null;
    if (!el) return;
    const l = slide(log.get(el) ?? [], Date.now(), 3000);
    log.set(el, l);
    if (l.length >= 2) emit("disabled_click", el, { clicks: l.length });
  }, { capture: true });
};

const distance = (r: DOMRect, x: number, y: number): number => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

/** 2. A click just outside an interactive box, then a click on that element within 2 s. */
export const nearMissClick: Detector = (_h, emit) => {
  let miss: { el: Element; px: number; t: number } | undefined;
  return on(document, "click", (ev: MouseEvent) => {
    const t = ev.target instanceof Element ? ev.target : null;
    if (!t) return;
    const now = Date.now();
    const hit = t.closest(INTERACTIVE);
    if (hit) {
      if (miss && miss.el === hit && now - miss.t <= 2000) emit("near_miss_click", hit, { miss_px: miss.px, target: cssSelector(hit) });
      miss = undefined;
      return;
    }
    let best: typeof miss;
    // shortcut: scans at most 400 interactive elements per stray click, fine for pages with thousands only when upgraded to a spatial index
    for (const el of Array.from(document.querySelectorAll(INTERACTIVE)).slice(0, 400)) {
      const d = distance(el.getBoundingClientRect(), ev.clientX, ev.clientY);
      if (d > 0 && d <= 12 && (!best || d < best.px)) best = { el, px: Math.round(d), t: now };
    }
    miss = best;
  }, { capture: true });
};

/** 3. The element under the pointer moved away just before the click. */
export const misclickShift: Detector = (_h, emit) => {
  let s: { el: Element; x: number; y: number; t: number; left: number; top: number } | undefined;
  const sample = (ev: PointerEvent): void => {
    if (!(ev.target instanceof Element)) return;
    const r = ev.target.getBoundingClientRect();
    s = { el: ev.target, x: ev.clientX, y: ev.clientY, t: Date.now(), left: r.left, top: r.top };
  };
  const offs = [on(document, "pointermove", sample, { capture: true, passive: true }), on(document, "pointerdown", sample, { capture: true, passive: true })];
  offs.push(on(document, "click", (ev: MouseEvent) => {
    const prev = s;
    s = undefined;
    if (!prev || !(ev.target instanceof Element) || Date.now() - prev.t > 500 || !prev.el.isConnected) return;
    if (Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) > 4 || prev.el === ev.target || prev.el.contains(ev.target) || ev.target.contains(prev.el)) return;
    const r = prev.el.getBoundingClientRect();
    const shift = Math.round(Math.hypot(r.left - prev.left, r.top - prev.top));
    if (shift > 20) emit("misclick_shift", ev.target, { intended: cssSelector(prev.el), shift_px: shift });
  }, { capture: true }));
  return () => offs.forEach((f) => f());
};
