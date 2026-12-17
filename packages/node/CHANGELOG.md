# Changelog: @lucida-analytics/node

## 0.1.11 (2026-12-17)

- `onRequest` now works with a custom `transport` too: every try is timed and folded into one report per batch. Return `json` (the gateway's parsed answer) next to `status` from your transport's `send` to fill `accepted`, `rejected` and `warnings`; `bytes` is the body before any gzip your transport does.

## 0.1.10 (2026-12-17)

- The npm package now includes this CHANGELOG.

## 0.1.9 (2026-12-17)

Added:
- `onRequest(info)`: one call per batch send with its final outcome after retries (`status`, `latencyMs`, `attempts`, `events`, `bytes`, `gzip`, `accepted`, `rejected`, `warnings`). Never carries the body or key; hook errors are swallowed.
- `outbox: { push, drain, ack? }`: optional durable buffer. Events are written to it and sent from it, acked after a successful send, so a crash or deploy loses nothing pushed.
- `shutdown({ timeoutMs })` now resolves `{ flushed, dropped }` (calling `shutdown()` with no argument works as before).

Docs:
- README "Server senders": flush defaults and tuning, gateway batch limits, gzip.

## 0.1.8 (2026-12-14)

Added:
- `trackMcpCall(lucida, {tool, ok, durationMs?, error?, client?, ...})`: emit `$mcp_tool_call` from a hand-rolled JSON-RPC MCP server (same event as `instrumentMcpServer`, plus `duration_ms` and a short `error_type`).

## 0.1.7 (2026-11-29)

Added:
- `tenantEmbedToken(tenantId, opts?)`: mint a signed per-tenant embed token (`POST /v1/projects/{id}/embed-tokens`) and get absolute `embedUrl` / `apiUrl` for an iframe or JSON view. Never throws.
- `consent: "exempt"` on `capture` and `captureImmediate` input: first-party business data that the server-event consent gate never drops (sends `$consent_exempt: true`; `captureImmediate` does not read the cookie for it).

Docs:
- How `captureImmediate` behaves with no `lc_consent` cookie: sent unstamped, the project's `server_event_consent` mode decides.

## 0.1.6 (2026-11-25)

Added:
- `tenantEvent(events, opts?)`: aggregate, cookieless tenant analytics events from your server (`POST /v1/projects/{id}/tenant-events`; key from `LUCIDA_SECRET_KEY`, project from `LUCIDA_PROJECT_ID`). Never throws.
- `assignVariant(bucketId, experiment)` and `tenantBucket()`: local, deterministic tenant experiment assignment (sha256 of `<experiment id>.<bucket id>`), no network call, no cookie.

Fixed:
- `LIB_VERSION` matches the package version.

## 0.1.5 (2026-11-25)

Added:
- `new Lucida()` and `captureImmediate` read `LUCIDA_SECRET_KEY` (fallback `LUCIDA_KEY`) when no key is passed.
- `consentFromCookie(header)` and `CONSENT_COOKIE`; `captureImmediate` option `consentFromCookies` (Cookie header or a `cookies()` store) stamps `$consent_analytics` on the event and person, and skips the send when denied.

## 0.1.4 (2026-11-19)

Added:
- `captureImmediate(event, opts?)` root export: one POST, never throws, 5 s timeout, key from `LUCIDA_SECRET_KEY`, host from `LUCIDA_HOST`.
