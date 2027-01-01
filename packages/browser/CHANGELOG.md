# Changelog: @lucida-analytics/browser

Built from the git history of `sdks/browser` and its version bumps. Dates are the bump commit dates.

## 0.1.33 - 2027-01-01

- Fixed (sdk-core 0.1.7): a full queue now drops its oldest events as documented; without an `onDrop` listener it grew without limit.
- Webview handshake: a native shell that sets `window.__LUCIDA_NATIVE__` ([Tauri](https://lucidace.com/help/install-tauri)) shares its distinct id and session with the page. When the shell signs out, the previous user's super properties, groups and flags are cleared. Depends on sdk-core 0.1.7.

## 0.1.32 - 2026-12-19

- Installable again: 0.1.30 and 0.1.31 were published with a `workspace:*` dependency on `@lucida-analytics/sdk-core` that no npm or pnpm install resolves (both deprecated). Depends on sdk-core 0.1.6. Same features as 0.1.31.

## 0.1.31 - 2026-12-19

- `flagOptions.waitForBucketKey` and `setFlagBucketKey(key)`: hold flags until your visitor id is known, or replace `bucketBy` after init.
- `campaignParamsOn: "session"`: UTM and `customCampaignParams` values of the landing ride on every later event of the session.
- `$session_engagement_time_ms` on custom events, `$pageview` and `$pageleave`: visible time across the session's pages (`lc_session_engaged` in sessionStorage, after consent).
- A geo `cookieless` consent default now sends `$pageview` anonymously (it was held until a decision), so `$pageview_id`-based step timing works there too.

## 0.1.30 (2026-12-19)

- `customCampaignParams` also set the latest value on the person (`$gw`), next to first-touch `$initial_gw`. Click-id last-touch props no longer replace them.
- Custom events (names without `$`) carry `$engagement_time_ms` (visible time) and `$time_since_pageview_ms` since the current pageview, for in-page steps.
- Media autocapture: `$media_pause`, `$media_seek`, a 95% mark, `$media_current_time_s`, `$media_percent`, `$media_muted`, `$media_player`, and `$media_watched_s` on `$pageleave`. YouTube (`enablejsapi=1`) and Vimeo iframes, opt-in with `autocapture: { media: { iframes: true } }`.
- `flagOptions.bucketBy`: bucket flags on your own visitor key. Flags then load before analytics consent too, sending no Lucida id and storing nothing until consent.

## 0.1.29 (2026-12-17)

- Script loader: Cookie Munch auto-follow. `<script src=".../lucida.js" data-consent="cookiemunch" data-category="statistics">` or the init option `cookieMunch: true | { category }` forces `opt_in`, sends and stores nothing until Cookie Munch has answered with the category granted (no answer = not granted, and an earlier stored decision is ignored until it does), then `optIn`; a revoke is `optOut` (replay stopped, buffer discarded).
- `cookieMunchBridge({ category, strict })`: `category` names the Cookie Munch category that gates analytics (default `statistics`); `strict` ignores a decision stored before Cookie Munch answers.

## 0.1.28

- 23 client-detected `$frustration` kinds (`$lc_client_signal: true`): dead_enter, submit_no_response, slow_response, double_submit, validation_loop, input_thrash, field_ping_pong, error_shown, click_error, click_request_failed, copy_error, lost_input, disabled_click, near_miss_click, misclick_shift, refresh_loop, search_loop, tab_away_loop, modal_bounce, scroll_hunt, pinch_zoom, rotate_loop, hover_hunt. Off with `autocapture: {frustration: false}` or `{frustration: {disabled: [...]}}`, or the project setting `frustration_signals`. No typed text, values or query strings.
- Replay chunks larger than 1 MB no longer fail with 503 (`ingest queue unavailable`) server side; a 413 is now dropped at once instead of retried.
- Replay upload retries: network errors, 408, 429 and 5xx retry with full-jitter backoff (1 s up to 60 s); `Retry-After` (seconds or HTTP-date, max 5 min) is a floor; a chunk is given up on 10 minutes after its first failure instead of after 5 tries; other 4xx drop at once.
- Replay buffer is always bounded (10 MB of unsent data): the oldest queued chunks are dropped, never the one in flight, and a `$replay_gap` rrweb custom event (`dropped_chunks`, `dropped_bytes`, `from_seq`, `to_seq`) is added to the next chunk. Same marker when a chunk is given up on.
- New event props: `$replay_dropped_chunks`, `$replay_dropped_bytes` (cumulative for the page), `$replay_upload_errors` (failed POSTs per status, `0` = network error). `$replay_buffer_size` reflects the bounded buffer.
- The `replay_record_after_event` rule also skips the minimum-duration hold; its start reason is now `first_sessions_rule` (was `new_user`).

## 0.1.27

- Replay status: `consent_pending` / `config_pending` instead of a false `no_consent`; every non-recording `$recording_status` carries `$replay_disabled_reason`; `$replay_excluded_reason` (`url_rule`, `sampling`, `trigger_pending`, `minimum_duration`, `never_record_page`, `remote_disabled`); one `$replay_status` event per page when the decision is final.
- `$exception_seen` carries the failed request (`request_url` without query, `request_method`, `response_status`, `request_initiator`).
- `$landmark` on autocapture clicks; `$deadclick_hint` carries `$el_text` and `$landmark`; `$repeated_navigation_hint` / `$rapid_backtrack_hint` with `$frustration_paths`.
- Replay: remote `replay_record_after_event` `{event, sessions}` records the next sessions after that event (start reason `new_user`, `lc_replay_new_user` in storage).

## 0.1.26

- `callbackConsent(subscribe)` (from `/consent`): follow any consent tool through a callback, not only the built-in bridges.
- Script loader: `lucidaQueue.push(["ready", (client) => ...])` calls back once Lucida has started, even when pushed after the `lucida:ready` event. No polling needed.

## 0.1.25

- `getConsentMode()` returns `"bot"` in a browser filtered as automated, so a filtered client no longer looks like an undecided visitor (`consentStatus()` stays `pending`; check `isBotFiltered()` or the mode).

## 0.1.24

- Cookieless and declined-anonymous events no longer carry `$session_id`, `$window_id`, `$pageview_id`, `$prev_pageview_id` or `$session_entry_url`: nothing links two pages.
- Automated browsers: a bot or headless user agent logs `[lucida] not sending: automated browser` once (not only in debug), `isBotFiltered()` reports it, and `allowBotToken` + `?lc_allow_bot=<token>` lets a synthetic check send.
- `getConsentMode()`: `opt_in`, `opt_out` or `cookieless` (the geo default once resolved).
- `/v1/config` timeout: the fail-closed opt-in fallback tags later events `$consent_fallback: "config_timeout"` and sends one anonymous `$consent_config_timeout` per page load (health issue `consent_config_timeout`).
- Anonymous diagnostic events (`$consent_mismatch`, `$consent_config_timeout`) carry `$process_person_profile: false`, so the gateway accepts them without a distinct id.
- Tests: every consent bridge with the capture host unreachable, consent given before `init()`: `granted` synchronously, events queue.

## 0.1.23

- Consent mismatch alarm: when a consent manager on the page (Cookie Munch, Cookiebot, OneTrust, Osano) reports analytics consent but Lucida still has none 5 seconds after `init()`, the SDK logs why and sends one anonymous `$consent_mismatch` event (no distinct id, no session, no URL) so the project gets a `consent_mismatch` health issue. Exported as `consentMismatch` / `cmpGranted`; part of `init()`.
- Tests: every consent bridge (Cookie Munch, Cookiebot, OneTrust, TCF, Google Consent Mode, Usercentrics, Osano) is checked with replay `crossOriginIframes` set: consent given before `init()` gives `consentStatus() === "granted"` and a `$pageview`.

## 0.1.22

- Clicks and taps carry `$pointer_type` (`touch`, `mouse`, `pen`) and `$looks_interactive` (an interactive element, or one styled to look clickable: `cursor: pointer`, or a class naming a button, card or link). The server copies them, with `$el_text`, `elements_chain` and `x_px`, onto the `$deadclick` / `$rageclick` / `$frustration` events it derives, so a session without a replay still names the tapped element.
- Replay: `crossOriginIframes.inheritConsent` lets an embedded frame take the embedding page's consent over postMessage (and follow later changes) instead of showing its own banner. The parent page answers allowed origins automatically.

## 0.1.21

- Replay: the first pageview is no longer lost while the replay config loads. Until the config (and the project's consent mode) answers, the landing page records into memory only, with all text and inputs masked and media blocked. It is sent ahead of the real recording only if consent and config then say this page records; otherwise it is dropped. The recorder chunk now loads alongside the config instead of after it.

## 0.1.20

- Watchtower hooks: a failed `img`/`script`/`link` load is now one `$resource_error {kind, url}` per URL per page load, not a `$exception_seen`; Watchtower CSP reports are no longer recorded as `$exception_seen` (turn on `captureCspViolations` for `$csp_violation`). `$exception_seen` now means a JS error.

## 0.1.19 (2026-11-29)

- The PostHog-parity rounds 1 and 2 (autocapture dead swipes, toolbar flag comparison, session start/end and more, see the git history).
- `setConfig({ autocapture: {...} })` applies to running autocapture again (it had been reading a private copy).
- `storage.json` lists `lc_toolbar_flag_compare` (sessionStorage, teammates only).

## 0.1.18 (2026-11-25)

- `optIn()` / `optOut()` write the same `$consent_updated` record as the banner (`source: "api"`, including the decliner paths); repeating an already-recorded decision logs nothing.

## 0.1.17 (2026-11-19)

- `replay.supportWidgets.chatly`: the conversation link is now labelled "View replay" (was "Lucida replay"), matching the connector's write-back links.

## 0.1.16 (2026-11-19)

- `replay.supportWidgets.chatly`: hands the session replay URL to the Chatly widget as a conversation link (`Chatly("setContext", {links})`), so agents open the exact replay from the conversation.

## 0.1.15 (2026-11-19)

Added:
- Declining analytics while identified sends one identified `$consent_updated` that sets `$consent_analytics`/`$consent_replay` to `denied` on the person (no longer only an anonymous `logBeacon` record).
- `@lucida-analytics/browser/atlas`: `atlasIdentity({ property? })` follows the Atlas browser session (`window.Atlas.session`, `atlas:session` event): identifies on sign-in, resets on sign-out (only if it identified), and optionally sets a person property to the Atlas user id.
- `exposeGlobal` defaults to on when a Watchtower browser SDK is on the page (`globalThis.watchtower` at init, or a later `watchtower:ready`). An explicit `exposeGlobal: false` still wins.
- The project's `respect_gpc` (remote config) applies Global Privacy Control as an opt-out when the page does not set `respectGpc` itself.

## 0.1.14 (2026-11-19)

Fixed:
- Declining analytics consent now also removes the unsuffixed keys (`lc_replay_ack`, `lc_preview`, `lc_flag_overrides`, `lc_toolbar_*`, `lc_distinct_id`); withdrawing replay consent alone removes `lc_replay_ack`. Only the consent record survives, as `storage.json` promises.
- `getReplayUrl()` and the toolbar default to `https://lucidace.com` (legacy sslip host likewise) when `apiHost` is Lucida cloud's capture host and no `uiHost` is set.

## 0.1.13 (2026-11-18)

Added:
- `cookieMunchConsent` sets the person property `$cm_subject_id` from `await CookieMunch.getSubjectId()` after each `identify()` (and once at start when already identified), only when it resolves to a non-empty string and the app did not pass its own `$cm_subject_id`. It never throws and never delays `identify`.

Changed:
- `state` (OAuth) and `session` (magic-link) join the always-masked URL query parameters.

## 0.1.12 (2026-11-17)

Added:
- `urlPrivacy.pathRules` (`[{match, replace}]`, applied in order with `String.replace` semantics) and `urlPrivacy.maskPathIds` (UUID, ULID, long digit, long hex and long mixed-alphanumeric segments become `:id`). Both apply to every URL the SDK sends: `$current_url`, `$referrer`, `$initial_*`, `$pathname`, replay meta URLs and autocapture hrefs (`$elements_chain`, `$elements`).
- `assetHost` accepts a path on this site (`/dashboard/lucida`), resolved against the page URL; a trailing slash is dropped.

Docs:
- README: where the npm package ships the classic script, and self-hosting rules.
- Confirmed in `consent: { mode: "opt_in" }` (without `geo`) no request and no storage write happens before consent is granted; a test pins it.

## 0.1.11 (2026-11-16)

Fixed:
- With `autocapture: { captureText: false }`, `$elements_chain` no longer carries text-bearing attributes (`aria-label`, `aria-description`, `title`, `alt`, `placeholder`, `value`, `label`). Tag, classes, id, nth-child, nth-of-type, href, `name`, `type`, `role` and `data-lc-*` are kept.

## 0.1.10 (2026-11-15)

Fixed:
- Replay starts on the current page when consent is granted mid-page (through `cookieMunchConsent`, another consent bridge or `setConsent`); before, the first recording began on the next page load. Never-record rules are checked against the page the grant happens on.
- `$recording_status` reads `excluded` on a URL blocked by `replay.exclude_urls` (or outside `include_urls`), instead of `sampled`.

Docs:
- `persistence` defaults to `cookie`; the README and `storage.json` (new `default_persistence` field) now say so.

## 0.1.9 (2026-11-11)

BEHAVIOUR CHANGE: `referralParams` is now OFF by default. In 0.1.8 it was on (`ref`, `referral`, `via`, `aff`) and recorded `$referral_code` / `initial_referral_code` under Lucida's analytics consent, which is not the consent category referral platforms use. If you relied on it, set `referralParams: ["ref"]` (or `{ params: [...] }`) explicitly.

Added:
- `referralParams: { params?: string[], category?: string }`: with `category: "referrals"` the code is recorded only once that consent-manager category is granted. The Cookie Munch and Cookiebot bridges now pass every named category of a decision through (`host.categoryGrants`). The string array form still works and follows analytics consent.
- One console hint (once per page) when Watchtower's SDK is on the page (`globalThis.watchtower` or `watchtower:ready`) while `exposeGlobal` is off: Watchtower cannot find Lucida without it.
- `lucida-embed.json`, a Cookie Munch embed-v1 manifest generated from `storage.json` (`node scripts/gen-embed-manifest.mjs`), served at `https://lucidace.com/.well-known/lucida-embed.json` for the Cookie Munch `lucida` preset. `storage.json` gains `updated`.

Compliance note, cookie and storage names (unchanged by this release, now published in the manifest): `lc_consent` (necessary; the unsuffixed first-party cookie written by consent-manager bridges, and `lc_consent_<suffix>` in the SDK's persistence), `lc_distinct_id` (statistics cookie, written by a bridge only after analytics is granted), plus every `lc_*_<suffix>` statistics key listed in `storage.json`.

## 0.1.8 (2026-11-11)

Added:
- `referralParams` (default `["ref", "referral", "via", "aff"]`): first `$pageview` of a session sets `$referral_code` and the person property `initial_referral_code`.
- CMP bridges write the first-party cookie `lc_consent=granted|denied` on every decision (never before one), and on a grant the anonymous id as `lc_distinct_id`; a denial removes it. `@lucida-analytics/next` reads them.
- `$consent_updated` carries `consent_receipt_id` when Cookie Munch exposes a receipt or ledger id.
- `cookieMunchBridge({ replayCategory })`: a custom Cookie Munch category that gates replay separately from `statistics`.
- Published typings no longer carry internal notes (`scripts/check-dist-notes.mjs` guards the release).

## 0.1.7 (2026-11-10)

Added in 0.1.7:
- Watchtower error and vital hooks: `$exception_seen` and `$web_vitals` events from a Watchtower client that has `on("error")` / `on("vital")`, after analytics consent.
- `autocapture_inputs` project setting; SRI manifest keys equal the served paths; the SDK fetches its config when Watchtower owns replay.

## 0.1.6 (2026-11-10)

Added in 0.1.6:
- `exposeGlobal: true | "name"` (`globalThis.lucida`, `lucida:ready`).
- A no-op client on the server (no `window`) with the same shape.
- `hasOptedIn()`, `onConsent(cb)`, `consentStatus()`; Watchtower session stamp (`lucida.session_id`).

## 0.1.5 (2026-11-10)

Added in 0.1.5:
- Consent precedence: stored decision, then the project's `consent_mode` and geo default, then the page's `consent.mode`, then `opt_out`; the project can only be stricter.
- Cache headers and an SRI manifest for the static files, a storage manifest (`storage.json`), an HTML snippet.

## 0.1.4 (2026-11-09)

Added in 0.1.4 (fixes): `optIn()` never grants marketing; peer ranges; replay URL patterns and an owner warning; a single shared types chunk; rrweb and fflate moved to dev-only dependencies.

## 0.1.3 (2026-11-09)

Added in 0.1.3: replay console and network capture.

## 0.1.2 (2026-11-07)

Added in 0.1.2: `package.json` exported from the package.

## 0.1.1 (2026-11-06)

Added in 0.1.1:
- `cookieMunchConsent` bridge, Cookie Munch-aware consent purge on deny.
- `urlPrivacy` and default masking of sensitive URL query parameters; fixed-length input masking.
- Default hosts moved to `lucidace.com`, a 404 warning; script-origin `assetHost` / `uiHost`.
- Wider bot user-agent list with `blockedUserAgents`; replay chunk `Retry-After`; cookie storage falls back to memory when cookies are blocked; `pageview` path/search/hash selection, `scrollRoot`, more click ids; flag reload coalescing; `beforeSend` that throws drops the event; replay `data-lc-fixed`, immediate re-mask on route change; guides in nested iframes; device class from UA and client hints.

## 0.1.0 (2026-11-01)

First release under the `@lucida-analytics` scope. Added in 0.1.0: core client and `init` / `createClient`, autocapture (clicks, outbound links, downloads, site search, rage and dead clicks), flags and experiments, replay, heatmaps, forms, guides, early access, recommendations, WebMCP, the consent banner and the TCF, Consent Mode, OneTrust, Cookiebot, Osano and Usercentrics bridges, storage modes, `beforeSend`, `personProfiles`, cross-domain linking, Watchtower correlation (`watchtower.correlate`), CSP `nonce`, `assetHost`.
