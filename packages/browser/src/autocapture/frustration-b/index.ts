import type { Host } from "../../types.js";
import { disabledClick, misclickShift, nearMissClick } from "./click-detectors.js";
import { refreshLoop, rotateLoop, pinchZoom, scrollHunt, searchLoop, tabAwayLoop } from "./page-detectors.js";
import { makeEmit, type Detector } from "./shared.js";
import { hoverHunt, modalBounce } from "./ui-detectors.js";

const DETECTORS: Record<string, Detector> = {
  disabled_click: disabledClick,
  near_miss_click: nearMissClick,
  misclick_shift: misclickShift,
  refresh_loop: refreshLoop,
  search_loop: searchLoop,
  tab_away_loop: tabAwayLoop,
  modal_bounce: modalBounce,
  scroll_hunt: scrollHunt,
  pinch_zoom: pinchZoom,
  rotate_loop: rotateLoop,
  hover_hunt: hoverHunt,
};

/** Installs every client-detected frustration detector not in `opts.disabled`; the returned function removes them all. */
export function startFrustrationB(host: Host, opts: { disabled: Set<string> }): () => void {
  const emit = makeEmit(host);
  const stops = Object.entries(DETECTORS).filter(([k]) => !opts.disabled.has(k)).map(([, d]) => d(host, emit));
  return () => stops.forEach((s) => s());
}
