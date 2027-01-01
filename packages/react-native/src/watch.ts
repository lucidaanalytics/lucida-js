import type { Core, Props, Storage, WireEvent } from "@lucida-analytics/sdk-core";

/** What `LucidaWatch` / lucida-wear send: `{ lucida_event: <wire event JSON> }`, or that JSON itself. */
export type WatchMessage = string | Record<string, unknown>;

/** `NativeModules.LucidaWatch` (iOS: WCSession, Android: Wearable Data Layer). */
export interface NativeWatchModule {
  /** Events queued natively, once there is at least one; null when a newer call took over. Kept until acked. */
  nextWatchEvents(): Promise<string[] | null>;
  /** Delete these from the native queue. Optional: an older native build (JS updated over the air) has none. */
  ackWatchEvents?(events: string[]): void;
  pushWatchContext(analytics: boolean, distinctId: string | null): void;
}

export const WATCH_GATE_KEY = "lc_watch_gate";
const GATE_CAP = 50;

/** The decision and id a paired watch inherits; send it as the application context after consent, identify and reset. */
export function watchContext(analytics: boolean, distinctId: string): { lucida: { analytics: boolean; distinct_id?: string } } {
  return { lucida: analytics ? { analytics, distinct_id: distinctId } : { analytics } };
}

interface GateState {
  /** `[from]` or `[from, to]` in epoch ms. */
  off: number[][];
  retired: string[];
}

/**
 * Decides which relayed events may still be forwarded: none timed while analytics consent was revoked (the watch may
 * not have heard of it yet), none under an id that `reset()` retired. `storage` is the ungated one: a revocation is a
 * consent record, like `lc_consent`.
 */
export function watchGate(core: Core, storage: Storage) {
  let s: GateState = { off: [], retired: [] };
  try {
    s = { ...s, ...(JSON.parse(storage.get(WATCH_GATE_KEY) ?? "{}") as Partial<GateState>) };
  } catch {
    /* corrupt: start over */
  }
  const save = (): void => storage.set(WATCH_GATE_KEY, JSON.stringify(s));
  let was = core.hasConsent("analytics");
  core.onChange((c) => {
    const granted = core.hasConsent("analytics");
    if (c !== "consent" || granted === was) return;
    was = granted;
    const last = s.off[s.off.length - 1];
    if (!granted) s.off.push([Date.now()]);
    else if (last?.length === 1) last.push(Date.now());
    else return;
    // Merging the two oldest only ever drops more.
    if (s.off.length > GATE_CAP) s.off.splice(0, 2, [s.off[0]![0]!, s.off[1]!.at(-1)!]);
    save();
  });
  return {
    /** Call before `reset()` with the ids of the user who is leaving. Nothing is stored before a first consent. */
    retire(ids: string[]): void {
      s.retired = [...s.retired.filter((id) => !ids.includes(id)), ...new Set(ids)].slice(-GATE_CAP);
      if (core.hasConsent("analytics") || storage.get(WATCH_GATE_KEY) !== null) save();
    },
    allows(e: WireEvent): boolean {
      if (e.distinct_id !== core.distinctId && s.retired.includes(e.distinct_id!)) return false;
      if (!s.off.length) return true;
      const t = Date.parse(e.timestamp);
      return !Number.isNaN(t) && !s.off.some(([from, to]) => t >= from! && (to === undefined || t < to));
    },
  };
}

function superProps(core: Core): Props {
  try {
    return JSON.parse(core.storage.get("lc_props") ?? "{}") as Props;
  } catch {
    return {};
  }
}

/**
 * Queues an event captured on a paired watch, keeping its uuid, time, id and session (the phone's session is not touched).
 * The phone's super properties, groups and `$consent` are added. Dropped without analytics consent or when the gate
 * refuses it; false also for anything that is not a relayed event.
 */
export function relayWatchEvent(
  core: Core,
  message: WatchMessage,
  gate: ReturnType<typeof watchGate>,
  policy: (e: WireEvent) => WireEvent | null,
): boolean {
  if (!core.hasConsent("analytics")) return false;
  const json = typeof message === "string" ? message : message["lucida_event"];
  if (typeof json !== "string") return false;
  let e: WireEvent;
  try {
    e = JSON.parse(json) as WireEvent;
  } catch {
    return false;
  }
  if (![e?.uuid, e?.event, e?.distinct_id, e?.timestamp].every((v) => typeof v === "string" && v) || !gate.allows(e)) return false;
  // The queue does not run the Core filter: apply beforeSend / person mode here.
  const out = policy({
    ...e,
    properties: {
      ...superProps(core),
      ...e.properties,
      $device_id: core.deviceId,
      // As Core.capture: stamped once there is an explicit decision.
      ...(core.consent.status() !== "pending" ? { $consent: core.consent.get() } : {}),
    },
    ...(core.groups ? { $groups: core.groups } : {}),
  });
  if (!out) return false;
  core.queue.enqueue(out);
  return true;
}

/** Keeps the watch told of consent and distinct_id, and relays what the native side queued, also while JS was not running. */
export function attachWatch(core: Core, native: NativeWatchModule, relay: (json: string) => void, log: (...a: unknown[]) => void): void {
  const push = (): void => {
    const analytics = core.hasConsent("analytics");
    native.pushWatchContext(analytics, analytics ? core.distinctId : null);
  };
  core.onChange((c) => {
    if (c !== "group") push();
  });
  push();
  void (async () => {
    for (let batch = await native.nextWatchEvents(); batch; batch = await native.nextWatchEvents()) {
      batch.forEach(relay);
      await core.flush(); // delivered or parked offline before the native copy goes
      native.ackWatchEvents?.(batch);
    }
  })().catch((e: unknown) => log("watch relay stopped", e));
}
