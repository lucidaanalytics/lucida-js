import { cssSelector } from "../click.js";
import type { Ctx } from "./ctx.js";

const FIELD = "input,textarea,select";
const THRASH_MS = 60_000;
const PING_MS = 10_000;

const asField = (t: EventTarget | null): HTMLInputElement | null =>
  t instanceof Element && t.matches(FIELD) && !t.matches("input[type=password],input[type=hidden]") ? (t as HTMLInputElement) : null;

interface Thrash {
  len: number;
  delFrom: number;
  lastDel: number;
  cleared: boolean;
  cycles: number[];
}

/** validation_loop, input_thrash, field_ping_pong. Only value lengths are read, never the value itself. */
export function startFieldDetectors(ctx: Ctx, on: (kind: string) => boolean): () => void {
  const invalids = new WeakMap<Element, number>();
  const bump = (el: Element): void => {
    const n = (invalids.get(el) ?? 0) + 1;
    invalids.set(el, n);
    if (n >= 3) ctx.fire("validation_loop", el, { field: cssSelector(el), invalid_count: n });
  };
  const onInvalid = (ev: Event): void => void (ev.target instanceof Element && bump(ev.target));
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target as Element;
      if (el.getAttribute("aria-invalid") === "true" && r.oldValue !== "true") bump(el);
    }
  });
  if (on("validation_loop")) {
    document.addEventListener("invalid", onInvalid, true);
    mo.observe(document, { subtree: true, attributes: true, attributeFilter: ["aria-invalid"], attributeOldValue: true });
  }

  const thrash = new WeakMap<Element, Thrash>();
  let pair: [Element, Element] | undefined;
  let switches: number[] = [];
  let prevFocus: Element | undefined;

  const onInput = (ev: Event): void => {
    pair = undefined;
    switches = [];
    const el = asField(ev.target);
    if (!el || !on("input_thrash") || ctx.optedOut(el)) return;
    const now = Date.now();
    const len = el.value.length;
    const s = thrash.get(el) ?? { len: 0, delFrom: 0, lastDel: 0, cleared: false, cycles: [] };
    thrash.set(el, s);
    if (len < s.len) {
      if (now - s.lastDel > 1000) s.delFrom = s.len;
      s.lastDel = now;
      if (len === 0 || s.delFrom - len >= 10) s.cleared = true;
    } else if (len > s.len && s.cleared) {
      s.cleared = false;
      s.cycles = s.cycles.filter((t) => now - t <= THRASH_MS);
      s.cycles.push(now);
      if (s.cycles.length >= 3) ctx.fire("input_thrash", el, { field: cssSelector(el), cycles: s.cycles.length });
    }
    s.len = len;
  };

  const onFocus = (ev: FocusEvent): void => {
    const el = asField(ev.target);
    if (!el || !on("field_ping_pong")) return;
    const prev = prevFocus;
    prevFocus = el;
    if (!prev || prev === el) return;
    const now = Date.now();
    if (!pair || !pair.includes(prev) || !pair.includes(el)) (pair = [prev, el]), (switches = []);
    switches = switches.filter((t) => now - t <= PING_MS);
    switches.push(now);
    if (switches.length >= 4) ctx.fire("field_ping_pong", pair[0], { fields: [cssSelector(pair[0]), cssSelector(pair[1])] });
  };

  document.addEventListener("input", onInput, true);
  document.addEventListener("focusin", onFocus, true);
  return () => {
    document.removeEventListener("invalid", onInvalid, true);
    document.removeEventListener("input", onInput, true);
    document.removeEventListener("focusin", onFocus, true);
    mo.disconnect();
  };
}
