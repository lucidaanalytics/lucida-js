import { fileURLToPath } from "node:url";
import type { BrowserConfig } from "@lucida-analytics/browser";

export type { BrowserConfig };

/** Plugin options: `plugins: [["@lucida-analytics/docusaurus", { apiKey: "lc_pk_..." }]]`. */
export interface LucidaDocusaurusOptions {
  /** Public project key (`lc_pk_...`). A secret key (`lc_sk_...`) is rejected: the snippet ships to every visitor. */
  apiKey: string;
  /** Capture host (default `https://capture.lucidace.com`); set it for self-hosting or a reverse proxy. */
  apiHost?: string;
  /** Where `lucida.js` is served (the Lucida app host, default `https://lucidace.com`). */
  appHost?: string;
  /** Load the snippet in `docusaurus start` too (default: production builds only). */
  enableInDevelopment?: boolean;
  /** Passed to `init` as-is. `consent` defaults to `{ mode: "opt_in" }`. */
  config?: Omit<BrowserConfig, "apiHost">;
}

/** The slice of Docusaurus' `LoadContext` / `Plugin` the plugin uses. */
export interface DocusaurusPlugin {
  name: string;
  getClientModules(): string[];
  injectHtmlTags(): { headTags: Array<{ tagName: string; attributes?: Record<string, string | boolean>; innerHTML?: string }> };
}

const DEFAULT_APP_HOST = "https://lucidace.com";

/** Checks the options (Docusaurus also calls this before the plugin); throws on a missing or secret key. */
export function validateOptions({ options }: { options: Partial<LucidaDocusaurusOptions> }): LucidaDocusaurusOptions {
  const { apiKey } = options;
  if (typeof apiKey !== "string" || apiKey.trim() === "") throw new Error("@lucida-analytics/docusaurus: `apiKey` is required");
  if (apiKey.startsWith("lc_sk_")) throw new Error("@lucida-analytics/docusaurus: use the public key (lc_pk_...), never a secret key");
  for (const k of ["apiHost", "appHost"] as const) {
    const v = options[k];
    if (v !== undefined && !/^https?:\/\//.test(v)) throw new Error(`@lucida-analytics/docusaurus: \`${k}\` must be an http(s) URL`);
  }
  if (options.config !== undefined && (typeof options.config !== "object" || options.config === null)) {
    throw new Error("@lucida-analytics/docusaurus: `config` must be an object");
  }
  return { ...options, apiKey } as LucidaDocusaurusOptions;
}

/** Inline script: queue `init` and tell the client module whether it owns route pageviews. `<` is escaped so no value closes the tag. */
export function initScript(o: LucidaDocusaurusOptions): string {
  const cfg: BrowserConfig = { consent: { mode: "opt_in" }, ...o.config, ...(o.apiHost ? { apiHost: o.apiHost } : {}) };
  // The SDK's default "history" mode already follows Docusaurus navigation; only `capturePageview: true`
  // (initial page only) leaves route changes to the client module.
  const routePageviews = cfg.capturePageview === true;
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const queue = `window.lucidaQueue=window.lucidaQueue||[];window.lucidaQueue.push(["init",${json(o.apiKey)},${json(cfg)}]);`;
  return `window.__LUCIDA_DOCUSAURUS__=${json({ routePageviews })};${queue}`;
}

/** Docusaurus plugin: injects the Lucida loader into `<head>` and registers the route-change client module. */
export default function lucidaPlugin(_context: unknown, options: Partial<LucidaDocusaurusOptions>): DocusaurusPlugin {
  const o = validateOptions({ options });
  const on = o.enableInDevelopment === true || process.env.NODE_ENV === "production";
  const appHost = (o.appHost ?? DEFAULT_APP_HOST).replace(/\/+$/, "");
  return {
    name: "@lucida-analytics/docusaurus",
    getClientModules: () => (on ? [fileURLToPath(new URL("./client", import.meta.url))] : []),
    injectHtmlTags: () => ({
      headTags: on
        ? [
            { tagName: "script", innerHTML: initScript(o) },
            { tagName: "script", attributes: { async: true, src: `${appHost}/lucida.js` } },
          ]
        : [],
    }),
  };
}
