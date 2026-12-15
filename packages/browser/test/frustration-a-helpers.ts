import { vi } from "vitest";
import type { Host } from "../src/index.js";
import { startFrustrationA } from "../src/autocapture/frustration-a/index.js";

/** Starts only `kind` (all others disabled) on a fresh body; returns the capture mock and teardown. */
export function setup(kind: string, html = "") {
  vi.useFakeTimers();
  document.body.innerHTML = html;
  const capture = vi.fn();
  const unload: Array<() => void> = [];
  const host = { client: { capture }, config: { apiHost: "https://api.lucida.test" }, onUnload: (f: () => void) => unload.push(f) } as unknown as Host;
  const all = ["dead_enter", "submit_no_response", "slow_response", "double_submit", "validation_loop", "input_thrash", "field_ping_pong", "error_shown", "click_error", "click_request_failed", "copy_error", "lost_input"];
  const stop = startFrustrationA(host, { disabled: new Set(all.filter((k) => k !== kind)) });
  return { capture, stop, unload: () => unload.forEach((f) => f()) };
}
export const props = (capture: ReturnType<typeof vi.fn>, kind: string) => capture.mock.calls.map((c) => c[1]).filter((p) => p.kind === kind);
export const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
