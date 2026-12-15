import type { AutocaptureConfig, Host } from "../types.js";
import { cssSelector, landmarkOf } from "./click.js";
import { DEAD_WAIT_MS, watchQuiet } from "./frustration.js";

export type SwipeDirection = "left" | "right" | "up" | "down";

/** Dominant axis of end - start; screen y grows downwards (same as the iOS / Android / React Native `$dead_swipe`). */
export const swipeDirection = (dx: number, dy: number): SwipeDirection =>
  Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";

/**
 * `$dead_swipe` (mobile SDK event name and props): a one-finger swipe longer than `thresholdPx` after which nothing
 * scrolled, changed or got selected within the dead-click wait. At most `maxPerPage` per page load. Geometry and the
 * start element's selector only, never text.
 */
export function startDeadSwipes(host: Host, cfg: AutocaptureConfig, enabled: () => boolean): () => void {
  const ds = cfg.deadSwipes;
  if (!ds || typeof window === "undefined") return () => {};
  const threshold = ds.thresholdPx ?? 30;
  const max = ds.maxPerPage ?? 10;
  let sent = 0;
  let start: { x: number; y: number; target: Element | null } | undefined;
  const onStart = (e: TouchEvent): void => {
    const t = e.touches.length === 1 ? e.touches[0] : undefined;
    start = t ? { x: t.clientX, y: t.clientY, target: e.target instanceof Element ? e.target : null } : undefined;
  };
  const onEnd = (e: TouchEvent): void => {
    const s = start;
    const t = e.changedTouches[0];
    start = undefined;
    if (!s || !t || sent >= max || !enabled()) return;
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    const distance = Math.hypot(dx, dy);
    if (distance < threshold) return;
    if (s.target?.closest("[data-lc-ignore],.lc-no-capture")) return;
    sent += 1; // counted when armed, so a burst of swipes cannot exceed the cap before the waits end
    watchQuiet(host, ds.waitMs ?? DEAD_WAIT_MS, () =>
      host.client.capture("$dead_swipe", {
        $swipe_direction: swipeDirection(dx, dy),
        $swipe_distance: Math.round(distance),
        ...(s.target ? { $selector: cssSelector(s.target), ...(landmarkOf(s.target) ? { $landmark: landmarkOf(s.target) } : {}) } : {}),
      }),
    );
  };
  const onCancel = (): void => void (start = undefined);
  document.addEventListener("touchstart", onStart, { capture: true, passive: true });
  document.addEventListener("touchend", onEnd, { capture: true, passive: true });
  document.addEventListener("touchcancel", onCancel, { capture: true, passive: true });
  return () => {
    document.removeEventListener("touchstart", onStart, { capture: true });
    document.removeEventListener("touchend", onEnd, { capture: true });
    document.removeEventListener("touchcancel", onCancel, { capture: true });
  };
}
