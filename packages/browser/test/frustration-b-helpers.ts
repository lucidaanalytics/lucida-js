import { vi } from "vitest";
import type { Host } from "../src/types.js";
import { startFrustrationB } from "../src/autocapture/frustration-b/index.js";

export function setup(only: string) {
  const capture = vi.fn();
  const cbs: Array<(e: { event: string }) => void> = [];
  const host = { client: { capture }, onCapture: (f: (e: { event: string }) => void) => cbs.push(f), whenConsented: (f: () => void) => f(), onUnload: () => {} } as unknown as Host;
  const all = ["disabled_click", "near_miss_click", "misclick_shift", "refresh_loop", "search_loop", "tab_away_loop", "modal_bounce", "scroll_hunt", "pinch_zoom", "rotate_loop", "hover_hunt"];
  const stop = startFrustrationB(host, { disabled: new Set(all.filter((k) => k !== only)) });
  return { capture, stop, pageview: () => cbs.forEach((f) => f({ event: "$pageview" })), props: () => capture.mock.calls.map((c) => c[1] as Record<string, unknown>) };
}

export const click = (el: Element, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }));
export const rect = (el: Element, r: Partial<DOMRect>) => (el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect);
