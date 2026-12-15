import type { Module, ReplayStartOverride } from "../types.js";
import type { Recorder, RrEvent } from "./recorder.js";
import { excludedBy, lucidaRecords, newUserRule, policyMatches, resolveReplay } from "./config.js";
import { newUserStore } from "./newuser.js";
import { replayStatus } from "./status.js";
import { sampled } from "./groups.js";
import { attachReplayUrl } from "./support.js";
import { inheritConsent, inIframe, shareConsent } from "./iframes.js";

export { excludedBy, resolveReplay, urlAllowed, lucidaRecords, policyMatches } from "./config.js";
export { pagePrivacy, urlRules } from "./urlrules.js";
export { maskSelectors } from "./masktext.js";
export type { MaskSelectors } from "./masktext.js";
export type { PagePrivacy, UrlPrivacyRule } from "./urlrules.js";
export { fnv1a32, sampled, watchGroups } from "./groups.js";
export type { TriggerGroup, TriggerState } from "./groups.js";
export type { RecordingStatus, StartReason } from "./status.js";
export type { AssetCapture } from "./assets.js";
export type { NetworkEntry, NetworkOptions } from "./network.js";
export type { ConsoleEntry } from "./console.js";
export type { CanvasMaskRule, CanvasRegion } from "./canvas.js";
export type { MutationThrottle } from "./throttle.js";
export type { SupportWidgets } from "./support.js";
export type { CanvasCapture, CrossOriginIframes, MaskableInput, ReplayConfig, ReplayOwner, ReplayTrigger, ResolvedReplay } from "./config.js";


/**
 * Session replay module. This file is the small eager loader: it decides whether to record
 * (owner, consent, remote config, sampling) and only then fetches the rrweb recorder chunk.
 * Sampling hashes the session id, so a session is all-in or all-out on every page; with
 * trigger groups each group samples deterministically from the session id instead.
 * Every event carries the recorder state (`$recording_status` and friends) for diagnostics.
 */
