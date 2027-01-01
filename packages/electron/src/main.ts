// Subpath `@lucida-analytics/electron/main`: the one client of an Electron app. It owns identity, consent, sessions,
// storage, the queue and flags; preload bridges and utility processes only send it calls.
import { Core, createRemoteFlags, flagEventProps, stripReserved } from "@lucida-analytics/sdk-core";
import type { ConsentMode, ConsentState, FlagValue, Props, Transport } from "@lucida-analytics/sdk-core";
import { nodeTransport } from "@lucida-analytics/node";
import { release } from "node:os";
import type { BrowserWindowLike, ElectronMainLike, IpcEventLike, UtilityProcessLike } from "./electron.js";
import { CHANNEL, TAG, parseOp, urlAllowed } from "./protocol.js";
import type { Op, Reply } from "./protocol.js";
import { fileStorage } from "./storage.js";

export const LIB = "lucida-electron";
export const LIB_VERSION = "0.1.0";
const DEFAULT_HOST = "https://capture.lucidace.com";
const VERSION_KEY = "lc_app_version";

export interface ElectronConfig {
  /** `{ app, ipcMain, BrowserWindow }` from "electron". */
  electron: ElectronMainLike;
  apiHost?: string;
  /**
   * Pages whose preload bridge may call the client (checked against the sending frame's URL on every call): a RegExp,
   * or a URL prefix such as `"app://bundle"` or `"https://app.example.com"`. Empty: renderer calls are refused.
   */
  allowedUrls?: ReadonlyArray<string | RegExp>;
  /** Default opt_out, like every Lucida SDK. Use opt_in when your app asks first. */
  consent?: { mode?: ConsentMode; queueBeforeConsent?: boolean };
  /** `$app_installed` / `$app_updated` / `$app_opened` / `$app_backgrounded`. Default true. */
  lifecycleEvents?: boolean;
  fetch?: typeof fetch;
  /** Custom transport (tests, proxies). Default: the @lucida-analytics/node transport (gzip, timeout). */
  transport?: Transport;
  /** Directory for `lucida.json`; default `app.getPath("userData")`. */
  storageDir?: string;
  flushAt?: number;
  flushIntervalMs?: number;
  maxQueueSize?: number;
  /** Fetch flags at startup and after identify/reset/group. Default true. */
  preloadFlags?: boolean;
  /** Attach `$feature/<key>` flag values to every event. Default true. */
  sendFeatureFlags?: boolean;
  debug?: boolean;
}

export interface ElectronClient {
  readonly distinctId: string;
  isOptedOut(): boolean;
  capture(event: string, props?: Props): void;
  /** `$screen` with `$screen_name`. */
  screen(name: string, props?: Props): void;
  identify(id: string, set?: Props, setOnce?: Props): void;
  alias(alias: string): void;
  group(type: string, key: string, props?: Props): void;
  register(props: Props): void;
  reset(): void;
  optIn(): void;
  optOut(): void;
  setConsent(update: Partial<ConsentState>): void;
  /** Cached value; the first read of each value sends one `$feature_flag_called`. */
  getFlag(key: string): FlagValue | undefined;
  isFeatureEnabled(key: string): boolean;
  getFlagPayload(key: string): unknown;
  getFlags(): Record<string, FlagValue>;
  reloadFlags(): Promise<void>;
  /** Let this window's preload bridge call the client (still only from `allowedUrls`). Forgotten when it closes. */
  registerWindow(win: BrowserWindowLike): void;
  /** Serve calls from a utility process (`connectUtility()` inside it) over its parentPort. */
  attachUtilityProcess(child: UtilityProcessLike): void;
  flush(): Promise<void>;
  /** Flushes, writes the storage file and removes the IPC handler. */
  shutdown(): Promise<void>;
}

const OS: Record<string, string> = { darwin: "Mac OS X", win32: "Windows", linux: "Linux" };

/** Run one bridge or utility call against the client. */
export async function dispatch(c: ElectronClient, m: Op, ctx: Props): Promise<Reply> {
  switch (m.op) {
    case "capture": c.capture(m.event, { ...m.props, ...ctx }); break;
    case "screen": c.screen(m.name, { ...m.props, ...ctx }); break;
    case "identify": c.identify(m.id, m.set, m.setOnce); break;
    case "alias": c.alias(m.alias); break;
    case "group": c.group(m.type, m.key, m.props); break;
    case "register": c.register(m.props); break;
    case "reset": c.reset(); break;
    case "optIn": c.optIn(); break;
    case "optOut": c.optOut(); break;
    case "flag": return { ok: true, value: c.getFlag(m.key) };
    case "payload": return { ok: true, value: c.getFlagPayload(m.key) };
    case "flags": return { ok: true, value: c.getFlags() };
    case "distinctId": return { ok: true, value: c.distinctId };
    case "flush": await c.flush(); break;
  }
  return { ok: true };
}

