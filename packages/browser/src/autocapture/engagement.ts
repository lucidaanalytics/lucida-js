/**
 * Visible time on the current page: counts milliseconds while the tab is visible and stops while it is
 * hidden. `reset()` starts the next page (SPA route). Sent as `$engagement_time_ms` on `$pageleave`.
 */
export function engagementTimer(now: () => number = () => performance.now()): {
  read(): number;
  reset(): void;
  stop(): void;
} {
  const visible = (): boolean => document.visibilityState !== "hidden";
  let acc = 0;
  let since: number | null = visible() ? now() : null;
  const onVis = (): void => {
    if (!visible()) {
      if (since !== null) acc += now() - since;
      since = null;
    } else if (since === null) since = now();
  };
  document.addEventListener("visibilitychange", onVis);
  return {
    read: () => Math.round(acc + (since === null ? 0 : now() - since)),
    reset: () => {
      acc = 0;
      since = visible() ? now() : null;
    },
    stop: () => document.removeEventListener("visibilitychange", onVis),
  };
}

const SESSION_KEY = "lc_session_engaged";

/**
 * Visible time across the pages of one session (`$session_engagement_time_ms`): the earlier pages' total, kept per
 * session id in this tab's sessionStorage (after analytics consent), plus this page's timer. A new session id starts again from 0.
 */
export function sessionEngagement(
  storage: { get(k: string): string | null; set(k: string, v: string): void },
  page: () => number,
): { read(sid: string): number; bank(): void; save(): void } {
  let sid = "";
  let base = 0;
  let pageFrom = 0;
  const stored = (s: string): number => {
    try {
      const v = JSON.parse(storage.get(SESSION_KEY) ?? "") as { sid?: unknown; ms?: unknown };
      return v.sid === s && typeof v.ms === "number" ? v.ms : 0;
    } catch {
      return 0;
    }
  };
  const read = (s: string): number => {
    if (s !== sid) {
      // first read of this page: continue the stored total; a rotation mid-page: count from now
      base = sid ? 0 : stored(s);
      pageFrom = sid ? page() : 0;
      sid = s;
    }
    return base + page() - pageFrom;
  };
  return {
    read,
    // Before the page timer resets for the next SPA route.
    bank: () => {
      if (!sid) return;
      base = read(sid);
      pageFrom = 0;
    },
    save: () => {
      if (sid) storage.set(SESSION_KEY, JSON.stringify({ sid, ms: read(sid) }));
    },
  };
}