export const replay: Module = (host) => {
  const status = replayStatus();
  host.eventExtras.push((sid) => status.props(sid));
  const local = host.config.replay ?? {};
  const off = (why: string): void => {
    status.status = "disabled";
    status.disabledReason = why;
  };
  if (local.enabled === false) return off("disabled_locally");
  const owner = host.config.replayOwner ?? local.owner;
  if (!lucidaRecords(owner)) {
    // An unset owner yields to a Watchtower SDK that is already recording: say so instead of failing silently.
    if (!owner) console.warn("[lucida] replay is off: Watchtower is already recording this page. Set replayOwner: 'lucida' (or 'both') to record with Lucida too.");
    void host.loadConfig(); // the project config (session definition, consent) is not replay's alone: fetch it, consent-gated
    return off("owner_watchtower");
  }
  const nav = navigator as { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return off("data_saver"); // network-quality pause

  let state: "idle" | "starting" | "on" = "idle";
  let rec: Recorder | undefined;
  let gen = 0;
  let userStopped = false; // replay.stop() holds auto-start off until replay.start()
  const startUrl = location.href; // a session that starts on a never-record page is never recorded
  // `$replay_status`: one event per page and decision, so the session's outcome is in the data even after a one-pageview bounce.
  let reported = "";
  const report = (): void => {
    const props = status.props(host.core.sessionId);
    const key = `${props.$recording_status}|${props.$replay_disabled_reason ?? ""}|${props.$replay_excluded_reason ?? ""}`;
    if (key === reported) return;
    reported = key;
    host.client.capture("$replay_status", props);
  };
  let newUserWatch = false;
  const consented = (): boolean => host.core.hasConsent("analytics") && host.core.hasConsent("replay");
  // Cross-origin frames: the page shares its consent with allowed frames; a frame may take it (no second banner).
  const xo = local.crossOriginIframes;
  const unconsent = !xo?.allowedOrigins.length
    ? undefined
    : inIframe()
      ? xo.inheritConsent
        ? inheritConsent(host, xo.allowedOrigins)
        : undefined
      : shareConsent(host, xo.allowedOrigins);

  // First pageview: until the config (and with it the project's consent mode) answers, the landing page
  // records into memory only, everything masked. Nothing leaves the page unless consent and config then
  // say this page records; otherwise it is dropped.
  let prelude: Promise<{ take(): RrEvent[] } | undefined> | undefined;
  let preludeOpen = false;
  const openPrelude = (recorder: Promise<typeof import("./recorder.js")>): void => {
    preludeOpen = true;
    prelude = recorder.then(
      (m) => (preludeOpen ? m.startPrelude() : undefined),
      () => undefined,
    );
  };
  const takePrelude = async (): Promise<RrEvent[]> => {
    const p = prelude;
    preludeOpen = false;
    prelude = undefined;
    return (await p)?.take() ?? [];
  };
  if (host.core.consent.resolving) openPrelude(import("./recorder.js"));

  // Consent not answered yet (geo default resolving) is not a denial.
  const pendingOr = (why: string): void => {
    if (!host.core.consent.resolving) return off(why);
    status.status = "awaiting_config";
    status.disabledReason = "consent_pending";
  };

  /** A manual start (replay.start()) skips sampling and, when asked, triggers; consent, owner, remote kill-switch and never-record pages still apply. */
  const start = async (manual?: ReplayStartOverride, late = false): Promise<void> => {
    if (state !== "idle") return;
    if (!consented()) return pendingOr("no_consent");
    state = "starting";
    status.status = "awaiting_config";
    status.disabledReason = "config_pending";
    const mine = ++gen;
    // Fetch the recorder chunk alongside the config, not after it: the landing page starts recording sooner.
    const recorder = import("./recorder.js");
    recorder.catch(() => undefined); // an unsampled page never awaits it
    if (!prelude) openPrelude(recorder);
    const remote = await host.loadConfig();
    const early = await takePrelude(); // stopped here whatever the config says; sent only if this page records
    const never = policyMatches(remote?.replay_never_record, startUrl) || ((!!manual || late) && policyMatches(remote?.replay_never_record, location.href));
    const resolved = never ? null : resolveReplay(local, remote);
    if (mine !== gen) return void (state = "idle");
    if (!resolved) {
      off(never ? "never_record_page" : "remote_disabled");
      report();
      return void (state = "idle");
    }
    const rule = newUserRule(remote);
    const store = newUserStore(host.core.storage);
    if (rule && !newUserWatch) {
      newUserWatch = true;
      host.onCapture((e) => {
        if (e.event !== rule.event || !consented()) return;
        store.arm(rule.sessions, host.core.sessionId); // storage write only with replay consent
        if (!userStopped) void start(undefined, true); // this session records from now on
      });
    }
    const newUser = store.bypass(host.core.sessionId);
    if (newUser) manual = { ...manual, sampling: true };
    // the first-sessions rule also skips the minimum-duration hold
    const cfg = newUser ? { ...resolved, min_duration_ms: 0, trigger_groups: resolved.trigger_groups.map((g) => ({ ...g, min_duration_ms: 0 })) } : resolved;
    const sid = host.core.sessionId;
    const groups = cfg.trigger_groups.length > 0;
    // deterministic per session id (same answer on every page and in every SDK); groups sample per group instead
    const sampledIn = !!manual?.sampling || groups || sampled(sid, "", cfg.sample_rate);
    status.sampleRate = groups ? undefined : cfg.sample_rate;
    status.minDurationMs = cfg.min_duration_ms;
    if (!sampledIn) {
      status.excludedBy = excludedBy(location.href, cfg.include_urls, cfg.exclude_urls);
      status.status = status.excludedBy ? "excluded" : "sampled"; // an excluded URL is not a sampling miss
      status.disabledReason = undefined;
      report();
      return void (state = "idle");
    }
    status.status = "lazy_loading";
    status.disabledReason = undefined;
    const { startRecorder } = await recorder;
    if (mine !== gen) return void (state = "idle");
    rec = startRecorder(host, cfg, status, manual, early);
    state = "on";
    if (newUser && status.startReason) status.startReason = "first_sessions_rule";
    report();
  };
  const halt = (): void => {
    gen++; // cancels a start in flight
    rec?.stop();
    rec = undefined;
    state = "idle";
  };

  host.replay = {
    start: async (o) => {
      userStopped = false;
      const all = o === true;
      const pick = (k: keyof ReplayStartOverride): boolean => all || (typeof o === "object" && !!o[k]);
      await start({ sampling: o === undefined || pick("sampling"), url_trigger: pick("url_trigger"), event_trigger: pick("event_trigger"), linked_flag: pick("linked_flag") });
    },
    stop: () => {
      userStopped = true;
      halt();
      off("stopped_manually");
    },
    pause: () => rec?.pause(),
    resume: () => rec?.resume(),
    tag: (name) => host.client.capture("$replay_tag", { name, session_id: host.core.sessionId }),
    isRecording: () => state === "on" && !rec?.paused(),
  };

  host.core.onChange((c) => {
    if (c !== "consent") return;
    if (consented()) {
      if (!userStopped) void start(undefined, true); // consent granted mid-page: record this page now
    } else {
      void takePrelude();
      halt();
      pendingOr("no_consent");
    }
  });
  void start();
  const sw = local.supportWidgets;
  const detach = sw?.intercom || sw?.crisp || sw?.chatly ? attachReplayUrl(sw, () => host.client.getReplayUrl(), () => state === "on" && !rec?.paused()) : undefined;
  return () => {
    gen++;
    unconsent?.();
    void takePrelude();
    rec?.stop();
    detach?.();
  };
};
