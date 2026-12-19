import type { Props, WireEvent } from "@lucida-analytics/sdk-core";
import type { CookieOptions } from "./storage.js";

/**
 * Where SDK state lives. "cookie" (default), "localStorage", "sessionStorage" (gone when the tab closes),
 * "localStorage+cookie" (identity in a cookie and localStorage, everything else in localStorage), "memory"
 * (this page only) and "none" (cookie-free: no storage writes at all, no distinct_id until identify() so the
 * gateway derives its daily cookieless id, and no offline queue).
 */
export type Persistence = "cookie" | "localStorage" | "sessionStorage" | "localStorage+cookie" | "memory" | "none";

/** Modules the classic script (`lucida.js`) can load from `assetHost` (see the SDK pinning help page). */
export type LazyModuleName = "replay" | "heatmaps" | "forms" | "toolbar" | "guides" | "inspector" | "experiments" | "early-access" | "consent" | "site-apps";

export interface StorageConfig {
  persistence?: Persistence;
  /** Cookie attributes for "cookie" and "localStorage+cookie". */
  cookie?: CookieOptions;
  /**
   * "always" is `persistence: "none"`. "on_reject" is `consent.cookielessOnReject`: after a decline keep counting
   * anonymously, with nothing stored. Both need cookieless mode on in the project.
   */
  cookieless?: "always" | "on_reject";
  /** Only these super properties (`register` / `registerOnce`) are persisted; the rest last for this page. Default: all. */
  persistedProperties?: string[];
  /** Coalesce storage writes for this long (ms); reads see them at once, page hide writes them out. Default 0 (write through). */
  storageWriteDelayMs?: number;
  /** Separate store for the flag cache and persisted flag overrides (e.g. keep big payloads out of cookies). Default: `persistence`. */
  flagPersistence?: Persistence;
  /** Store for the consent decision itself (e.g. "cookie" so the server can read it). Default: `persistence`. */
  consentPersistence?: Persistence;
}

export interface DeliveryConfig {
  /** Where the SDK's versioned static files (`/static/v<version>/...`) are served: an absolute URL or a path on this site (`/dashboard/lucida`, resolved against the page URL). Default `apiHost`. */
  assetHost?: string;
  /** Classic script only: modules to load from `assetHost` before the client starts. Refused in extension mode. */
  modules?: LazyModuleName[];
  /**
   * Classic script only: follow Cookie Munch. Forces `consent.mode: "opt_in"`; nothing is sent or stored until
   * `CookieMunch` has an answer with the category granted (default `statistics`), then optIn; a revoke is optOut.
   * Also set by `<script data-consent="cookiemunch" data-category="...">`. With `createClient`, pass `cookieMunchBridge()` instead.
   */
  cookieMunch?: boolean | { category?: string };
  /** Rewrite the path of every request to `apiHost` / `flagsApiHost` (e.g. `/v1/batch` -> `/a/e`) for proxies that rename routes. */
  rewritePath?: (path: string) => string;
  /** CSP nonce put on every `<style>` the SDK injects (guides, experiment anti-flicker veil). */
  nonce?: string;
  /**
   * Browser-extension (Manifest V3) mode: no cookies (localStorage instead), no remote code (`modules` refused).
   * Default: on when the page runs on a `chrome-extension:`, `moz-extension:` or `safari-web-extension:` URL.
   */
  extension?: boolean;
  /**
   * Extension mode only: where state lives instead of cookies. "localStorage" (default) is the extension's own origin
   * on a popup, options or side-panel page; use "memory" in a content script so nothing is written to the host page's storage.
   */
  extensionPersistence?: Persistence;
  /**
   * `$csp_violation` events from the page's `securitypolicyviolation` events (default off): directive, blocked URL and
   * source file as origin + path, line and disposition. `{ maxPerPage }` caps the volume (default 20).
   */
  captureCspViolations?: boolean | { maxPerPage?: number };
}

export interface InitConfig {
  /** Pin the SDK defaults of a release date (`"2026-11-29"`): newer default changes do not apply until you move the date. */
  defaults?: string;
  /** Supplies the stable `$device_id` when none is stored (receives the anonymous id); a non-string or empty result uses the built-in id. */
  deviceIdProvider?: (anonId: string) => string;
}

