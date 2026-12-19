import { type MediaInfo, type MediaSignal, type mediaTracker, stripQuery } from "./media-track.js";

type Tracker = ReturnType<typeof mediaTracker>;
type Player = "youtube" | "vimeo";

const YT_ORIGINS = ["https://www.youtube.com", "https://www.youtube-nocookie.com"];
const VIMEO_ORIGIN = "https://player.vimeo.com";
const VIMEO_EVENTS = ["play", "pause", "ended", "timeupdate", "seeked"];
const YT_STATE: Record<number, MediaSignal> = { 0: "ended", 1: "play", 2: "pause" };
const VIMEO_SIGNAL: Record<string, MediaSignal> = { play: "play", pause: "pause", ended: "ended", timeupdate: "time", seeked: "seek" };

interface Embed {
  player: Player;
  frame: HTMLIFrameElement;
  info: MediaInfo;
}

/** Which player an iframe is: YouTube only with `enablejsapi=1` (without it the player never answers). */
export function embedPlayer(src: string): Player | null {
  let u: URL;
  try {
    u = new URL(src, location.href);
  } catch {
    return null;
  }
  if (YT_ORIGINS.includes(u.origin) && u.pathname.startsWith("/embed/") && u.searchParams.get("enablejsapi") === "1") return "youtube";
  if (u.origin === VIMEO_ORIGIN && u.pathname.startsWith("/video/")) return "vimeo";
  return null;
}

const parse = (d: unknown): Record<string, unknown> | null => {
  if (typeof d === "object" && d !== null) return d as Record<string, unknown>;
  if (typeof d !== "string" || !d.startsWith("{")) return null;
  try {
    return JSON.parse(d) as Record<string, unknown>;
  } catch {
    return null;
  }
};

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * YouTube and Vimeo embeds (opt-in, `autocapture.media: { iframes: true }`) through their documented postMessage
 * protocols: the page asks each player to report, and only messages from the player's own origin and window are
 * read. The same events as `<video>` are sent with `$media_player: "youtube" | "vimeo"`; `$media_src` is the embed
 * URL without its query. YouTube iframes need `enablejsapi=1` in their src; Vimeo needs nothing.
 */
export function startIframeMedia(track: Tracker, enabled: () => boolean): () => void {
  const embeds = new Map<Window, Embed>();
  const hello = (frame: HTMLIFrameElement): void => {
    const player = embedPlayer(frame.src);
    const win = frame.contentWindow;
    if (!player || !win) return;
    if (!embeds.has(win)) embeds.set(win, { player, frame, info: { type: "video", player, src: stripQuery(frame.src), current: 0 } });
    const origin = new URL(frame.src, location.href).origin;
    if (player === "youtube") win.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), origin);
    else {
      for (const value of VIMEO_EVENTS) win.postMessage({ method: "addEventListener", value }, origin);
      win.postMessage({ method: "getVideoTitle" }, origin);
    }
  };
  const scan = (): void => document.querySelectorAll("iframe").forEach(hello);
  const onLoad = (e: Event): void => {
    if (e.target instanceof HTMLIFrameElement) hello(e.target);
  };
  const onMessage = (e: MessageEvent): void => {
    const em = e.source ? embeds.get(e.source as Window) : undefined;
    if (!em || !enabled() || new URL(em.frame.src, location.href).origin !== e.origin) return;
    const d = parse(e.data);
    if (!d) return;
    if (em.player === "youtube") youtube(em, d, track);
    else vimeo(em, d, track, hello);
  };
  scan();
  document.addEventListener("load", onLoad, true);
  window.addEventListener("message", onMessage);
  return () => {
    document.removeEventListener("load", onLoad, true);
    window.removeEventListener("message", onMessage);
  };
}

/** `infoDelivery` messages carry state changes and the position; a jump of more than 2 s while playing is a seek. */
function youtube(em: Embed, d: Record<string, unknown>, track: Tracker): void {
  if (d.event !== "infoDelivery" || typeof d.info !== "object" || d.info === null) return;
  const info = d.info as Record<string, unknown>;
  const prev = em.info.current;
  const vd = info.videoData as { title?: unknown } | undefined;
  if (typeof vd?.title === "string" && vd.title) em.info.title = vd.title.slice(0, 200);
  const dur = num(info.duration);
  if (dur !== undefined) em.info.duration = dur;
  if (typeof info.muted === "boolean") em.info.muted = info.muted;
  const cur = num(info.currentTime);
  if (cur !== undefined) {
    em.info.current = cur;
    track.signal(em.frame, em.info, Math.abs(cur - prev) > 2 ? "seek" : "time");
  }
  const st = num(info.playerState);
  const sig = st === undefined ? undefined : YT_STATE[st];
  if (sig) track.signal(em.frame, em.info, sig);
}

function vimeo(em: Embed, d: Record<string, unknown>, track: Tracker, hello: (f: HTMLIFrameElement) => void): void {
  if (d.event === "ready") return hello(em.frame);
  if (d.method === "getVideoTitle" && typeof d.value === "string") {
    em.info.title = d.value.slice(0, 200);
    return;
  }
  const sig = typeof d.event === "string" ? VIMEO_SIGNAL[d.event] : undefined;
  if (!sig) return;
  const data = (d.data ?? {}) as Record<string, unknown>;
  em.info.current = num(data.seconds) ?? em.info.current;
  const dur = num(data.duration);
  if (dur !== undefined) em.info.duration = dur;
  track.signal(em.frame, em.info, sig);
}
