import { on, slide, type Detector } from "./shared.js";

const RELOAD_KEY = "lc_reload_log";
const PARAMS = ["q", "query", "search", "s", "keyword", "term"];

/** 4. Same page reloaded twice within 60 s. The counter lives in sessionStorage, written only with analytics consent. */
export const refreshLoop: Detector = (host, emit) => {
  let live = true;
  const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === "reload")
    host.whenConsented(() => {
      if (!live) return;
      try {
        const now = Date.now();
        const raw = JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? "null") as { p: string; t: number[] } | null;
        const t = slide(raw && raw.p === location.pathname ? raw.t.filter((x) => typeof x === "number") : [], now, 60_000);
        sessionStorage.setItem(RELOAD_KEY, JSON.stringify({ p: location.pathname, t }));
        if (t.length >= 2) emit("refresh_loop", null, { reloads: t.length }, "page");
      } catch {
        /* storage blocked */
      }
    });
  return () => void (live = false);
};

/** 5. Search query param changes 3 times in 2 min on one path with no content link click between. Rides on `$pageview`. */
export const searchLoop: Detector = (host, emit) => {
  let path = location.pathname;
  let last = new URLSearchParams(location.search);
  let hits: number[] = [];
  const check = (): void => {
    const now = new URLSearchParams(location.search);
    if (location.pathname !== path) {
      path = location.pathname;
      hits = [];
    } else {
      for (const p of PARAMS) {
        if (now.has(p) && now.get(p) !== last.get(p)) {
          slide(hits, Date.now(), 120_000);
          if (hits.length >= 3) emit("search_loop", null, { searches: hits.length, param: p }, "page");
          break;
        }
      }
    }
    last = now;
  };
  let live = true;
  host.onCapture((e) => live && e.event === "$pageview" && check());
  const off = on(document, "click", (ev: MouseEvent) => {
    if (ev.target instanceof Element && ev.target.closest("a") && ev.target.closest("main,[role=main]")) hits = [];
  }, { capture: true });
  return () => {
    live = false;
    off();
  };
};

const FIELD = "input,textarea,select,[contenteditable=true]";

/** 6. Four tab switches in 60 s while a form field has focus or was edited. */
export const tabAwayLoop: Detector = (_h, emit) => {
  let edited = false;
  let sw: number[] = [];
  const offs = [on(document, "input", () => void (edited = true), { capture: true })];
  offs.push(on(document, "visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const a = document.activeElement;
    if (!edited && !(a && a.matches(FIELD))) return;
    slide(sw, Date.now(), 60_000);
    if (sw.length >= 4) emit("tab_away_loop", null, { switches: sw.length }, "page");
  }));
  return () => offs.forEach((f) => f());
};

/** 8. Four scroll reversals, each over 300 px (extreme to extreme), within 5 s. */
export const scrollHunt: Detector = (_h, emit) => {
  let ext = window.scrollY || 0;
  let dir = 0;
  let maxY = ext;
  const revs: number[] = [];
  return on(window, "scroll", () => {
    const y = window.scrollY || 0;
    const h = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
    maxY = Math.max(maxY, y);
    const d = y > ext ? 1 : y < ext ? -1 : 0;
    if (d && (!dir || d === dir)) {
      dir = d;
      ext = y;
    } else if (d && Math.abs(y - ext) > 300) {
      slide(revs, Date.now(), 5000);
      dir = d;
      ext = y;
      if (revs.length >= 4) emit("scroll_hunt", null, { reversals: revs.length, max_depth_pct: Math.min(100, Math.round((maxY / h) * 100)) }, "page");
    }
  }, { passive: true });
};

/** 9. Pinch-zoom on a touch device: visualViewport scale above 1.2, once per page. */
export const pinchZoom: Detector = (_h, emit) => {
  const vv = window.visualViewport;
  if (!vv || !("ontouchstart" in window || navigator.maxTouchPoints > 0)) return () => {};
  let done = false;
  return on(vv, "resize", () => {
    if (done || vv.scale <= 1.2) return;
    done = true;
    const el = document.elementFromPoint?.(window.innerWidth / 2, window.innerHeight / 2) ?? null;
    emit("pinch_zoom", el, { scale: Math.round(vv.scale * 100) / 100 }, "page");
  });
};

/** 10. Two orientation changes within 15 s. */
export const rotateLoop: Detector = (_h, emit) => {
  const t: number[] = [];
  const handler = (): void => {
    if (slide(t, Date.now(), 15_000).length >= 2) emit("rotate_loop", null, { rotations: t.length }, "page");
  };
  const o = screen.orientation;
  return o ? on(o, "change", handler) : on(window, "orientationchange", handler);
};
