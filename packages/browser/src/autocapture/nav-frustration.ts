import type { Host } from "../types.js";

const KEEP = 5;
const REPEAT_AT = 3;
const BACKTRACK_MS = 5000; // same defaults as lc-signals

interface Step {
  from: string;
  to: string;
  t: number;
}

/**
 * Client hints for navigation frustration (lc-signals stays authoritative). Feed it every route change (pathnames
 * only, no query): the same path reached 3 times sends `$repeated_navigation_hint`; A -> B -> A within 5 s of leaving A
 * sends `$rapid_backtrack_hint`. Both carry `$frustration_paths` (the last up to 5 `{from, to}` transitions) and
 * `$frustration_from` / `$frustration_to` for the triggering one.
 * shortcut: the backtrack window starts when A is left, not when A was entered; a form-submit reset is left to the server.
 */
export function navFrustration(host: Host, now: () => number = Date.now): (from: string, to: string) => void {
  const steps: Step[] = [];
  const reached = new Map<string, number>();
  return (from, to) => {
    const t = now();
    const prev = steps[steps.length - 1];
    steps.push({ from, to, t });
    if (steps.length > KEEP) steps.shift();
    const n = (reached.get(to) ?? 0) + 1;
    reached.set(to, n);
    const props = { $frustration_paths: steps.map(({ from: f, to: u }) => ({ from: f, to: u })), $frustration_from: from, $frustration_to: to };
    if (prev && prev.from === to && prev.to === from && t - prev.t <= BACKTRACK_MS) host.client.capture("$rapid_backtrack_hint", props);
    if (n === REPEAT_AT) host.client.capture("$repeated_navigation_hint", props);
  };
}
