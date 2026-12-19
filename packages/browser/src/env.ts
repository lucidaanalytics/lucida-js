import type { Enrichment } from "@lucida-analytics/sdk-core";
import { CLICK_IDS } from "./clickids.js";
import type { BrowserConfig } from "./types.js";

export const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

function campaignParams(custom: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const q = new URLSearchParams(location.search);
  for (const k of [...UTM_PARAMS, ...CLICK_IDS, ...custom]) {
    const v = q.get(k);
    if (v) out[`$${k}`] = v;
  }
  return out;
}

/** The URL params a page that sets `referralParams: { category }` without `params` gets. */
export const REFERRAL_PARAMS = ["ref", "referral", "via", "aff"];

/** Normalise `referralParams`: off (undefined) by default and for `[]`; an array is the params, an object adds the consent `category` (a CMP category such as Cookie Munch's "referrals"). */
export function referralOptions(o: BrowserConfig["referralParams"]): { params: readonly string[]; category?: string } | undefined {
  if (!o) return undefined;
  const r = Array.isArray(o) ? { params: o } : { params: o.params ?? REFERRAL_PARAMS, ...(o.category ? { category: o.category } : {}) };
  return r.params.length ? r : undefined;
}

/** First non-empty value among the given URL params (capped at 256 chars). */
export function referralCode(params: readonly string[]): string | undefined {
  const q = new URLSearchParams(location.search);
  for (const k of params) {
    const v = q.get(k);
    if (v) return v.slice(0, 256);
  }
  return undefined;
}

/** Signature of the current campaign; a change rotates the session. Click ids are excluded. */
export function campaignKey(): string | undefined {
  const q = new URLSearchParams(location.search);
  const parts = UTM_PARAMS.map((k) => q.get(k) ?? "");
  return parts.some(Boolean) ? parts.join("|") : undefined;
}

function referringDomain(ref: string): string {
  try {
    return ref ? new URL(ref).hostname : "";
  } catch {
    return "";
  }
}

/** The one-time toolbar token must never reach analytics. */
const cleanUrl = (): string => location.href.replace(/([?&])__lc_toolbar=[^&#]*&?/, "$1").replace(/[?&]$/, "");

/** Hash-route mode: `/app` + `#/settings?tab=1` -> `/app#/settings` (the fragment's own query is dropped like the page query). */
export function hashPathname(): string {
  const h = location.hash;
  return h.length > 1 ? location.pathname + h.split("?")[0] : location.pathname;
}

/** Properties for every event; $pageview also gets campaign params (UTM, click ids, your `customCampaignParams`) and $set_once initial_*. */
export function enrich(event: string, props: Record<string, unknown>, customParams: readonly string[] = [], hashRoutes = false): Enrichment {
  const properties: Record<string, unknown> = {
    $current_url: cleanUrl(),
    $host: location.host,
    $pathname: hashRoutes ? hashPathname() : location.pathname,
    $referrer: document.referrer,
    $title: document.title,
    $screen_width: screen.width,
    $screen_height: screen.height,
    $viewport_width: window.innerWidth,
    $viewport_height: window.innerHeight,
    $browser_language: navigator.language,
    $timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
  // iPadOS in desktop mode sends a Mac UA; touch points tell the server it is an iPad.
  if (navigator.maxTouchPoints > 1) properties.$touch_points = navigator.maxTouchPoints;
  // The Google app's in-app browser (Discover, search results) says `GSA/<version>`.
  if (/\bGSA\//.test(navigator.userAgent ?? "")) properties.$gsa = true;
  if (event !== "$pageview") return { properties };
  const campaign = campaignParams(customParams);
  Object.assign(properties, campaign);
  const url = (props.$current_url as string | undefined) ?? location.href;
  const ref = (props.$referrer as string | undefined) ?? document.referrer;
  const $set_once: Record<string, unknown> = {
    $initial_referrer: ref || "$direct",
    $initial_referring_domain: referringDomain(ref) || "$direct",
    $initial_current_url: url,
  };
  for (const [k, v] of Object.entries(campaign)) $set_once[`$initial_${k.slice(1)}`] = v;
  // Custom params also keep the latest value on the person (`$gw`), next to the first-touch `$initial_gw`.
  const $set: Record<string, unknown> = {};
  for (const k of customParams) if (campaign[`$${k}`]) $set[`$${k}`] = campaign[`$${k}`];
  return Object.keys($set).length ? { properties, $set_once, $set } : { properties, $set_once };
}
