import type { AutocaptureConfig, Host } from "../types.js";
import { startIframeMedia } from "./media-iframes.js";
import { type MediaSignal, mediaTracker, stripQuery } from "./media-track.js";

const TITLE = "data-lc-media-title";

/** Media URL without query or fragment (signed URLs and tokens stay out of analytics). */
export function mediaSrc(el: HTMLMediaElement): string {
  const raw = el.currentSrc || el.src;
  if (!raw || raw.startsWith("blob:") || raw.startsWith("data:")) return "";
  return stripQuery(raw);
}

const title = (el: HTMLMediaElement): string =>
  (el.getAttribute(TITLE) ?? el.getAttribute("title") ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 200);

const SIGNALS: Record<string, MediaSignal> = { play: "play", pause: "pause", seeked: "seek", timeupdate: "time", ended: "ended" };

/**
 * Video and audio engagement (see `mediaTracker` for the events). Only the element's source URL (no query), duration,
 * position, muted flag, kind and an optional `data-lc-media-title` / `title` / `aria-label` are read.
 * `autocapture.media: false` turns it off; `{ iframes: true }` adds YouTube and Vimeo embeds (`startIframeMedia`).
 * `$pageleave` carries `$media_watched_s`, the seconds played on the page (seeks excluded), when any were.
 */
export function startMediaCapture(host: Host, cfg: AutocaptureConfig, enabled: () => boolean): () => void {
  if (cfg.media === false) return () => {};
  const track = mediaTracker((e, p) => host.client.capture(e, p));
  host.eventExtras.push((_sid, event) => {
    if (event !== "$pageleave") return {};
    const w = track.takeWatched();
    return w > 0 ? { $media_watched_s: w } : {};
  });
  const on = (ev: Event): void => {
    const el = ev.target;
    const sig = SIGNALS[ev.type];
    if (!(el instanceof HTMLMediaElement) || !sig || !enabled()) return;
    // Browsers fire `pause` right before `ended`: that is not a pause.
    if (sig === "pause" && el.ended) return;
    const t = title(el);
    track.signal(
      el,
      {
        type: el instanceof HTMLVideoElement ? "video" : "audio",
        player: "html5",
        src: mediaSrc(el),
        ...(t ? { title: t } : {}),
        duration: el.duration,
        current: el.currentTime,
        muted: el.muted,
      },
      sig,
    );
  };
  // Media events do not bubble; a capturing listener on the document sees every element.
  const types = Object.keys(SIGNALS);
  types.forEach((t) => document.addEventListener(t, on, true));
  const iframes = typeof cfg.media === "object" && cfg.media.iframes ? startIframeMedia(track, enabled) : () => {};
  return () => {
    types.forEach((t) => document.removeEventListener(t, on, true));
    iframes();
  };
}
