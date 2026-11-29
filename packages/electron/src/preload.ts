// Subpath `@lucida-analytics/electron/preload`: run it in the window's preload script (sandbox-safe: no Node API, only
// the contextBridge and ipcRenderer the app passes). The page gets `window.lucida`; every call goes to the main client.
import type { FlagValue, Props } from "@lucida-analytics/sdk-core";
import type { ContextBridgeLike, IpcRendererLike } from "./electron.js";
import { CHANNEL, urlAllowed } from "./protocol.js";
import type { Op, Reply } from "./protocol.js";

export const BRIDGE_KEY = "lucida";

/** What the page sees on `window.lucida` (and what `@lucida-analytics/electron/renderer` wraps). */
export interface LucidaBridge {
  capture(event: string, props?: Props): Promise<void>;
  screen(name: string, props?: Props): Promise<void>;
  identify(id: string, set?: Props, setOnce?: Props): Promise<void>;
  alias(alias: string): Promise<void>;
  reset(): Promise<void>;
  group(type: string, key: string, props?: Props): Promise<void>;
  register(props: Props): Promise<void>;
  optIn(): Promise<void>;
  optOut(): Promise<void>;
  getFlag(key: string): Promise<FlagValue | undefined>;
  getFlagPayload(key: string): Promise<unknown>;
  getFlags(): Promise<Record<string, FlagValue>>;
  distinctId(): Promise<string>;
  flush(): Promise<void>;
}

export interface PreloadOptions {
  contextBridge: ContextBridgeLike;
  ipcRenderer: IpcRendererLike;
  /** Same patterns as the main client's `allowedUrls`: the bridge is not exposed on any other page. */
  allowedUrls: ReadonlyArray<string | RegExp>;
  /** Global name; default `lucida`. */
  key?: string;
  /** The page URL; default `location.href`. */
  url?: string;
}

/** The bridge API over one `call` (the reply's value, undefined on failure); shared with the utility-process client. */
export function makeBridge(call: (op: Op) => Promise<unknown>): LucidaBridge {
  const run = async (op: Op): Promise<void> => void (await call(op));
  return {
    capture: (event, props) => run({ op: "capture", event, ...(props ? { props } : {}) }),
    screen: (name, props) => run({ op: "screen", name, ...(props ? { props } : {}) }),
    identify: (id, set, setOnce) => run({ op: "identify", id, ...(set ? { set } : {}), ...(setOnce ? { setOnce } : {}) }),
    alias: (alias) => run({ op: "alias", alias }),
    reset: () => run({ op: "reset" }),
    group: (type, key, props) => run({ op: "group", type, key, ...(props ? { props } : {}) }),
    register: (props) => run({ op: "register", props }),
    optIn: () => run({ op: "optIn" }),
    optOut: () => run({ op: "optOut" }),
    getFlag: async (key) => (await call({ op: "flag", key })) as FlagValue | undefined,
    getFlagPayload: (key) => call({ op: "payload", key }),
    getFlags: async () => ((await call({ op: "flags" })) as Record<string, FlagValue> | undefined) ?? {},
    distinctId: async () => ((await call({ op: "distinctId" })) as string | undefined) ?? "",
    flush: () => run({ op: "flush" }),
  };
}

/** Unwrap a reply: its value, or undefined with a console warning. */
export function unwrap(r: Reply | undefined): unknown {
  if (!r) {
    console.warn("[lucida] no main-process client: call createClient() from @lucida-analytics/electron/main");
    return undefined;
  }
  if (!r.ok) console.warn("[lucida]", r.error);
  return r.ok ? r.value : undefined;
}

/** The bridge over ipcRenderer.invoke (exported for tests and custom exposure). */
export function bridge(ipc: IpcRendererLike): LucidaBridge {
  return makeBridge((op) =>
    ipc.invoke(CHANNEL, op).then(
      (r) => unwrap(r as Reply | undefined),
      (e: unknown) => unwrap({ ok: false, error: e instanceof Error ? e.message : String(e) }),
    ),
  );
}

/** Expose the bridge when this page's URL is allowed. Returns whether it was exposed. */
export function exposeLucida(o: PreloadOptions): boolean {
  const url = o.url ?? (globalThis as { location?: { href: string } }).location?.href;
  if (!urlAllowed(url, o.allowedUrls)) return false;
  o.contextBridge.exposeInMainWorld(o.key ?? BRIDGE_KEY, bridge(o.ipcRenderer));
  return true;
}
