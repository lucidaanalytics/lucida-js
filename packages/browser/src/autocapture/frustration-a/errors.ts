import { bareUrl, observeFailures } from "../../netfail.js";
import type { Ctx } from "./ctx.js";

const ALERT = "[role=alert],[aria-live=assertive]";
const CLICKABLE = "a,button,[role=button],[role=link],input[type=submit],input[type=button],summary";
const CLICK_WINDOW_MS = 2000;

/** Error element around `node`: an alert / assertive live region, an aria-invalid control's described-by message, or [class*=error]. */
function errorAround(node: Node | null, includeClass: boolean): Element | null {
  const el = node instanceof Element ? node : (node?.parentElement ?? null);
  if (!el) return null;
  const alert = el.closest(ALERT);
  if (alert) return alert;
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.id && [...document.querySelectorAll('[aria-invalid="true"][aria-describedby]')].some((c) => c.getAttribute("aria-describedby")?.split(/\s+/).includes(e!.id))) return e;
  }
  return includeClass ? el.closest("[class*=error]") : null;
}

/** error_shown / click_error (alerts appearing or changing), copy_error, click_request_failed. */
export function startErrorDetectors(ctx: Ctx, on: (kind: string) => boolean): () => void {
  let last: { el: Element; at: number } | undefined;
  const texts = new WeakMap<Element, string>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const failures = on("click_request_failed") ? observeFailures(ctx.host.config.apiHost) : undefined;

  const onClick = (ev: MouseEvent): void => {
    if (!(ev.target instanceof Element)) return;
    const el = ev.target.closest(CLICKABLE) ?? ev.target;
    const at = Date.now();
    last = { el, at };
    if (!failures) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      const f = failures.recent().find((r) => r.at >= at && r.at <= at + CLICK_WINDOW_MS);
      const url = f && bareUrl(f.request_url);
      if (f && url) ctx.fire("click_request_failed", el, { request_url: url, request_method: f.request_method, response_status: f.response_status });
    }, CLICK_WINDOW_MS);
    timers.add(timer);
  };

  const shown = (err: Element): void => {
    const message = ctx.message(err);
    if (!message || texts.get(err) === message) return;
    texts.set(err, message);
    if (last && Date.now() - last.at <= CLICK_WINDOW_MS && on("click_error")) ctx.fire("click_error", last.el, { message });
    else if (on("error_shown")) ctx.fire("error_shown", err, { message });
  };

  const mo = new MutationObserver((records) => {
    const found = new Set<Element>();
    for (const r of records) {
      if (r.type === "attributes") {
        const el = r.target as Element;
        if (el.matches(ALERT)) found.add(el);
        if (el.getAttribute("aria-invalid") === "true") {
          for (const id of (el.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
            const m = id && document.getElementById(id);
            if (m) found.add(m);
          }
        }
        continue;
      }
      if (r.type === "characterData") {
        const e = errorAround(r.target, false);
        if (e) found.add(e);
        continue;
      }
      const e = errorAround(r.target, false);
      if (e) found.add(e);
      for (const n of r.addedNodes) if (n instanceof Element) for (const a of n.matches(ALERT) ? [n] : n.querySelectorAll(ALERT)) found.add(a);
    }
    found.forEach(shown);
  });
  if (on("error_shown") || on("click_error")) {
    mo.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-invalid", "role", "aria-live"] });
  }

  const onCopy = (): void => {
    const sel = getSelection();
    if (!on("copy_error") || !sel || sel.isCollapsed || !sel.rangeCount) return;
    const err = errorAround(sel.getRangeAt(0).commonAncestorContainer, true);
    const message = err && ctx.message(err);
    if (err && message) ctx.fire("copy_error", err, { message });
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("copy", onCopy, true);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("copy", onCopy, true);
    mo.disconnect();
    failures?.stop();
    timers.forEach(clearTimeout);
  };
}
