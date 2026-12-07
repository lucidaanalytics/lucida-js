import { uuidv7 } from "@lucida-analytics/sdk-core";
import { LIB, LIB_VERSION } from "./client.js";
import type { Module } from "./types.js";

/** How long after init a CMP's "yes" may stay unapplied before it counts as a mismatch. */
const GRACE_MS = 5000;
export const MISMATCH_EVENT = "$consent_mismatch";

/** Which consent manager on the page reports analytics consent granted (undefined = none, or none says yes). */
export function cmpGranted(w: Record<string, unknown> = window as unknown as Record<string, unknown>): string | undefined {
  const o = (k: string) => w[k] as Record<string, unknown> | undefined;
  const yes = (x: unknown) => !!x && typeof x === "object" && (x as { statistics?: unknown }).statistics === true;
  if (o("CookieMunch")?.hasResponse === true && yes(o("CookieMunch")?.consent)) return "cookiemunch";
  if (o("Cookiebot")?.hasResponse === true && yes(o("Cookiebot")?.consent)) return "cookiebot";
  const ot = w.OnetrustActiveGroups;
  if (typeof ot === "string" && ot.split(",").includes("C0002")) return "onetrust";
  try {
    const os = (o("Osano")?.cm as { getConsent?: () => Record<string, string> } | undefined)?.getConsent?.();
    if (os?.ANALYTICS === "ACCEPT") return "osano";
  } catch {
    /* Osano not ready */
  }
  return undefined;
}

/**
 * Misconfiguration alarm (LC-11): a consent manager on the page says analytics is granted, yet Lucida still has
 * no analytics consent GRACE_MS after init (no bridge wired, or it never ran), so every event is dropped and
 * nobody notices. Sends one anonymous `$consent_mismatch` per page (no distinct id, no session, no URL, no
 * storage; the visitor has consented to statistics) so the project gets a health issue. Never sent when the
 * visitor declined in the CMP, or when Lucida runs disabled.
 */
export const consentMismatch: Module = (host) => {
  if (host.config.disabled) return undefined;
  const t = setTimeout(() => {
    const cmp = cmpGranted();
    const status = host.core.consentStatus();
    if (!cmp || host.core.hasConsent("analytics") || status === "denied") return;
    host.log(`consent: ${cmp} reports analytics consent, but Lucida has none (${status}); events are dropped. Pass the ${cmp} bridge to init().`);
    const ev = {
      uuid: uuidv7(Date.now()),
      event: MISMATCH_EVENT,
      timestamp: new Date().toISOString(),
      properties: { cmp, consent_status: status, $lib: LIB, $lib_version: LIB_VERSION },
    };
    const body = JSON.stringify({ api_key: host.apiKey, batch: [ev], sent_at: new Date().toISOString() });
    void host.fetch(`${host.config.apiHost}/v1/batch`, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(() => {});
  }, GRACE_MS);
  return () => clearTimeout(t);
};
