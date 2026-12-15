import type { Props } from "@lucida-analytics/sdk-core";
import type { Host } from "../../types.js";
import { buildChain } from "../chain.js";
import { cssSelector, landmarkOf } from "../click.js";

export type Detector = (host: Host, emit: Emit) => () => void;
export type Emit = (kind: string, el: Element | null, extra: Props, dedupeKey?: string) => void;

export const DEDUPE_MS = 10_000;
export const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[data-lc-capture]";
const OPT_OUT = ".lc-no-rageclick,[data-lc-no-rageclick],[data-lc-ignore],.lc-no-capture,[data-lc-no-capture]";

export const optedOut = (el: Element | null): boolean => !!el?.closest(OPT_OUT);

/** The masked text `$autocapture` reports for `el`: never input values (buildChain skips form controls). */
export function textOf(el: Element): string | undefined {
  return buildChain(el, true, el.closest(INTERACTIVE) ?? el).find((e) => e.text)?.text;
}

/** Builds the one capture path every detector shares: opt-out, per-kind dedupe (10 s), common props. */
export function makeEmit(host: Host): Emit {
  const last = new Map<string, number>();
  return (kind, el, extra, dedupeKey) => {
    if (optedOut(el)) return;
    const now = Date.now();
    const k = `${kind}|${dedupeKey ?? (el ? cssSelector(el) : "")}`;
    if (now - (last.get(k) ?? -Infinity) < DEDUPE_MS) return;
    last.set(k, now);
    const text = el ? textOf(el) : undefined;
    const landmark = el ? landmarkOf(el) : undefined;
    host.client.capture("$frustration", {
      kind,
      ...(el ? { selector: cssSelector(el) } : {}),
      ...(text ? { el_text: text } : {}),
      ...(landmark ? { landmark } : {}),
      pathname: location.pathname,
      $lc_client_signal: true,
      ...extra,
    });
  };
}

/** Timestamps within `windowMs` of now, after pushing `now`. */
export function slide(list: number[], now: number, windowMs: number): number[] {
  list.push(now);
  while (list.length && now - list[0]! > windowMs) list.shift();
  return list;
}

export const on = (t: EventTarget, type: string, fn: (e: never) => void, opts: AddEventListenerOptions = {}): (() => void) => {
  t.addEventListener(type, fn as EventListener, opts);
  return () => t.removeEventListener(type, fn as EventListener, opts);
};
