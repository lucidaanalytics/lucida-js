import type { Props } from "@lucida-analytics/sdk-core";
import type { AutocaptureConfig, Host } from "../types.js";
import { rageHint, watchDeadClick } from "./frustration.js";

const IDENT = /^[A-Za-z_][\w-]*$/;
const MAX_LEVELS = 5;

/**
 * Descendant-combinator selector (`body div.card button#buy`) in the subset crates/lc-replay's
 * selector engine understands: tag, #id, .class. Stops at the first id; max 5 levels.
 */
export function cssSelector(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && parts.length < MAX_LEVELS; e = e.parentElement) {
    const tag = e.tagName.toLowerCase();
    if (e.id && IDENT.test(e.id)) {
      parts.unshift(`${tag}#${e.id}`);
      break;
    }
    const cls = (e.getAttribute("class") ?? "").split(/\s+/).filter((c) => IDENT.test(c)).slice(0, 2);
    parts.unshift(tag + cls.map((c) => `.${c}`).join(""));
  }
  return parts.join(" ");
}

const LANDMARKS = "header,nav,main,aside,footer,form,dialog,[role=banner],[role=navigation],[role=main],[role=complementary],[role=contentinfo],[role=form],[role=search],[role=dialog]";

/** Nearest landmark around `el`: its ARIA role, else its tag (`nav`, `main`, `form`...). */
export function landmarkOf(el: Element): string | undefined {
  const lm = el.closest(LANDMARKS);
  return lm ? (lm.getAttribute("role") ?? lm.tagName.toLowerCase()) : undefined;
}

const CLICKY = /btn|button|card|link|clickable|cta/i;

/**
 * Interactive, or styled to look clickable (computed `cursor: pointer`, or a class naming a button, card or link)
 * on the element or its 5 nearest ancestors: a dead tap on such an element is a broken promise, not a stray tap.
 */
export function looksInteractive(target: Element, interactive: boolean): boolean {
  if (interactive) return true;
  for (let e: Element | null = target, n = 0; e && n < MAX_LEVELS; e = e.parentElement, n++) {
    if (CLICKY.test(e.getAttribute("class") ?? "")) return true;
    if (getComputedStyle(e).cursor === "pointer") return true;
  }
  return false;
}

/**
 * Props lc-worker / lc-signals read from a click: `$click_x`/`$click_y` (page-relative px),
 * `$selector`, `$landmark` (nearest landmark role or tag; `$el_text` rides on the same event), `$el_interactive`, `$looks_interactive`, `$pointer_type` (touch, mouse, pen) (rage/dead-click
 * detection is server-side and copies these onto `$deadclick` / `$rageclick`), plus module extras.
 */
export function clickProps(host: Host, ev: MouseEvent, target: Element, interactive: boolean, cfg: AutocaptureConfig = {}, text?: string): Props {
  const p: Props = { $selector: cssSelector(target), $el_interactive: interactive, $looks_interactive: looksInteractive(target, interactive) };
  // a click from a tap is a PointerEvent with pointerType "touch" (Chrome, Safari 17+, Firefox)
  const pointer = (ev as Partial<PointerEvent>).pointerType;
  if (pointer) p.$pointer_type = pointer;
  const landmark = landmarkOf(target);
  if (landmark) p.$landmark = landmark;
  if (ev.clientX || ev.clientY || ev.detail) {
    p.$click_x = Math.round(ev.clientX + (window.scrollX || 0));
    p.$click_y = Math.round(ev.clientY + (window.scrollY || 0));
  }
  if (cfg.rageClicks !== false && !target.closest(".lc-no-rageclick,[data-lc-no-rageclick]")) Object.assign(p, rageHint(ev, Date.now(), cfg.rageClicks || {}, target));
  const dead = cfg.deadClicks;
  if (!interactive && ev.isTrusted && dead !== false && !(dead?.ignoreSelectors?.length && target.closest(dead.ignoreSelectors.join(",")))) {
    watchDeadClick(host, p.$selector as string, dead?.waitMs, { ...(text ? { $el_text: text } : {}), ...(landmark ? { $landmark: landmark } : {}) });
  }
  for (const f of host.clickExtras) Object.assign(p, f(ev, target));
  return p;
}
