import { AgentConversation, CONSENT_KEY, Core, GatedStorage, flagEventProps, flagResult, interventionHub, offlineTransport } from "@lucida-analytics/sdk-core";
import type { Props, Storage, Transport } from "@lucida-analytics/sdk-core";
import { botAllowed, isBotUserAgent } from "./bot-ua.js";
import { clickIdTracker } from "./clickids.js";
import { captureCspViolations, cspHint } from "./csp.js";
import { isExtensionPage, withRewrite } from "./delivery.js";
import { connectDevtools } from "./devtools-hook.js";
import { withDefaults } from "./defaults.js";
import { applyConsent } from "./consent/record.js";
import { UTM_PARAMS, campaignKey, enrich, referralCode, referralOptions } from "./env.js";
import { exposeGlobal } from "./global.js";
import { noopClient } from "./noop-client.js";
import { sendAnonymous } from "./anon-beacon.js";
import { takeLinker } from "./linker.js";
import { installPolicy } from "./policy.js";
import { defaultUiHost } from "./ui-host.js";
import { DebouncedStorage, WebStorageAdapter, createStorage, keySuffix, purgeStored } from "./storage.js";
import { browserTransport, noopTransport } from "./transport.js";
import type { BrowserConfig, Client, FlagsService, Host, Module, Persistence, RemoteConfig } from "./types.js";
import { followNative } from "./native.js";

export const LIB = "lucida-browser";
export const LIB_VERSION = "0.1.33";
const INTERNAL_KEY = "lc_internal";
/** Longest wait for the geo consent default (consent.geo) before the local mode applies. */
const GEO_WAIT_MS = 3000;
export const DEFAULT_HOST = "https://capture.lucidace.com";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

