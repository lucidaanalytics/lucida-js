import type { ConsentCategory } from "@lucida-analytics/sdk-core";
import { isExtensionPage, rewriteUrl } from "../delivery.js";
import type { Host, Module, SiteAppConfig } from "../types.js";
import { VENDORS, vendorProps, type Forward } from "./vendors.js";

type SiteAppFn = (lucida: unknown, inputs: Record<string, unknown>) => void;
type Registry = Record<string, SiteAppFn | undefined>;

/** Runs fn once the visitor has granted `category` (now, or on a later consent change). */
function whenGranted(host: Host, category: ConsentCategory, fn: () => void): void {
  if (host.core.hasConsent(category)) return fn();
  let done = false;
  host.core.onChange((c) => {
    if (!done && c === "consent" && host.core.hasConsent(category)) {
      done = true;
      fn();
    }
  });
}

/**
 * Site destinations and site apps (LC-INT-99): reads `site_apps` from GET /v1/config and, once each row's consent
 * category is granted, loads its allowlisted vendor tag (GTM, GA4, Meta, LinkedIn, TikTok) or its custom JS from
 * GET /v1/site-app.js. Destinations with `forward_events` get those captured events, without `$` properties.
 * Refused in extension mode (no remote code).
 */
export const siteApps: Module = (host: Host) => {
  if (host.config.extension ?? isExtensionPage()) return host.log("site apps are not loaded in extension mode");
  const { apiHost, nonce, rewritePath } = host.config;
  const forwards: Array<{ events: Set<string>; send: Forward }> = [];
  let stopped = false;
  const add = (src: string, onload?: () => void): void => {
    const s = document.createElement("script");
    s.async = true;
    s.src = src;
    if (nonce) s.setAttribute("nonce", nonce);
    if (onload) s.onload = onload;
    (document.head ?? document.documentElement).appendChild(s);
  };
  const startDestination = (app: SiteAppConfig): void => {
    const vendor = VENDORS[app.template];
    const id = vendor && app.inputs[vendor.key];
    if (!vendor || typeof id !== "string" || !vendor.valid.test(id)) return host.log("site destination refused", app.template);
    const send = vendor.load(id, (src) => add(src));
    const events = app.inputs.forward_events;
    if (send && Array.isArray(events) && events.length) forwards.push({ events: new Set(events.filter((e): e is string => typeof e === "string")), send });
  };
  const startApp = (app: SiteAppConfig): void => {
    let url = `${apiHost}/v1/site-app.js?id=${encodeURIComponent(app.id)}&api_key=${encodeURIComponent(host.apiKey)}`;
    if (rewritePath) url = rewriteUrl(url, [apiHost], rewritePath);
    add(url, () => {
      const fn = (window as unknown as { __lucidaSiteApps?: Registry }).__lucidaSiteApps?.[app.id];
      if (typeof fn !== "function" || stopped) return;
      try {
        fn(host.client, app.inputs);
      } catch (e) {
        host.log("site app failed", app.id, e);
      }
    });
  };

  host.onCapture((e) => {
    if (stopped) return;
    for (const f of forwards) {
      if (!f.events.has(e.event)) continue;
      try {
        f.send(e.event, vendorProps(e.properties));
      } catch (err) {
        host.log("site destination forward failed", err);
      }
    }
  });
  void host.loadConfig().then((cfg) => {
    for (const app of cfg?.site_apps ?? []) {
      whenGranted(host, app.consent_category, () => {
        if (!stopped) (app.kind === "site_app" ? startApp : startDestination)(app);
      });
    }
  });
  return () => {
    stopped = true;
  };
};

export { VENDORS, vendorProps } from "./vendors.js";
export type { Forward } from "./vendors.js";
