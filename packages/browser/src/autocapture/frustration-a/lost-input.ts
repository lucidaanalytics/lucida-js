import { cssSelector } from "../click.js";
import type { Ctx } from "./ctx.js";
import type { ResponseWatcher } from "./watcher.js";

/** lost_input: a form with fields edited since load, never submitted, when the page hides or the route changes. Counts only. */
export function startLostInput(ctx: Ctx, w: ResponseWatcher): () => void {
  const dirty = new Map<HTMLFormElement, Set<Element>>();
  let stopped = false;

  const onEdit = (ev: Event): void => {
    const t = ev.target;
    if (!(t instanceof Element) || !t.matches("input,textarea,select") || t.matches("input[type=hidden]")) return;
    const form = (t as HTMLInputElement).form;
    if (!form) return;
    const set = dirty.get(form) ?? new Set<Element>();
    set.add(t);
    dirty.set(form, set);
  };
  const onSubmit = (ev: Event): void => void (ev.target instanceof HTMLFormElement && dirty.delete(ev.target));

  const flush = (): void => {
    if (stopped) return;
    for (const [form, fields] of dirty) ctx.fire("lost_input", form, { form: cssSelector(form), dirty_fields: fields.size });
    dirty.clear();
  };

  document.addEventListener("input", onEdit, true);
  document.addEventListener("change", onEdit, true);
  document.addEventListener("submit", onSubmit, true);
  ctx.host.onUnload(flush);
  w.onRoute(flush);
  return () => {
    stopped = true;
    document.removeEventListener("input", onEdit, true);
    document.removeEventListener("change", onEdit, true);
    document.removeEventListener("submit", onSubmit, true);
  };
}