/** Build the client. Call it once, early in the main process (after `app` is importable; no need to await `ready`). */
export function createClient(apiKey: string, config: ElectronConfig): ElectronClient {
  const { app, ipcMain } = config.electron;
  const apiHost = (config.apiHost ?? DEFAULT_HOST).replace(/\/+$/, "");
  const fetchImpl = config.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const log = (...a: unknown[]): void => {
    if (config.debug) console.debug("[lucida]", ...a);
  };
  const storage = fileStorage(config.storageDir ?? app.getPath("userData"));
  const version = app.getVersion();
  const fixed: Props = {
    $app_version: version,
    ...(app.getName ? { $app_name: app.getName() } : {}),
    $os: OS[process.platform] ?? process.platform,
    $os_version: release(),
    ...(process.versions["electron"] ? { $electron_version: process.versions["electron"] } : {}),
    ...(app.getLocale ? { $locale: app.getLocale() } : {}),
  };
  let flagValues = (): Record<string, FlagValue> => ({});
  const core = new Core({
    apiKey,
    apiHost,
    transport: config.transport ?? nodeTransport({ fetch: fetchImpl, timeoutMs: 10_000 }),
    storage,
    library: { name: LIB, version: LIB_VERSION },
    ...(config.consent ? { consent: config.consent } : {}),
    queue: {
      flushAt: config.flushAt ?? 20,
      flushIntervalMs: config.flushIntervalMs ?? 10_000,
      ...(config.maxQueueSize ? { maxQueueSize: config.maxQueueSize } : {}),
    },
    enrich: () => ({ properties: { ...fixed, ...(config.sendFeatureFlags !== false ? flagEventProps(flagValues()) : {}) } }),
    log,
  });
  const flags = createRemoteFlags({ core, fetch: fetchImpl, apiHost, apiKey, appVersion: version });
  flagValues = flags.all;
  core.onChange((c) => {
    if (config.preloadFlags !== false && (c === "identify" || c === "reset" || c === "group" || (c === "consent" && core.hasConsent("analytics")))) void flags.reload();
  });
  if (config.preloadFlags !== false) void flags.reload();

  const windows = new Set<number>();
  const isOn = (v: FlagValue | undefined): boolean => v !== undefined && v !== false;
  const client: ElectronClient = {
    get distinctId() {
      return core.distinctId;
    },
    isOptedOut: () => !core.hasConsent("analytics"),
    capture: (e, p) => void core.capture(e, stripReserved(p)),
    screen: (name, p) => void core.capture("$screen", { ...stripReserved(p), $screen_name: name }),
    identify: (id, set, setOnce) => core.identify(id, set && stripReserved(set), setOnce && stripReserved(setOnce)),
    alias: (a) => core.alias(a),
    group: (t, k, p) => core.group(t, k, p && stripReserved(p)),
    register: (p) => core.register(stripReserved(p)),
    reset: () => core.reset(),
    optIn: () => core.optIn(),
    optOut: () => core.optOut(),
    setConsent: (u) => core.setConsent(u),
    getFlag: (k) => flags.get(k),
    isFeatureEnabled: (k) => isOn(flags.get(k)),
    getFlagPayload: (k) => flags.payload(k),
    getFlags: () => flags.all(),
    reloadFlags: () => flags.reload(),
    registerWindow(win) {
      const id = win.webContents.id;
      windows.add(id);
      win.webContents.once("destroyed", () => windows.delete(id));
    },
    attachUtilityProcess(child) {
      child.on("message", (msg) => {
        const r = msg as Record<string, unknown> | null;
        if (!r || typeof r !== "object" || r[TAG] !== 1) return; // not ours: the app's own messages
        const op = parseOp(r);
        const id = r["id"];
        const done = (reply: Reply): void => child.postMessage({ [TAG]: 1, id, reply });
        if (!op) return done({ ok: false, error: "bad call" });
        void dispatch(client, op, { $process_type: "utility" }).then(done, (e: unknown) => done({ ok: false, error: String(e) }));
      });
    },
    flush: () => core.flush(),
    async shutdown() {
      ipcMain.removeHandler(CHANNEL);
      await core.shutdown();
      storage.flushSync();
    },
  };

  const allowed = config.allowedUrls ?? [];
  ipcMain.handle(CHANNEL, (event: IpcEventLike, msg: unknown) => {
    // A call counts only from a registered window, from a frame whose URL is allowed (a navigated or embedded page is not).
    if (!windows.has(event.sender.id) || !urlAllowed(event.senderFrame?.url, allowed)) return { ok: false, error: "not allowed" } satisfies Reply;
    const op = parseOp(msg);
    if (!op) return { ok: false, error: "bad call" } satisfies Reply;
    return dispatch(client, op, { $process_type: "renderer" });
  });

  if (config.lifecycleEvents !== false) lifecycle(client, core, config.electron, version);
  app.on("before-quit", () => {
    void core.flush();
    storage.flushSync();
  });
  return client;
}

/** `$app_installed` / `$app_updated` from the stored version, `$app_opened` now and on refocus, `$app_backgrounded` when no window is focused. */
function lifecycle(client: ElectronClient, core: Core, e: ElectronMainLike, version: string): void {
  const prev = core.storage.get(VERSION_KEY);
  if (prev === null) client.capture("$app_installed", { $app_version: version });
  else if (prev !== version) client.capture("$app_updated", { $app_version: version, $previous_app_version: prev });
  core.storage.set(VERSION_KEY, version);
  client.capture("$app_opened", { from_background: false });
  let background = false;
  e.app.on("browser-window-blur", () => {
    // Focus moving between two of the app's windows blurs one before focusing the other: decide on the next tick.
    setTimeout(() => {
      if (background || e.BrowserWindow?.getFocusedWindow()) return;
      background = true;
      client.capture("$app_backgrounded");
      void core.flush();
    }, 0);
  });
  e.app.on("browser-window-focus", () => {
    if (!background) return;
    background = false;
    client.capture("$app_opened", { from_background: true });
  });
}
