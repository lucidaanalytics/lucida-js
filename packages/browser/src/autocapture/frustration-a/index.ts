import type { Host } from "../../types.js";
import { makeCtx } from "./ctx.js";
import { startErrorDetectors } from "./errors.js";
import { startFieldDetectors } from "./fields.js";
import { startLostInput } from "./lost-input.js";
import { startResponseDetectors } from "./response.js";
import { startResponseWatcher } from "./watcher.js";

/**
 * Client-detected `$frustration` kinds: dead_enter, submit_no_response, slow_response, double_submit, validation_loop,
 * input_thrash, field_ping_pong, error_shown, click_error, click_request_failed, copy_error, lost_input.
 * Kinds in `opts.disabled` are skipped. Returns a teardown that removes every listener, observer, hook and timer.
 */
export function startFrustrationA(host: Host, opts: { disabled: Set<string> }): () => void {
  const ctx = makeCtx(host);
  const on = (kind: string): boolean => !opts.disabled.has(kind);
  const w = startResponseWatcher(host);
  const stops = [w.stop, startResponseDetectors(ctx, w, on), startFieldDetectors(ctx, on), startErrorDetectors(ctx, on)];
  if (on("lost_input")) stops.push(startLostInput(ctx, w));
  return () => stops.reverse().forEach((s) => s());
}
