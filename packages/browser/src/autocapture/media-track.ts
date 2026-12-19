/** `origin + pathname` of a URL, or "" when it does not parse. */
export function stripQuery(raw: string): string {
  try {
    const u = new URL(raw, location.href);
    return `${u.origin}${u.pathname}`;
  } catch {
    return "";
  }
}

/** What a player reports at a signal: the DOM `<video>`/`<audio>` adapter and the iframe adapters fill it. */
export interface MediaInfo {
  type: "video" | "audio";
  player: "html5" | "youtube" | "vimeo";
  src: string;
  title?: string;
  duration?: number;
  current: number;
  muted?: boolean;
}

export type MediaSignal = "play" | "pause" | "time" | "seek" | "ended";

const MILESTONES = [25, 50, 75, 95] as const;
/** A time step longer than this between two updates is a seek or a stall, not watching. */
const MAX_STEP_S = 2;

interface PlayState {
  src: string;
  played: boolean;
  reached: Set<number>;
  done: boolean;
  last: number | null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

function props(i: MediaInfo): Record<string, unknown> {
  const p: Record<string, unknown> = { $media_type: i.type, $media_player: i.player, $media_src: i.src, $media_current_time_s: round1(i.current) };
  if (i.title) p.$media_title = i.title;
  if (i.duration !== undefined && Number.isFinite(i.duration) && i.duration > 0) {
    p.$media_duration = Math.round(i.duration);
    p.$media_percent = Math.min(100, Math.round((i.current / i.duration) * 100));
  }
  if (i.muted !== undefined) p.$media_muted = i.muted;
  return p;
}

/**
 * One playthrough state machine per player: `$media_play` on the first play (a resume after a pause is not a new
 * play), `$media_pause`, `$media_seek`, `$media_progress` once per milestone and `$media_complete`; a new source or
 * a play after the end starts a new playthrough. Seconds actually played (seeks excluded) add up until `takeWatched()`.
 */
export function mediaTracker(capture: (event: string, props: Record<string, unknown>) => void): {
  signal(key: object, info: MediaInfo, sig: MediaSignal): void;
  takeWatched(): number;
} {
  const states = new WeakMap<object, PlayState>();
  let watched = 0;
  const of = (key: object, src: string): PlayState => {
    let s = states.get(key);
    if (!s || s.src !== src) states.set(key, (s = { src, played: false, reached: new Set(), done: false, last: null }));
    return s;
  };
  const signal = (key: object, info: MediaInfo, sig: MediaSignal): void => {
    if (!info.src) return;
    const s = of(key, info.src);
    if (sig === "play") {
      if (s.done) Object.assign(s, { played: false, reached: new Set(), done: false });
      s.last = info.current;
      if (s.played) return;
      s.played = true;
      capture("$media_play", props(info));
      return;
    }
    if (!s.played || s.done) return;
    if (sig === "time") {
      const step = s.last === null ? 0 : info.current - s.last;
      if (step > 0 && step <= MAX_STEP_S) watched += step;
      s.last = info.current;
      if (info.duration === undefined || !Number.isFinite(info.duration) || info.duration <= 0) return;
      const pct = (info.current / info.duration) * 100;
      for (const m of MILESTONES) {
        if (pct >= m && !s.reached.has(m)) {
          s.reached.add(m);
          capture("$media_progress", { ...props(info), $media_progress: m });
        }
      }
    } else if (sig === "pause") {
      capture("$media_pause", props(info));
    } else if (sig === "seek") {
      s.last = info.current;
      capture("$media_seek", props(info));
    } else {
      s.done = true;
      capture("$media_complete", props(info));
    }
  };
  return {
    signal,
    takeWatched: () => {
      const w = Math.round(watched);
      watched = 0;
      return w;
    },
  };
}
