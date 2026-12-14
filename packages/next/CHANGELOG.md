# Changelog: @lucida-analytics/next

Built from the git history of `sdks/next` and its version bumps.

## 0.1.9 (2026-12-14)

Added:
- `<LucidaTag routeTemplates />`: App Router `$pageview` with `$route` (`/[username]`) without switching to `LucidaNextProvider`; the SDK still loads lazily. Needs `@lucida-analytics/react` ^0.1.8.

## 0.1.8 (2026-11-29)

Upgrade note: 0.1.8 needs `@lucida-analytics/browser` ^0.1.19 (its peer dependency), so upgrade both together (`npm i @lucida-analytics/next@0.1.8 @lucida-analytics/browser@0.1.19`), or npm rejects the install.

Fixed:
- `@lucida-analytics/next/client` rendered as `undefined` in Next 14 App Router builds ("Element type is invalid", "LucidaNextProvider is not exported"): Next treats any path containing `/next/dist/` as its own internals, and the package shipped `dist/client.js`. The build output is now `lib/`. Checked in CI by a real Next 14.2 `next build` that prerenders `LucidaNextProvider` and `LucidaRouteViews`.
- `@lucida-analytics/next/client` emitted `"use client";` twice (the tsup banner on top of the entry's own directive); Next 14's client-reference transform then reported `LucidaNextProvider is not exported`. The bundle now carries it once, checked in CI by a real Next 14.2 `next build`.
- `next/client` re-exported `@lucida-analytics/react` with `export *`, which Next 14 rejects in a client boundary ("unsupported to use export * in a client boundary"); it now names each export.
- `next/client` imported `next/navigation` without the extension. Next 14 loads this ESM package through Node at server render, where that import does not resolve, so every export came back `undefined` ("Element type is invalid"). It now imports `next/navigation.js`.

## 0.1.7 (2026-11-25)

Added:
- `withLucidaRewrites(config)` for `next.config`: adds the rewrites and the `NEXT_PUBLIC_LUCIDA_REWRITE` marker.

Fixed:
- `LucidaNextProvider` no longer fails silently without the rewrite: `apiHost` defaults to `/ingest` only when the marker is set, else `https://capture.lucidace.com`; in development the first 404 from a same-origin `apiHost` logs one console.error.

## 0.1.6 (2026-11-18)

Added:
- `LucidaNextProvider` and `LucidaPagesProvider` take `identify` (your signed-in user id) and `identifyProps`: identify on sign-in, `reset()` on sign-out only.

## 0.1.5 (2026-11-11)

Added:
- `LucidaNextProvider` and `LucidaPagesProvider` take `modules` (third `init` argument), for example the Cookie Munch bridge.
- `lucidaMiddleware` accepts `consent(req) => boolean | undefined`; without it the `lc_consent` cookie written by the browser SDK's CMP bridges is used.
- README and help pages cover `proxy.ts` (Next 16).

## 0.1.4 (2026-11-10)

Added in 0.1.4: `exposeGlobal` on by default in `LucidaNextProvider` (`window.lucida`), consent and id hooks from the browser SDK.

## 0.1.3 (2026-11-09)

Added in 0.1.3 (fixes): peer ranges.

## 0.1.2 (2026-11-07)

Added in 0.1.2: `package.json` exported.

## 0.1.1 (2026-11-06)

Added in 0.1.1: default host moves to `lucidace.com`.

## 0.1.0 (2026-11-01)

First release under the `@lucida-analytics` scope. Added in 0.1.0: `lucidaMiddleware` (flicker-free bootstrap, consent-gated `lc_distinct_id` cookie), `getBootstrap`, `LucidaNextProvider`, `LucidaPagesProvider`, `withLucida` / `getServerSideLucida`, `lucidaRewrites` (first-party `/ingest`), `$route` templates (`routeTemplates`), server request context (`getRequestContext`), `nodeEvaluator` local flag evaluation.
