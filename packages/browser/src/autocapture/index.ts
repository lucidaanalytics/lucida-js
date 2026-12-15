import type { AutocaptureConfig, Module } from "../types.js";
import { startArticleCapture } from "./article.js";
import { startContentCapture } from "./content.js";
import { startDeadSwipes } from "./dead-swipe.js";
import { startEditCopyCapture } from "./edit-copy.js";
import { startEventCapture, urlMatches } from "./events.js";
import { startFrustrationA } from "./frustration-a/index.js";
import { startFrustrationB } from "./frustration-b/index.js";
import { startLinkCapture } from "./links.js";
import { startMediaCapture } from "./media.js";
import { startPageviews } from "./pageview.js";
import { startSnapshots } from "./snapshot-props.js";

export { attrProps, buildChain, chainToString, MASKED } from "./chain.js";
export { cssSelector, looksInteractive } from "./click.js";
export { swipeDirection } from "./dead-swipe.js";
export { maskCopied } from "./edit-copy.js";
export { isStepper } from "./frustration.js";
export { tag404, DOWNLOAD_EXTENSIONS, SEARCH_PARAMS } from "./links.js";
export { mediaSrc } from "./media.js";
export { readSnapshot, snapshotRules } from "./snapshot-props.js";
export type { SnapshotRule } from "./snapshot-props.js";
export type { ElementInfo, MaskOptions } from "./chain.js";

/**
 * Autocapture module: click/change/submit, contenteditable edits, copy/cut, outbound/download/site-search, media,
 * SPA pageviews, pageleave + scroll depth. `urlIgnorelist` switches all but pageviews off on matching pages.
 */
export const autocapture: Module = (host) => {
  const stops: Array<() => void> = [];
  const ac = host.config.autocapture;
  let remoteOff = false;
  let inputsOff = false;
  if (ac !== false) {
    // The client's live copy (never the page's object): setConfig merges into it, and the remote
    // dead_clicks/rage_clicks switches below write to it.
    const cfg: AutocaptureConfig = typeof ac === "object" ? ac : {};
    const on = (): boolean => !remoteOff && !(cfg.urlIgnorelist?.length && urlMatches(cfg.urlIgnorelist));
    const inputs = (): boolean => !inputsOff;
    stops.push(
      startEventCapture(host, cfg, on, inputs),
      startEditCopyCapture(host, cfg, on, inputs),
      startLinkCapture(host, cfg, on),
      startContentCapture(host, cfg, on),
      startArticleCapture(host, cfg, on),
      startMediaCapture(host, cfg, on),
      startDeadSwipes(host, cfg, on),
      startSnapshots(host),
    );
    // Remote config can switch autocapture off unless the page set it explicitly.
    if (ac === undefined) void host.loadConfig().then((r) => (remoteOff = r?.autocapture === false));
    // Inputs follow the project setting whether or not the page set autocapture explicitly.
    void host.loadConfig().then((r) => {
      inputsOff = r?.autocapture_inputs === false;
      // Remote can only turn the frustration hints off; a local false always stays.
      if (r?.dead_clicks === false) cfg.deadClicks = false;
      if (r?.rage_clicks === false) cfg.rageClicks = false;
      // Client frustration detectors start once the project settings are known (they can only turn kinds off).
      const local = cfg.frustration;
      const remote = r?.frustration_signals;
      if (local === false || remote === false || remoteOff || !on()) return;
      const disabled = new Set([...(local?.disabled ?? []), ...(typeof remote === "object" ? (remote.disabled ?? []) : [])]);
      stops.push(startFrustrationA(host, { disabled }), startFrustrationB(host, { disabled }));
    });
  }
  const pv = host.config.capturePageview ?? "history";
  const pl = host.config.capturePageleave ?? "if_capture_pageview";
  // capturePageleave:true with pageviews off still needs route tracking for the leave events.
  if (pv !== false && pl !== false) stops.push(startPageviews(host, pv));
  else if (pv !== false) stops.push(startPageviews(host, pv, { leave: false }));
  else if (pl === true) stops.push(startPageviews(host, "history", { views: false }));
  return () => stops.forEach((s) => s());
};
