// Subpath `@lucida-analytics/electron/renderer`: a thin client in the page over the preload bridge (`window.lucida`).
// Identity, consent, the queue and flags all live in the main process; this only forwards calls.
import { autocapture } from "@lucida-analytics/browser/autocapture";
import type { AutocaptureConfig, Host } from "@lucida-analytics/browser";
import type { LucidaBridge } from "./preload.js";
import { BRIDGE_KEY } from "./preload.js";

export interface RendererOptions {
  /** Global name the preload exposed; default `lucida`. */
  key?: string;
  /** DOM autocapture (clicks, changes, submits, copy, links, rage/dead clicks) from the browser SDK. Default off. */
  autocapture?: boolean | AutocaptureConfig;
  /** Send `$screen` with this name on connect. */
  screen?: string;
}

export interface RendererClient extends LucidaBridge {
  isFeatureEnabled(key: string): Promise<boolean>;
  /** Stop autocapture. */
  stop(): void;
}

/**
 * Host shim for the browser autocapture module: events go over the bridge, consent is decided in main (which drops
 * what it may not send), and the page's own pageview tracking stays off (an app window is not a website).
 */
function bridgeHost(b: LucidaBridge, cfg: AutocaptureConfig): Host {
  const host = {
    client: { capture: (event: string, props?: Record<string, unknown>) => void b.capture(event, props) },
    core: { hasConsent: () => true, consent: { resolving: false } },
    config: { autocapture: cfg, capturePageview: false, capturePageleave: false, apiHost: "" },
    apiKey: "",
    log: () => undefined,
    fetch: (() => Promise.reject(new Error("no network in the renderer"))) as typeof fetch,
    loadConfig: () => Promise.resolve(null),
    onUnload: (fn: () => void) => globalThis.addEventListener?.("pagehide", fn),
    whenConsented: (fn: () => void) => fn(),
    onCapture: () => undefined,
    eventExtras: [],
    clickExtras: [],
    flagPersonProps: [],
    categoryGrants: new Map<string, boolean>(),
  };
  return host as unknown as Host;
}

/** Connect to the bridge. Throws when the preload did not expose it (page not in `allowedUrls`, or no preload). */
export function connect(o: RendererOptions = {}): RendererClient {
  const b = (globalThis as Record<string, unknown>)[o.key ?? BRIDGE_KEY] as LucidaBridge | undefined;
  if (!b) throw new Error("@lucida-analytics/electron/renderer: no bridge; call exposeLucida() in the preload and list this page in allowedUrls");
  let stop: (() => void) | undefined;
  if (o.autocapture) {
    const s = autocapture(bridgeHost(b, typeof o.autocapture === "object" ? o.autocapture : {}));
    if (typeof s === "function") stop = s;
  }
  if (o.screen) void b.screen(o.screen);
  return {
    ...b,
    isFeatureEnabled: async (key) => {
      const v = await b.getFlag(key);
      return v !== undefined && v !== false;
    },
    stop: () => {
      stop?.();
      stop = undefined;
    },
  };
}
