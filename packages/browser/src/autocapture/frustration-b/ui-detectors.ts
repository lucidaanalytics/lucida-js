import { INTERACTIVE, on, optedOut, slide, type Detector } from "./shared.js";
import { cssSelector, looksInteractive } from "../click.js";

const DIALOG = "[role=dialog],[aria-modal=true],dialog[open]";
const isOpen = (el: Element): boolean => !el.hasAttribute("hidden") && (el.tagName !== "DIALOG" || el.hasAttribute("open"));

/** 7. A dialog closed and reopened twice (same selector) within 20 s. Watches DOM and attribute changes. */
export const modalBounce: Detector = (_h, emit) => {
  const open = new Set<string>();
  const closedAt = new Map<string, number>();
  const reopens = new Map<string, number[]>();
  const scan = (): void => {
    const now = new Set<string>();
    const els = new Map<string, Element>();
    for (const el of Array.from(document.querySelectorAll(DIALOG))) if (isOpen(el)) { const s = cssSelector(el); now.add(s); els.set(s, el); }
    for (const s of open) if (!now.has(s)) closedAt.set(s, Date.now());
    for (const s of now) {
      if (open.has(s)) continue;
      const c = closedAt.get(s);
      if (c === undefined || Date.now() - c > 20_000) continue;
      const l = slide(reopens.get(s) ?? [], Date.now(), 20_000);
      reopens.set(s, l);
      if (l.length >= 2) emit("modal_bounce", els.get(s)!, { reopens: l.length });
    }
    open.clear();
    now.forEach((s) => open.add(s));
  };
  scan();
  const mo = new MutationObserver(scan);
  mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "hidden", "aria-modal", "role", "style", "class"] });
  return () => mo.disconnect();
};

const UNDERLINE = /underline/;
const BTN = /btn|button|link/i;

/** Non-interactive but dressed as clickable: pointer cursor, underline, or a role-less btn/link class. */
const lookalike = (el: Element): boolean => {
  if (el.closest(INTERACTIVE)) return false;
  const cs = getComputedStyle(el);
  return cs.cursor === "pointer" || UNDERLINE.test(cs.textDecorationLine || cs.textDecoration || "") || (!el.hasAttribute("role") && BTN.test(el.getAttribute("class") ?? ""));
};

/** 11. Four distinct look-clickable elements hovered 800 ms each within 8 s, no click. */
export const hoverHunt: Detector = (_h, emit) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen: Array<{ el: Element; t: number }> = [];
  const offs = [on(document, "pointerover", (ev: PointerEvent) => {
    clearTimeout(timer);
    const el = ev.target instanceof Element ? ev.target : null;
    if (!el || optedOut(el) || !lookalike(el) || !looksInteractive(el, false)) return;
    timer = setTimeout(() => {
      const now = Date.now();
      seen = seen.filter((s) => now - s.t <= 8000 && s.el !== el);
      seen.push({ el, t: now });
      if (seen.length >= 4) emit("hover_hunt", null, { elements: seen.length }, "page");
    }, 800);
  }, { capture: true, passive: true })];
  offs.push(on(document, "click", () => void (seen = []), { capture: true }));
  return () => {
    clearTimeout(timer);
    offs.forEach((f) => f());
  };
};
