import { cssSelector } from "../click.js";
import { isStepper } from "../frustration.js";
import type { Ctx } from "./ctx.js";
import type { ResponseWatcher } from "./watcher.js";

const PRESSABLE = "button,a[href],[role=button],input[type=submit]";
const CLICKABLE = `${PRESSABLE},input[type=button],summary,[role=link]`;
const SLOW_MS = 3000;

/** dead_enter, submit_no_response, slow_response, double_submit: everything that waits on the response watcher. */
export function startResponseDetectors(ctx: Ctx, w: ResponseWatcher, on: (kind: string) => boolean): () => void {
  const presses = new WeakMap<Element, number[]>();
  const submits = new WeakMap<Element, number[]>();

  const slow = (el: Element): void => {
    if (!on("slow_response")) return;
    w.watch(el, 30_000, false, (r) => r.ms !== null && r.ms > SLOW_MS && ctx.fire("slow_response", el, { response_ms: r.ms }));
  };

  const onKey = (ev: KeyboardEvent): void => {
    if (!on("dead_enter") || ev.repeat || (ev.key !== "Enter" && ev.key !== " ") || !(ev.target instanceof Element)) return;
    const el = ev.target.closest(PRESSABLE);
    if (!el || isStepper(el)) return;
    const t = Date.now();
    w.watch(el, 1000, true, (r) => {
      if (r.ms !== null) return;
      const list = (presses.get(el) ?? []).filter((x) => t - x <= 5000);
      list.push(t);
      presses.set(el, list);
      if (list.length >= 2) ctx.fire("dead_enter", el, { presses: list.length });
    });
  };

  const onClick = (ev: MouseEvent): void => {
    if (ev.target instanceof Element && !ev.defaultPrevented) {
      const el = ev.target.closest(CLICKABLE);
      if (el && !isStepper(el)) slow(el);
    }
  };

  const onSubmit = (ev: Event): void => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    const t = Date.now();
    if (on("submit_no_response")) {
      w.watch(form, 4000, true, (r) => r.ms === null && ctx.fire("submit_no_response", form, { form: cssSelector(form) }));
    }
    slow(form);
    if (on("double_submit")) {
      const list = (submits.get(form) ?? []).filter((x) => t - x <= 3000);
      list.push(t);
      submits.set(form, list);
      if (list.length >= 2) ctx.fire("double_submit", form, { submits: list.length });
    }
  };

  document.addEventListener("keydown", onKey, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("submit", onSubmit, true);
  return () => {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("submit", onSubmit, true);
  };
}
