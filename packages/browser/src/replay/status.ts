import type { Props } from "@lucida-analytics/sdk-core";
import type { TriggerState } from "./groups.js";

/** What the recorder is doing, stamped on every event as `$recording_status` (replay diagnostics). */
export type RecordingStatus =
  | "disabled"
  | "awaiting_config"
  | "sampled"
  | "excluded"
  | "lazy_loading"
  | "buffering"
  | "active"
  | "paused"
  | "rrweb_error";

export type StartReason =
  | "recording_initialized"
  | "sampling_overridden"
  | "trigger_overridden"
  | "url_trigger_matched"
  | "event_trigger_matched"
  | "linked_flag_matched"
  | "trigger_group_matched"
  | "frustration_detected"
  | "first_sessions_rule";

const ACK_KEY = "lc_replay_ack";
const readAck = (): string[] => {
  try {
    const v = sessionStorage.getItem(ACK_KEY);
    return v ? [v] : [];
  } catch {
    return [];
  }
};

/** Reason shown when a non-recording status has no more specific one, so such an event never carries an empty reason. */
const DEFAULT_REASON: Partial<Record<RecordingStatus, string>> = {
  awaiting_config: "config_pending",
  sampled: "sampling",
  excluded: "url_rule",
  paused: "paused_manually",
  buffering: "trigger_pending",
  disabled: "disabled",
  rrweb_error: "rrweb_error",
};
const REMOTE_EXCLUSIONS = ["never_record_page", "remote_disabled"];

/** Why this page's data is held back or dropped (`$replay_excluded_reason`), undefined while it flows. */
function excludedReason(status: RecordingStatus, disabled: string | undefined, holding: boolean): string | undefined {
  if (status === "excluded") return "url_rule";
  if (status === "sampled") return "sampling";
  if (status === "buffering") return "trigger_pending";
  if (status === "active") return holding ? "minimum_duration" : undefined;
  return status === "disabled" && disabled && REMOTE_EXCLUSIONS.includes(disabled) ? disabled : undefined;
}

/** Mutable diagnostics shared by the loader and the recorder; `props()` is read at event time. */
export function replayStatus() {
  const s = {
    status: "awaiting_config" as RecordingStatus,
    disabledReason: undefined as string | undefined,
    /** While `excluded`: the URL rule that excluded the page (`exclude_urls:<pattern>` or `not_in_include_urls`). */
    excludedBy: undefined as string | undefined,
    startReason: undefined as StartReason | undefined,
    sampleRate: undefined as number | undefined,
    minDurationMs: undefined as number | undefined,
    triggers: undefined as (() => { url: TriggerState; event: TriggerState; flag: TriggerState }) | undefined,
    matchedGroups: undefined as (() => string[]) | undefined,
    /** True while the chunker holds data back for `min_duration_ms`. */
    holding: undefined as (() => boolean) | undefined,
    bufferLength: undefined as (() => number) | undefined,
    flushedBytes: 0,
    /** Session ids the gateway acknowledged a chunk for (this tab's acks survive page loads). */
    confirmed: new Set<string>(readAck()),
    rrwebError: undefined as string | undefined,
    /** rrweb observer errors swallowed while recording (rrweb `errorHandler`). */
    rrwebErrors: 0,
    /** Unsent recording bytes (open chunk plus chunks waiting to be posted). */
    bufferBytes: undefined as (() => number) | undefined,
    /** Upload health of the chunker: chunks/bytes lost and failed POSTs per status. */
    upload: undefined as (() => { droppedChunks: number; droppedBytes: number; errors: Record<string, number> }) | undefined,
    throttled: undefined as (() => number) | undefined,
  };
  return Object.assign(s, {
    /** The gateway accepted a chunk of `sessionId`: every later event (on any page of this tab) says `$has_recording`. */
    ack(sessionId: string): void {
      if (s.confirmed.has(sessionId)) return;
      s.confirmed.add(sessionId);
      try {
        sessionStorage.setItem(ACK_KEY, sessionId); // only reached while recording, i.e. with replay consent
      } catch {
        /* storage blocked: this page only */
      }
    },
    props(sessionId: string): Props {
      const t = s.triggers?.();
      const p: Props = {
        $recording_status: s.status,
        $has_recording: s.confirmed.has(sessionId),
      };
      const reason = s.disabledReason ?? DEFAULT_REASON[s.status];
      if (reason) p.$replay_disabled_reason = reason;
      const why = excludedReason(s.status, s.disabledReason, s.holding?.() ?? false);
      if (why) p.$replay_excluded_reason = why;
      if (s.status === "excluded" && s.excludedBy) p.$recording_excluded_by = s.excludedBy;
      if (s.startReason) p.$session_recording_start_reason = s.startReason;
      if (s.sampleRate !== undefined) p.$replay_sample_rate = s.sampleRate;
      if (s.minDurationMs !== undefined) p.$replay_minimum_duration = s.minDurationMs;
      if (t) {
        p.$replay_url_trigger_status = t.url;
        p.$replay_event_trigger_status = t.event;
        p.$replay_linked_flag_trigger_status = t.flag;
      }
      const m = s.matchedGroups?.();
      if (m?.length) p.$replay_trigger_groups_matched = m;
      if (s.bufferLength) p.$replay_buffer_length = s.bufferLength();
      if (s.flushedBytes) p.$replay_flushed_size = s.flushedBytes;
      if (s.rrwebError) p.$replay_rrweb_error = s.rrwebError;
      if (s.rrwebErrors) p.$replay_rrweb_error_count = s.rrwebErrors;
      const b = s.bufferBytes?.();
      if (b) p.$replay_buffer_size = b;
      const u = s.upload?.();
      if (u?.droppedChunks) {
        p.$replay_dropped_chunks = u.droppedChunks;
        p.$replay_dropped_bytes = u.droppedBytes;
      }
      if (u && Object.keys(u.errors).length) p.$replay_upload_errors = { ...u.errors };
      const th = s.throttled?.();
      if (th) p.$replay_throttled_mutations = th;
      return p;
    },
  });
}

export type ReplayStatus = ReturnType<typeof replayStatus>;