export interface AutocaptureConfig {
  /** Capture element text (default true). Text of form controls is never captured. */
  captureText?: boolean;
  /** Only capture events whose target is inside one of these selectors. */
  allowSelectors?: string[];
  /** Never capture events inside these selectors. */
  denySelectors?: string[];
  /** Only capture on pages whose URL matches one of these. */
  urlAllowlist?: Array<string | RegExp>;
  /** Autocapture is off on pages whose URL matches one of these (substring or RegExp); wins over `urlAllowlist`. */
  urlIgnorelist?: Array<string | RegExp>;
  /** Default: click, change, submit. */
  events?: Array<"click" | "change" | "submit">;
  /** `$autocapture` change events for edited `contenteditable` regions: element chain only, never the content (default true). */
  contentEditable?: boolean;
  /** `$copy_autocapture` on copy / cut with `$copy_type` (default false). */
  copyCut?: boolean;
  /** With `copyCut`: also send the selected text as `$selected_content`, digit runs masked and cut to 255 chars (default false). */
  captureCopiedText?: boolean;
  /** `$outbound_click` on links to other hosts (default true). */
  outboundLinks?: boolean;
  /** `$file_download` on download links: true = built-in extension list, string[] = your list, false = off (default true). */
  fileDownloads?: boolean | string[];
  /** `$site_search` when the URL carries a search param: true = q/s/search/query, `{params}` = yours, false = off (default true). */
  siteSearch?: boolean | { params?: string[] };
  /** `$content_impression` / `$content_interaction` for elements marked `data-lc-content` (default true; nothing is sent without the attribute). */
  contentBlocks?: boolean;
  /** `$article_read` read-through for the article region (`data-lc-region="article"` or `articleSelector`), default true; nothing is sent on pages without one. */
  articles?: boolean;
  /** CSS selector of the article region; wins over remote config `article_selector` and the `data-lc-region` attribute. */
  articleSelector?: string;
  /**
   * `$media_play` / `$media_pause` / `$media_seek` / `$media_progress` (25, 50, 75, 95%) / `$media_complete` for `<video>` and `<audio>`
   * (default true), plus `$media_watched_s` on `$pageleave`. `{ iframes: true }` adds YouTube (`enablejsapi=1`) and Vimeo embeds.
   */
  media?: boolean | { iframes?: boolean };
  /** Only capture events whose target is inside one of these tags (e.g. ["a", "button"]). */
  elementAllowlist?: string[];
  /** Attribute names kept out of `$elements` (exact, or a trailing `*` prefix such as `data-*`; "href", "id" and "class" work too). */
  attributeIgnore?: string[];
  /** Replace every attribute value in `$elements` (id, href and kept attributes) with `***`, except `attributeAllowlist`. Default false. */
  maskAllAttributes?: boolean;
  /** With `maskAllAttributes`: names whose values stay readable (same matching as `attributeIgnore`). */
  attributeAllowlist?: string[];
  /** Rage-click hint thresholds; false = never add `$rageclick`. Defaults: 3 clicks within 1000 ms and 30 px. */
  rageClicks?: false | FrustrationConfig;
  /** Dead-click hint (`$deadclick_hint`): waitMs of DOM silence after a click on a non-interactive element (default 700). false = off. */
  deadClicks?: false | { waitMs?: number; ignoreSelectors?: string[] };
  /** Client-detected `$frustration` kinds (dead_enter, submit_no_response, ...; see the help page). false = none; `disabled` lists kinds to skip. The project setting `frustration_signals` can only turn more off. */
  frustration?: false | { disabled?: string[] };
  /**
   * `$dead_swipe` on touch screens: a swipe longer than `thresholdPx` (30) after which nothing scrolled or changed within
   * the dead-click wait; at most `maxPerPage` (10) per page load. Off unless set (or `defaults` from 2026-11-29).
   */
  deadSwipes?: false | { thresholdPx?: number; maxPerPage?: number; waitMs?: number };
  /** Capture clicks made while Ctrl, Cmd, Shift or Alt is held (default true); false skips them. */
  modifierClicks?: boolean;
}

export interface FrustrationConfig {
  count?: number;
  radiusPx?: number;
  windowMs?: number;
  /** Clicks inside these selectors never count (`.lc-no-rageclick` and `[data-lc-no-rageclick]` always opt out). */
  ignoreSelectors?: string[];
  /** Do not count clicks while text is selected (default true). */
  ignoreTextSelection?: boolean;
  /**
   * Repeated clicks on steppers are intended, not rage: number inputs, +/- and arrow buttons, quantity and carousel
   * controls (default true). `stepperSelectors` adds your own.
   */
  suppressSteppers?: boolean;
  stepperSelectors?: string[];
}

/** Client methods for session-scoped properties, groups, consent reset and event listeners (part of `Client`). */
export interface ClientExtras {
  /** Super properties for this session only: dropped when the session rotates (idle, max length, new campaign) or on reset(). */
  registerForSession(props: Props): void;
  unregisterForSession(key: string): void;
  /** A property registered with `registerForSession` (undefined once the session rotated). */
  getSessionProperty(key: string): unknown;
  /** The current group memberships (`group(type, key)`), type -> key; `{}` when none. */
  getGroups(): Record<string, string>;
  /** Leave every group and reload flags (group targeting changed). */
  resetGroups(): void;
  /** Delete the stored consent decision: back to undecided for the configured mode (show your banner again). */
  clearConsent(): void;
  /** Called with every captured event after the consent gate and `beforeSend`; returns the unsubscribe. */
  onEvent(cb: (event: WireEvent) => void): () => void;
}

/** One site destination (allowlisted vendor tag) or site app (custom JS served by GET /v1/site-app.js). */
export interface SiteAppConfig {
  id: string;
  kind: "site_destination" | "site_app";
  template: string;
  inputs: Record<string, unknown>;
  consent_category: "analytics" | "marketing";
}
