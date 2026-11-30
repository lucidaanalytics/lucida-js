import { matchOp } from "@lucida-analytics/sdk-core";
import type { FilterOp } from "@lucida-analytics/sdk-core";

/**
 * One recording rule of the project's `replay_trigger_groups` (`GET /v1/config`), the browser SDK's model
 * (sdks/browser/src/replay/groups.ts). On mobile `url_patterns` are regular expressions searched in the screen name.
 */
export interface ReplayTriggerGroup {
  id: string;
  match?: "any" | "all";
  url_patterns?: string[];
  events?: string[];
  event_filters?: Array<{ event: string; properties?: Array<{ key: string; op: string; value?: unknown }> }>;
  flag?: { key: string; variant?: string };
  sample_rate?: number;
  min_duration_ms?: number;
}

/** 32-bit FNV-1a of the UTF-8 bytes (testdata/replay/sampling.json). */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h >>> 0;
}

/** The same session and key always land on the same side. */
export const triggerSampled = (sessionId: string, key: string, rate: number): boolean => fnv1a32(`${sessionId}:${key}`) / 4294967296 < rate;

/** Well-formed groups only (an `id` is required); anything else in the remote list is ignored. */
export function parseTriggerGroups(v: unknown): ReplayTriggerGroup[] {
  if (!Array.isArray(v)) return [];
  return v.filter((g): g is ReplayTriggerGroup => !!g && typeof g === "object" && typeof (g as { id?: unknown }).id === "string" && (g as { id: string }).id !== "");
}

const compile = (patterns: readonly string[] = []): RegExp[] =>
  patterns.flatMap((p) => {
    try {
      return [new RegExp(p)];
    } catch {
      return [];
    }
  });

const hasEvents = (g: ReplayTriggerGroup): boolean => !!g.events?.length || !!g.event_filters?.length;

function eventHit(g: ReplayTriggerGroup, name: string, props: Record<string, unknown>): boolean {
  if (g.events?.includes(name)) return true;
  return !!g.event_filters?.some(
    (f) => f.event === name && (f.properties ?? []).every((p) => matchOp(p.op as FilterOp, props[p.key], Object.hasOwn(props, p.key), p.value, false)),
  );
}

const flagHit = (want: { key: string; variant?: string }, v: unknown): boolean =>
  want.variant === undefined ? v !== undefined && v !== null && v !== false && v !== "false" : v === want.variant;

export interface ReplayTriggers {
  readonly empty: boolean;
  screen(name: string): void;
  event(name: string, props: Record<string, unknown>): void;
  flags(values: Record<string, unknown>): void;
  /** The first group whose conditions hold and that is sampled in, kept for the session; a new session id starts over. */
  decide(sessionId: string): ReplayTriggerGroup | null;
  readonly fired: ReplayTriggerGroup | null;
}

/** Per-session trigger state: conditions latch once seen; groups are OR-ed and combine their conditions by `match`. */
export function createReplayTriggers(groups: readonly ReplayTriggerGroup[]): ReplayTriggers {
  const regexes = groups.map((g) => compile(g.url_patterns));
  const fresh = () => groups.map(() => ({ screen: false, event: false, flag: false }));
  let states = fresh();
  let session: string | null = null;
  let lastScreen: string | null = null;
  let fired: ReplayTriggerGroup | null = null;
  const markScreen = (name: string): void => {
    regexes.forEach((rs, i) => {
      if (rs.some((r) => r.test(name))) states[i]!.screen = true;
    });
  };
  const satisfied = (i: number): boolean => {
    const g = groups[i]!;
    const s = states[i]!;
    const conds: boolean[] = [];
    if (regexes[i]!.length) conds.push(s.screen);
    if (hasEvents(g)) conds.push(s.event);
    if (g.flag) conds.push(s.flag);
    if (!conds.length) return true;
    return g.match === "all" ? conds.every(Boolean) : conds.some(Boolean);
  };
  return {
    empty: groups.length === 0,
    get fired() {
      return fired;
    },
    screen(name) {
      lastScreen = name;
      markScreen(name);
    },
    event(name, props) {
      groups.forEach((g, i) => {
        if (eventHit(g, name, props)) states[i]!.event = true;
      });
    },
    flags(values) {
      groups.forEach((g, i) => {
        if (g.flag && flagHit(g.flag, values[g.flag.key])) states[i]!.flag = true;
      });
    },
    decide(sessionId) {
      if (session !== sessionId) {
        if (session !== null) {
          states = fresh();
          fired = null;
          if (lastScreen !== null) markScreen(lastScreen);
        }
        session = sessionId;
      }
      if (fired === null) {
        const i = groups.findIndex((g, idx) => satisfied(idx) && triggerSampled(sessionId, g.id, g.sample_rate ?? 1));
        fired = i >= 0 ? groups[i]! : null;
      }
      return fired;
    },
  };
}

/**
 * Events seen before the groups load. Replayed into them once they do, when they belong to the session current at that
 * moment; at most `cap`, and collecting stops at the first drain.
 */
export function createEarlyTriggerEvents(cap = 100) {
  let events: Array<{ sid: unknown; name: string; props: Record<string, unknown> }> = [];
  let closed = false;
  return {
    add(name: string, props: Record<string, unknown>): void {
      if (!closed && events.length < cap) events.push({ sid: props.$session_id, name, props });
    },
    drain(into: ReplayTriggers, sessionId: string): void {
      for (const e of events) if (e.sid === undefined || e.sid === sessionId) into.event(e.name, e.props);
      events = [];
      closed = true;
    },
  };
}