/** Build a client from the shared core plus the given modules (pass none for the smallest bundle). */
export function createClient(apiKey: string, pageConfig: BrowserConfig = {}, modules: Module[] = []): Client {
  if (typeof window === "undefined" || typeof navigator === "undefined") return noopClient(); // server: nothing to track, nothing to throw
  const config = withDefaults(pageConfig);
  let debugOn = !!config.debug || (typeof location !== "undefined" && /[?&]__(lc|lucida)_debug=(1|true)/.test(location.search));
  const log = (...a: unknown[]): void => {
    if (debugOn) console.debug("[lucida]", ...a);
  };
  const apiHost = (config.apiHost ?? DEFAULT_HOST).replace(/\/+$/, "");
  // One level copied so setConfig can merge nested options (autocapture, ...) in place without touching the caller's objects.
  const live = Object.fromEntries(Object.entries(config).map(([k, v]) => [k, isObj(v) ? { ...v } : v])) as BrowserConfig & { apiHost: string };
  live.apiHost = apiHost;
  // Extension pages (MV3) get no cookies; remote code is refused in snippet.ts.
  const extension = config.extension ?? isExtensionPage();
  // `extensionPersistence` (default localStorage; "memory" keeps a content script out of the host page's storage).
  const mode = (p: Persistence): Persistence => (extension && (p === "cookie" || p === "localStorage+cookie") ? (config.extensionPersistence ?? "localStorage") : p);
  const persistence = mode(config.cookieless === "always" ? "none" : (config.persistence ?? "cookie"));
  const origins = [apiHost, ...(config.flagsApiHost ? [config.flagsApiHost.replace(/\/+$/, "")] : [])];
  const rawFetch = config.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const rewrite = (t: Transport) => withRewrite(t, rawFetch, origins, config.rewritePath);
  const fetchImpl = rewrite(noopTransport).fetch;
  // DNT / GPC only count when the page opted in; consent then starts denied (opt_out mode) and storage stays gated.
  const legacy = config.consent?.respectDnt;
  const gpc = (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  const dnt = ((config.respectDnt ?? legacy) === true && navigator.doNotTrack === "1") || ((config.respectGpc ?? legacy) === true && gpc);
  // Known crawlers and headless browsers send nothing (no storage, no network); `blockBots: false` keeps them.
  const botUa = config.blockBots !== false && typeof navigator !== "undefined" && isBotUserAgent(navigator.userAgent ?? "", config.blockedUserAgents) && !botAllowed(config.allowBotToken);
  const disabled = !!config.disabled || botUa;
  // Always said once (not only in debug): an automated browser that sends nothing otherwise looks broken.
  if (botUa) console.info("[lucida] not sending: automated browser (bot or headless user agent). Pass blockBots: false, or allowBotToken with ?lc_allow_bot=<token>, for synthetic checks.");

  // Default transport persists undeliverable batches (bounded) and replays them when back online.
  let offline: ReturnType<typeof offlineTransport> | undefined;
  let transport: Transport = rewrite(
    config.transport ?? browserTransport(rawFetch, { headers: live.requestHeaders, onError: config.onRequestError, disableBeacon: config.disableBeacon }),
  ).transport;
  if (!config.transport && config.offlineQueue !== false && persistence !== "memory" && persistence !== "none") {
    // Anonymous (cookielessOnReject) batches may be undeliverable too: they stay in memory, never in localStorage.
    const parked = new GatedStorage(new WebStorageAdapter(persistence === "sessionStorage" ? "sessionStorage" : "localStorage"), () => core.hasConsent("analytics"));
    transport = offline = offlineTransport(transport, parked, {
      key: `lc_offline${keySuffix(apiKey)}`,
      isOnline: () => navigator.onLine !== false,
    });
  }

  const linked = disabled ? undefined : takeLinker(config.crossDomains);
  const raw = createStorage(disabled ? "memory" : persistence, apiKey, config.cookie);
  const debounced = (config.storageWriteDelayMs ?? 0) > 0 ? new DebouncedStorage(raw, config.storageWriteDelayMs!) : undefined;
  const sessionBoot = linked?.sessionId ?? config.bootstrap?.sessionId;
  let flagsSvc: FlagsService | undefined; // read at capture time (modules run after the core exists)
  let internal = false;
  let referralSession: string | undefined;
  const categoryGrants: Host["categoryGrants"] = new Map();
  let clickIds: ReturnType<typeof clickIdTracker> | undefined;
  const eventExtras: Host["eventExtras"] = [];
  const core = new Core({
    apiKey,
    apiHost,
    transport: disabled ? noopTransport : transport,
    storage: debounced ?? raw,
    ...(config.consentPersistence && !disabled ? { consentStorage: createStorage(mode(config.consentPersistence), apiKey, config.cookie) } : {}),
    persistProperty: (k) => !live.persistedProperties || live.persistedProperties.includes(k),
    ...(!disabled && persistence !== "memory" && persistence !== "none" ? { sessionStorage: createStorage("sessionStorage", apiKey) } : {}),
    ...(config.deviceIdProvider ? { deviceIdProvider: config.deviceIdProvider } : {}),
    ...(persistence === "none" ? { cookieless: true } : {}),
    library: { name: LIB, version: LIB_VERSION },
    consent: {
      ...(config.cookieless === "on_reject" ? { cookielessOnReject: true } : {}),
      ...config.consent,
      // F6: the project can make consent stricter than the page, so unless the page is already opt_in, hold all storage and sends until the config answers
      ...(!disabled && (config.consent?.geo || config.consent?.mode !== "opt_in") ? { awaitRemote: true } : {}),
      respectDnt: true,
      dnt,
      // page left respectGpc unset: the project's remote `respect_gpc` decides
      ...(gpc && config.respectGpc === undefined && legacy === undefined ? { gpcSignal: true } : {}),
    },
    queue: {
      ...(config.flushAt ? { flushAt: config.flushAt } : {}),
      ...(config.flushIntervalMs ? { flushIntervalMs: config.flushIntervalMs } : {}),
    },
    ...(linked || config.bootstrap?.distinctId ? { bootstrapDistinctId: (linked?.distinctId ?? config.bootstrap?.distinctId) as string } : {}),
    ...(config.bootstrap?.isIdentified && !linked ? { bootstrapIdentified: true } : {}),
    session: { ...config.session, ...(sessionBoot ? { bootstrapId: sessionBoot } : {}) },
    enrich: (event, props) => {
      const e = enrich(event, props, live.customCampaignParams, config.capturePageview === "hash");
      if (event === "$pageview" && config.campaignParamsOn === "session") {
        // Kept as session properties: every later event of the session (SPA routes included) carries them.
        const keys = [...UTM_PARAMS, ...(live.customCampaignParams ?? [])].map((k) => `$${k}`).filter((k) => e.properties?.[k] !== undefined);
        if (keys.length) core.registerForSession(Object.fromEntries(keys.map((k) => [k, e.properties?.[k]])));
      }
      // Proxy coverage: which events came through a custom ingest host.
      if (apiHost !== DEFAULT_HOST) e.properties = { ...e.properties, $lib_custom_api_host: apiHost };
      if (eventExtras.length) {
        const sid = core.sessionId;
        for (const x of eventExtras) e.properties = { ...e.properties, ...x(sid, event) };
      }
      if (event === "$pageview") {
        const sid = core.sessionId;
        if (sid !== referralSession) {
          const rp = referralOptions(config.referralParams);
          // A named CMP category must be granted first; until then the next pageview of the session tries again.
          if (rp && (!rp.category || categoryGrants.get(rp.category) === true)) {
            referralSession = sid; // first pageview of a session only
            const ref = referralCode(rp.params);
            if (ref) {
              e.properties = { ...e.properties, $referral_code: ref };
              e.$set_once = { ...e.$set_once, initial_referral_code: ref };
            }
          }
        }
      }
      const ids = clickIds?.() ?? {};
      const ks = Object.keys(ids);
      if (ks.length) {
        e.properties = { ...e.properties, $click_ids: ids };
        if (event === "$pageview") {
          // first-touch ($initial_*, set once) and last-touch ($last_*) person properties
          e.$set_once = { ...Object.fromEntries(ks.map((k) => [`$initial_${k}`, ids[k]])), ...e.$set_once };
          e.$set = { ...e.$set, ...Object.fromEntries(ks.map((k) => [`$last_${k}`, ids[k]])) };
        }
      }
      if (live.sendFeatureFlags !== false && event !== "$snapshot" && flagsSvc) {
        e.properties = { ...flagEventProps(flagsSvc.all()), ...e.properties };
      }
      return internal ? { ...e, properties: { ...e.properties, $internal: true } } : e;
    },
    campaignKey,
    log,
  });

  // Worker filter (Rust lane) must drop or flag `$internal` events; `$lc_*` is stripped at the gateway so the SDK uses `$internal`.
  internal = core.storage.get(INTERNAL_KEY) === "1";
  if (config.clickIds !== false) clickIds = clickIdTracker(core.storage, config.clickIds?.expiryDays);

  const person = installPolicy(core, live, log);
  if (config.bootstrap?.isIdentified) person.markIdentified();
  const unfollowNative = disabled ? undefined : followNative(core, () => person.markIdentified());
  const noPersons = (what: string): boolean => {
    if (!person.blocksPersonWrites) return false;
    log(`personProfiles=never: ${what} ignored`);
    return true;
  };

  // A denial removes what an earlier grant stored; only the decision itself survives (see the consent docs).
  if (!disabled) {
    core.onChange((c) => {
      if (c !== "consent") return;
      if (!core.hasConsent("replay"))
        try {
          sessionStorage.removeItem("lc_replay_ack");
        } catch {
          /* blocked */
        }
      if (core.hasConsent("analytics") || core.consentStatus() !== "denied") return;
      debounced?.flush();
      purgeStored(raw, apiKey, config.consent?.storageKey || CONSENT_KEY);
    });
  }

  const consentCbs = new Set<() => void>();
  core.onChange((c) => void (c === "consent" && [...consentCbs].forEach((f) => f())));

  const unload: Array<() => void> = [];
  const teardowns: Array<() => void> = [cspHint(log, config.nonce)];
  if (unfollowNative) teardowns.push(unfollowNative);
  // A separate flag store is consent-gated like the core one, and released or dropped with the decision.
  let flagStorage: Storage = core.storage;
  if (config.flagPersistence && !disabled) {
    const gated = new GatedStorage(createStorage(mode(config.flagPersistence), apiKey, config.cookie), () => core.hasConsent("analytics"));
    core.onChange((c) => void (c === "consent" && (core.hasConsent("analytics") ? gated.flushBuffered() : gated.discardBuffered())));
    flagStorage = gated;
  }

  const whenConsented = (fn: () => void): void => {
    if (disabled) return;
    if (core.hasConsent("analytics")) return fn();
    let done = false;
    core.onChange((c) => {
      if (!done && c === "consent" && core.hasConsent("analytics")) {
        done = true;
        fn();
      }
    });
  };

  let cfg: Promise<RemoteConfig | null> | undefined;
  const applyRemote = (r: RemoteConfig): void => {
    core.applyRemote(r);
    if (live.personProfiles === undefined) person.adopt(r.person_profiles); // the project mode is the default
  };
  const host: Host = {
    core,
    client: undefined as unknown as Client, // set below, before modules run
    config: live,
    flagStorage,
    apiKey,
    log,
    fetch: fetchImpl,
    onUnload: (fn) => void unload.push(fn),
    whenConsented,
    onCapture: (fn) => core.onCaptured(fn),
    eventExtras,
    clickExtras: [],
    flagPersonProps: [],
    categoryGrants,
    loadConfig: () =>
      (cfg ??= new Promise<RemoteConfig | null>((resolve) =>
        whenConsented(() => {
          fetchImpl(`${apiHost}/v1/config?api_key=${encodeURIComponent(apiKey)}`)
            .then((r) => (r.ok ? (r.json() as Promise<RemoteConfig>) : null))
            // the session definition (N-ANA-6) applies as soon as the config arrives
            .then((r) => {
              if (r) applyRemote(r);
              return r;
            })
            .then(resolve, () => resolve(null));
        }),
      )),
  };

  let consentSettled: Promise<void> = Promise.resolve(); // flush() waits for the project's consent mode, then sends what it released
  if (core.consent.resolving) {
    // Project consent (F6, geo N-ANA-17): the config is read before consent (one GET carrying only the public key,
    // no cookies) so the project's mode applies before any write; past GEO_WAIT_MS it fails closed (opt_in) and the
    // late answer only adds the session definition. The same response serves loadConfig() later.
    let outage = false; // no usable answer (network error, 5xx): fail closed; a 4xx is an answer without a project mode
    const early = fetchImpl(`${apiHost}/v1/config?api_key=${encodeURIComponent(apiKey)}`, { credentials: "omit" })
      .then((r) => {
        outage = r.status >= 500;
        return r.ok ? (r.json() as Promise<RemoteConfig>) : null;
      })
      .catch(() => ((outage = true), null));
    cfg = early;
    consentSettled = new Promise<void>((done) => {
      const timer = setTimeout(() => {
        // Tagged so "no consent" can be told apart from "config timed out", and reported once so the project sees it.
        core.registerForSession({ $consent_fallback: "config_timeout" });
        core.resolveConsent("opt_in");
        if (!disabled) sendAnonymous(host, "$consent_config_timeout", { wait_ms: GEO_WAIT_MS }, { name: LIB, version: LIB_VERSION });
        done();
      }, GEO_WAIT_MS);
      void early.then((r) => {
        clearTimeout(timer);
        if (r) applyRemote(r);
        else if (outage) core.resolveConsent("opt_in");
        else core.applyRemote({});
        done();
      });
    });
  }

  const interventions = interventionHub(core, { apiHost, apiKey, fetch: fetchImpl, whenConsented, log, disabled });
  teardowns.push(() => interventions.stop());
  const client: Client = {
    get distinctId() {
      return core.distinctId;
    },
    capture: (event, props, o) => {
      const sent = core.capture(event, props, o?.timestamp !== undefined ? { timestamp: o.timestamp } : {});
      if (sent && (o?.sendInstantly || o?.transport)) void core.flush(o.transport === "beacon" ? { beacon: true } : {});
    },
    identify: (id, set, once) => {
      if (noPersons("identify")) return;
      person.markIdentified();
      core.identify(id, set, once);
    },
    alias: (a, o) => {
      if (noPersons("alias")) return;
      person.markIdentified();
      core.alias(a, o);
    },
    reset: (resetDeviceId) => {
      core.reset({ resetDeviceId: !!resetDeviceId, reuseAnonymousId: !!config.reuseAnonymousId });
      person.reset();
    },
    createPersonProfile: () => {
      if (noPersons("createPersonProfile") || person.isProfile) return;
      person.markIdentified();
      core.capture("$set", {}); // carries the $set_once values kept while personless
    },
    setConfig: (p) => {
      const target = live as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(p)) {
        const cur = target[k];
        if (isObj(cur) && isObj(v)) Object.assign(cur, v);
        else target[k] = v;
      }
      if ("debug" in p) debugOn = !!p.debug;
    },
    setPersonProperties: (set, once) => {
      if ((!set && !once) || noPersons("setPersonProperties")) return;
      person.markIdentified();
      core.capture("$set", {}, { ...(set ? { $set: set } : {}), ...(once ? { $set_once: once } : {}) });
    },
    unsetPersonProperties: (keys) => {
      if (!keys.length || noPersons("unsetPersonProperties")) return;
      person.markIdentified();
      core.capture("$set", {}, { $unset: keys });
    },
    getDistinctId: () => core.distinctId,
    getSessionId: () => core.sessionId,
    onSessionId: (cb) => core.onSessionId((id) => cb(id)),
    getProperty: (k) => core.getProperty(k),
    registerForSession: (p) => core.registerForSession(p),
    unregisterForSession: (k) => core.unregisterForSession(k),
    getSessionProperty: (k) => core.getSessionProperty(k),
    getGroups: () => core.groups ?? {},
    resetGroups: () => core.resetGroups(),
    clearConsent: () => core.clearConsent(),
    onEvent: (cb) =>
      core.onCaptured((e) => {
        try {
          cb(e);
        } catch (err) {
          log("onEvent listener threw", err); // a page listener never breaks capture
        }
      }),
    hasOptedOut: () => core.consentStatus() === "denied",
    hasOptedIn: () => core.consentStatus() === "granted",
    onConsent: (cb) => {
      consentCbs.add(cb);
      return () => void consentCbs.delete(cb);
    },
    getReplayUrl: (o) => {
      const base = (config.uiHost ?? defaultUiHost(apiHost)).replace(/\/+$/, "");
      const url = `${base}/replays/${encodeURIComponent(core.sessionId)}`;
      const start = core.sessionStart;
      if (!o?.withTimestamp || start === undefined) return url;
      return `${url}?t=${Math.max(0, Math.round((Date.now() - start) / 1000 - (o.timestampLookBackSeconds ?? 10)))}`;
    },
    debug: (on = true) => void (debugOn = on),
    isBotFiltered: () => botUa,
    featureView: (key, props) => void core.capture("$feature_view", { ...props, $feature_flag: key }, { $set: { [`$feature_view/${key}`]: true } }),
    featureInteraction: (key, props) =>
      void core.capture("$feature_interaction", { ...props, $feature_flag: key }, { $set: { [`$feature_interaction/${key}`]: true } }),
    updateFlags: (f, p, o) => host.flags?.update(f, p, o?.merge ?? true),
    register: (p: Props) => core.register(p),
    registerOnce: (p: Props) => core.registerOnce(p),
    unregister: (k) => core.unregister(k),
    group: (t, k, p) => {
      person.markIdentified();
      core.group(t, k, p);
    },
    // Marketing is its own choice: a plain optIn() never grants it.
    // Writes the same `$consent_updated` record as the banner; a repeat of an already-recorded decision (banner then optIn) logs nothing.
    optIn: (categories = ["analytics", "replay"]) =>
      applyConsent(host, { analytics: categories.includes("analytics"), replay: categories.includes("replay"), marketing: categories.includes("marketing") }, "api", { onlyIfChanged: core.consentStatus() !== "pending" }),
    optOut: () => applyConsent(host, { analytics: false, replay: false, marketing: false }, "api", { onlyIfChanged: core.consentStatus() !== "pending" }),
    optOutInternal: (on = true) => {
      internal = on;
      if (on) core.storage.set(INTERNAL_KEY, "1");
      else core.storage.remove(INTERNAL_KEY);
    },
    get isInternal() {
      return internal;
    },
    setConsent: (u) => core.setConsent(u),
    getConsent: () => core.getConsent(),
    getConsentStatus: (c) => core.getConsentStatus(c),
    consentStatus: () => core.consentStatus(),
    getConsentMode: () => (botUa ? "bot" : core.consentMode()),
    getFlag: (k) => host.flags?.get(k),
    getFlagPayload: (k) => host.flags?.payload(k),
    getFlagResult: (k, o) => host.flags?.result(k, o) ?? flagResult(k, undefined, undefined, "not_found"),
    getLayerParam: <T>(layer: string, param: string, fallback: T) => (host.flags?.layerParam(layer, param) as T | undefined) ?? fallback,
    isFeatureEnabled: (k) => {
      const v = host.flags?.get(k);
      return v !== undefined && v !== false;
    },
    onFlags: (cb) => host.flags?.onChange(cb) ?? (() => {}),
    onIntervention: (cb) => interventions.on(cb),
    reloadFlags: () => host.flags?.reload() ?? Promise.resolve(),
    setFlagBucketKey: (k) => host.flags?.setBucketKey(k),
    getAllFlags: () => host.flags?.all() ?? {},
    overrideFlags: (m, o) => host.flags?.override(m, o),
    setPersonPropertiesForFlags: (p, r) => host.flags?.setPersonProperties(p, r),
    resetPersonPropertiesForFlags: () => host.flags?.resetPersonProperties(),
    setGroupPropertiesForFlags: (p, r) => host.flags?.setGroupProperties(p, r),
    resetGroupPropertiesForFlags: () => host.flags?.resetGroupProperties(),
    setContext: (kind, key, properties) => host.flags?.setContext(kind, key, properties),
    clearContext: (kind) => host.flags?.clearContext(kind),
    guides: {
      showChangelog: () => host.guides?.showChangelog() ?? 0,
      show: (id) => host.guides?.show(id) ?? false,
      reset: (id) => host.guides?.reset(id),
    },
    ai: {
      startConversation: (o) => new AgentConversation((e, p) => client.capture(e, p), o, live.ai?.captureText === true).start(),
    },
    earlyAccess: {
      list: () => host.earlyAccess?.list() ?? Promise.resolve([]),
      optIn: (k) => host.earlyAccess?.optIn(k),
      optOut: (k) => host.earlyAccess?.optOut(k),
    },
    replay: {
      start: (o) => host.replay?.start(o) ?? Promise.resolve(),
      stop: () => host.replay?.stop(),
      pause: () => host.replay?.pause(),
      resume: () => host.replay?.resume(),
      tag: (n) => host.replay?.tag(n),
      isRecording: () => host.replay?.isRecording() ?? false,
    },
    consent: {
      showBanner: (o) => host.consentUi?.showBanner(o) ?? Promise.resolve(null),
      hideBanner: () => host.consentUi?.hideBanner(),
    },
    loadToolbar: (p) => host.toolbar?.load(typeof p === "string" ? p : p.token) ?? Promise.resolve(false),
    activateExperiment: (k) => host.experiments?.activate(k),
    recommendations: (placement, o) =>
      host.recs?.get(placement, o) ?? Promise.resolve({ placement, strategy: "", items: [], shown() {}, clicked() {} }),
    flush: () => consentSettled.then(() => core.flush()),
    shutdown: async () => {
      for (const t of teardowns) t();
      debounced?.flush();
      await core.shutdown();
    },
  };
  host.client = client;

  if (!disabled) {
    const onHide = (): void => {
      for (const fn of unload) fn();
      debounced?.flush();
      void core.flush({ beacon: true });
    };
    window.addEventListener("pagehide", onHide);
    const onVis = (): void => {
      if (document.visibilityState === "hidden") void core.flush({ beacon: true });
    };
    document.addEventListener("visibilitychange", onVis);
    teardowns.push(() => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
    });
    if (offline) {
      const drain = (): void => void offline.drain();
      window.addEventListener("online", drain);
      teardowns.push(() => window.removeEventListener("online", drain));
      whenConsented(drain);
    }
    if (config.captureCspViolations) {
      const o = typeof config.captureCspViolations === "object" ? config.captureCspViolations : {};
      teardowns.push(captureCspViolations((ev, props) => void core.capture(ev, props), o));
    }
    for (const m of modules) {
      const t = m(host);
      if (t) teardowns.push(t);
    }
    flagsSvc = host.flags;
    // A core-only bundle has no module that loads the config; modules that promise "no request" (watchtower owner,
    // disableRemote, inert toolbar) keep the local session options.
    if (!modules.length) void host.loadConfig();
    connectDevtools(host, client, apiHost);
  }
  // Watchtower finds Lucida only through the global, so detecting it turns exposure on unless the page said otherwise.
  exposeGlobal(client, config.exposeGlobal);
  if (config.exposeGlobal === undefined && !disabled) {
    if ((globalThis as { watchtower?: unknown }).watchtower) exposeGlobal(client, true);
    else window.addEventListener("watchtower:ready", () => exposeGlobal(client, true), { once: true });
  }
  log("initialised", { apiHost, consent: core.getConsent() });
  return client;
}
