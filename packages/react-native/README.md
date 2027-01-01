# @lucida-analytics/react-native

React Native SDK on top of `@lucida-analytics/sdk-core` (queue, batching, retry, identity, sessions, consent,
local flag evaluation). Native modules are injected, never imported by the root entry, so importing it never loads `react-native` and tests run in plain node.

## Install

Expo: `npx expo install @lucida-analytics/react-native`, add `"plugins": ["@lucida-analytics/react-native"]` to `app.json`, then `npx expo prebuild`.
Bare React Native: `npm i @lucida-analytics/react-native`, then `cd ios && pod install` (autolinking picks up the podspec and `android/`).
The native module (`NativeModules.LucidaReplay`) is only needed for replay, the queue cipher and install attribution.
Native builds: the public mirror runs `.github/workflows/rn-native.yml` (fresh Expo SDK 52 app + config plugin, a Release build for Android and for the iOS simulator, then the app is launched on an emulator and a simulator and must print `LUCIDA_NATIVE_OK`); see its latest run for the current result.
The native code is bundled (the Lucida iOS and Android SDK sources ship inside the package): no extra pod or Maven dependency.
Status: built in a fresh Expo SDK 52 app on every release (CI `rn-native`): `expo prebuild` with the plugin, Gradle `assembleRelease` with `LucidaReactPackage` autolinked into the APK, and `pod install` plus an iOS simulator Release build compiling `LucidaReplay`. Both apps are then run (Android emulator API 34, iOS simulator) and the job checks that `NativeModules.LucidaReplay` is present; when the `LUCIDA_CI_KEY`, `LUCIDA_CI_API_KEY` and `LUCIDA_CI_PROJECT` secrets are set the app also records about ten seconds of replay against `capture.lucidace.com` and the job checks the Lucida API holds a chunk for that session.

UI components moved to `@lucida-analytics/react-native/ui` (`LucidaGuides`, `GuideAnchor`, `LucidaMask`, `LucidaUnmask`, `LucidaTouchCapture`).
Expo Router: `import { useExpoRouterScreens } from "@lucida-analytics/react-native/expo-router"; useExpoRouterScreens(client);` sends one `$screen`
per route template (`/profile/[id]`, never real param values).

## Apple TV and Android TV

Works with `react-native-tvos` installed as `react-native` (peer range covers `0.88.2-0`; other tvOS prereleases may print a peer warning).
Pass `tv: Platform.isTV, platform: Platform.OS` (`@lucida-analytics/expo` does this itself). Consent (`opt_in`), flags and `beforeSend` behave as on phones.

- **Apple TV storage** is not guaranteed: the system may purge it. The queue is capped at 100 events and loss is tolerated; after a purge the
  device gets a new anonymous id and consent returns to its default. With `opt_in` that means asking again; with `opt_out`, keep the
  user's choice in your own account data and call `optOut()` at start.
- **Apple TV native code:** none. No replay, `nativeQueueCipher` (do not call it there: it throws) or install attribution. Android TV has all three.
- **Autocapture:** there is no touch, so spread `tvHandlers` on each focusable:

```tsx
<Pressable {...tvHandlers(client.autocapture, { name: "Tile", label: "Play" }, { onPress: play })} />
```

Select sends `$autocapture` with `$event_type: "touch"`; focus that rests 500 ms sends `$event_type: "focus"`. Needs `autocapture: { enabled: true }`.

**Tests:** pass `transport: memoryTransport()` and a stub `fetch`, then check `sink.events` (for example, empty before `optIn()`).

## Storage (`AsyncStorageLike`)

`asyncStorage` takes any object with `multiGet(keys): Promise<[key, string | null][]>`, `setItem(key, value): Promise<void>`,
`removeItem(key): Promise<void>` and optionally `getAllKeys(): Promise<string[]>` (needed to reload spilled replay chunks). All methods are async;
the SDK hydrates once at start and writes behind. Keys held: `lc_identity`, `lc_session`, `lc_props`, `lc_groups`, `lc_consent`, `lc_flags`,
`lc_offline`, `lc_app_version`, `lc_guide_seen`, `lc_person_identified`, and `lc_replay` / `lc_replay.<id>`. Adapters (each library is an optional peer):
`expoFileSystemStorage()` from `.../storage/expo-file-system`, `expoSecureStoreStorage()` from `.../storage/expo-secure-store` (identity/consent only:
no offline queue or replay, SecureStore values are small), `mmkvAsyncStorage(mmkv?)` from `.../storage/mmkv`.

```tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { LucidaProvider, useFeatureFlag, useCapture } from "@lucida-analytics/react-native";

<LucidaProvider apiKey="lc_pk_..." options={{
  apiHost: "https://ingest.example.com",
  asyncStorage: AsyncStorage, appState: AppState,
  appVersion: "1.4.0", platform: "ios",
}}>
  <App />
</LucidaProvider>
```

Or imperatively: `const client = await createClient(key, config)` (storage hydrates first, hence async).

## Features

- **Capture**: `POST /v1/batch`, 20 events / 5 s, retry with backoff, offline batches persisted to
  AsyncStorage (`offlineTransport`). No gzip (React Native has no `CompressionStream`).
- **Lifecycle** (`appState` adapter): `$app_opened`, `$app_backgrounded` (flushes),
  `$app_installed`, `$app_updated` (needs `appVersion`).
- **Identity/consent**: `identify`, `alias`, `reset`, `register*`, `group`, `optIn`/`optOut`. With
  `consent: { mode: "opt_in" }` nothing is written to AsyncStorage or sent before consent.
- **Flags**: `localFlags` evaluated on device (same evaluator and vectors as the web SDK), the rest via
  `POST /v1/flags`. Hooks: `useFeatureFlag`, `useFeatureFlagVariant`, `useFeatureFlagPayload`,
  `useActiveFeatureFlags`, `FeatureGate`.
- **Screens**: `useScreen("Home")`, or react-navigation (optional peer):

```tsx
const ref = useNavigationContainerRef();
const { onReady, onStateChange } = screenTracker(client, ref);
<NavigationContainer ref={ref} onReady={onReady} onStateChange={onStateChange} />
```

Route params are not sent unless `includeParams: true` (they often contain PII).

## Install attribution

Pass `installInfo: () => NativeModules.LucidaReplay.installInfo()` to `createClient` and the first-open
`$app_installed` carries: Android Play Install Referrer (`$install_store=google_play`, `$install_referrer`,
`$install_referrer_click_ts`, `$install_begin_ts`, parsed `$utm_*`, click ids `$gclid`/`$gbraid`/`$wbraid`/`$fbclid`/
`$ttclid`/`$msclkid`) or iOS Apple Search Ads via AdServices (`$install_store=app_store`, `$install_adservices_attribution`,
`$utm_*`, `$asa_*`; the token is POSTed as text/plain with a 10 s timeout, 404 retried). Any failure still sends the
event with `$install_store` only. Disable with `installAttribution: false`. The Android module needs
`com.android.installreferrer:installreferrer` (Apache-2.0) in the app's Gradle dependencies. Pure parsers are exported:
`installReferrerProps`, `appStoreInstallProps`.

## Hooks, person profiles, flags, privacy, autocapture

- `beforeSend: [hook, ...]`: ordered `(event) => event | null`; return a changed event to amend, `null` to drop. A hook that throws is
  logged (when `debug`) and skipped: the event continues as it was before that hook. `sampleHook(0.1)` keeps ~10% and adds `$sample_rate`.
  Hooks run as events enter the queue (a wrapper on the queue's `enqueue`, since `@lucida-analytics/sdk-core` is shared with the web SDK).
- `personProfiles`: `"always"` (default), `"identified_only"` (events carry `$process_person_profile: false` until identify, alias, group or
  a person-property write; persisted, cleared by `reset()`), `"never"` (identify/alias/setPersonProperties are no-ops with a debug warning, `$set` is stripped).
- Flags: `flagOptions: { bootstrap: { distinctId, isIdentified, flags, payloads }, sendFeatureFlagEvent, preload, evaluationContexts }`,
  `disableRemoteFeatureFlags: true` (never calls `/v1/flags`) with `client.updateFlags(flags, payloads, { merge })` for flags your own backend
  evaluated, `onFlags`, `setPersonPropertiesForFlags(props, reload?)`, `setGroupPropertiesForFlags`, reset variants.
- Interventions: `client.onIntervention((i) => ...)` receives in-session interventions fired for this person (`{id, name, event, payload, fired_at}`);
  polls `GET /v1/interventions` every 15 s while a listener is set, after analytics consent. See `docs/guides/interventions.md`.
- Queue/network: `flushAt`, `flushIntervalMs`, `maxQueueSize`, `maxBatchSize`, `maxRetries`, `retryDelayMs`, `requestTimeoutMs`,
  `dataMode: "wifi"` + `network: { isWifi() }` (inject NetInfo), `sessionIdleMs` / `sessionMaxMs`, `disableGeoip`, `disabled`, `client.debug(true)`.
- Limit tracking: `consent: { respectDnt: true, dnt }`, where `dnt` is what the OS says (for example a denied answer from
  `expo-tracking-transparency`; the SDK reads no OS setting and uses no advertising id). With `dnt: true` an `opt_out` app starts
  denied; a stored `optIn()` / `optOut()` wins. No SDK event carries an IP field.
- Consent log: `optIn()` / `optOut()` write `$consent_updated { categories, source: "app", version }` like the browser SDK (version from
  `consent.policyVersion`, default "1"); a decliner sends it only with `consent: { logBeacon: true }`, as one anonymous `/v1/batch` event (no id, no storage).
- Person helpers: `setPersonProperties`, `capture(event, props, { set, setOnce })`, `getAnonymousId`, `reuseAnonymousId`, `isOptedOut`, `openURL(url, referrer)` (`$deep_link_opened`).
- Tracing headers: `tracingHeaders: ["api.example.com", ".corp.io"]`, then call your backend through `client.fetch` to add
  `X-Lucida-Distinct-Id` / `X-Lucida-Session-Id` (never to the Lucida host; analytics consent required).
- Autocapture: `autocapture: { enabled: true, ignoreLabels, maxElements, propsAllowList, customLabelProp, noCaptureProp, rageTap }`, then
  `<View onTouchEnd={touchHandler(client.autocapture)}>` at the root. Elements are the touched fiber's ancestors that carry an
  `accessibilityLabel` / `testID`; `<View lucidaNoCapture>` excludes a subtree. It reads React internals (`_targetInst`), so treat it as best effort.
  Text-field values are never read. `$rageclick` fires after repeated taps.
- Replay privacy: `replay: { maskText, maskAllTextInputs, maskAllImages, maskSandboxedViews, sampleRate, throttleMs }` (the native modules receive the mask flags),
  `client.replay.start()/stop()/isRecording()`.
- Replay network and console (opt-in, replay-only): `replay: { captureNetwork: true, captureLogs: true, maskLogs: true }` wraps
  `fetch`, `XMLHttpRequest` and `console` while the recorder runs. Entries carry method, redacted URL (query values dropped),
  status and timing, never headers or bodies; console text is withheld while `maskLogs` is on; Lucida's own host is skipped.
- Trigger groups: the project's `replay_trigger_groups` (screen patterns, events, event property filters, flag, per-group
  sample rate and minimum duration) gate recording the same way as the browser, iOS and Android SDKs (shared vectors in
  `testdata/replay/trigger_groups.json`). Events captured before `GET /v1/config` arrives count for the current session.

Not built: push registration (needs a scope decision).

## Session replay (wireframe)

Off by default. The native view hierarchy is encoded natively by the Lucida iOS / Android SDK wireframe
encoder (inputs and secure fields never carry text; other text is starred unless `maskText: false`); this package
owns consent (analytics **and** replay), session/window ids, `seq` (resets when the session rotates), structure
dedupe and delivery to `POST /v1/replay`.

```tsx
import { NativeModules } from "react-native";
createClient("lc_pk_...", { replay: { enabled: true, module: NativeModules.LucidaReplay, snapshotIntervalMs: 5000 } });
```

Screenshot mode: `replay: { mode: "screenshot", screenshotQuality: 0.4 }`. The native module draws the window into a
bitmap, paints inputs, secure fields, `<LucidaMask>` views, images and (unless `maskText: false`) text over, and only then
encodes JPEG (the same `ScreenshotCapture` / `UIKitScreenshot` code the native SDKs use); at most one frame a second.

Native contract (`NativeReplayModule` in `src/replay.ts`): `captureWireframe({ screen, maskText, maskAllTextInputs, maskAllImages, maskSandboxedViews }): Promise<string>` (plus `mode: "screenshot", screenshotQuality` in screenshot mode)
resolves JSON text `{"width","height","events":[meta (type 4), fullSnapshot (type 2)]}`, or `""` when nothing can
be captured. The implementations ship in the package and autolink: iOS `ios/LucidaReplay.swift` + `.m` (bundled Lucida iOS SDK), Android `LucidaReplayModule.kt`
registered by `LucidaReactPackage` (bundled Lucida Android SDK).

They compile and link in the CI `rn-native` build (Expo SDK 52, Android and iOS simulator); their behaviour is covered
by `swift test` (ReplayBridgeTests) and `make sdk-android` (ReplayBridgeTest). The `rn-native` job runs the app on an emulator and a simulator, not on a physical device.

### Session replay: privacy additions

Every remote value below arrives in `GET /v1/config` and only ever adds masking to what the app configured.

- **Masked screens** (P-M17): `replay: { maskScreens: ["Checkout", "Pay*"] }` plus the project's `replay_mask_screens`
  (case-insensitive, `*` = any run of characters, whole screen name as passed to `client.screen`). On a matching screen the
  native encoder masks every text, input value and image whatever `maskText` or `<LucidaUnmask>` say (`maskScreen: true` in
  the capture options); screenshots paint them all over.
- **Text patterns** (P-M46): `replay: { maskTextPatterns: ["\\d{4,}"] }` plus `replay_mask_text_patterns` (regular
  expressions; one that does not compile is ignored). The native encoder stars matches in shown text and paints matching views
  in screenshots (`maskTextPatterns` in the capture options); JS stars them again in the returned wireframe.
- **`$dead_swipe`** (P-M46, `captureDeadSwipes`, default true, fed by `<LucidaTouchCapture>` or
  `client.replay.swipeBegan()` / `swipeEnded(dx, dy)`): a swipe of 48 pt or more after which the starred wireframe is unchanged
  ~700 ms later. Properties: `$screen_name`, `$swipe_direction` (`left|right|up|down`), `$swipe_distance`. Never text or
  view content; at most one per 2 s.
- **Controlled exposure** (P-L12): when the project sends `replay_exposure_fields` and `replay_exposure_key`,
  `client.captureSensitive("card_number", value)` (field = your `testID`) encrypts the value natively with RSA-OAEP-SHA256
  (`encryptSensitive(pkcs1, n, e, plain)`, a blocking synchronous method of the LucidaReplay module) and sends
  `$sensitive_capture` (`$exposure_field`, `$exposure_kid`, `$exposure_ciphertext`, `$screen_name`, `$exposure_truncated`
  when cut to 190 bytes). Only an audited reveal on the server can read it. Never pass a secure field; identical values are
  sent once per session; nothing is persisted; a missing or failing native method sends nothing.

### Encrypting the offline queue at rest

The same native module exposes two blocking synchronous methods, `encryptQueue` / `decryptQueue`: AES-256-GCM with a key the
platform keeps (iOS Keychain via the iOS SDK's `KeychainQueueCipher`, Android Keystore via `KeystoreQueueCipher`), generated on
first use. Wire it with `nativeQueueCipher`:

```ts
createClient("lc_pk_...", { asyncStorage, queueCipher: nativeQueueCipher(NativeModules.LucidaReplay) });
```

Only the offline queue (`lc_offline`) is encrypted. A lost or rotated key reads as an empty queue, and a native failure on
encrypt stores an empty value, never plaintext. Blocking sync methods need JSI, so they do not work under the remote JS debugger.
Covered by `test/native-cipher.test.ts` (native module mocked with real AES-GCM); the native halves are verified in step 5 below.

### Verifying the native modules in a real app (G35)

Not done in this repository (no RN toolchain, no Xcode/Gradle builds on the dev disk). Exact steps:

1. `npx @react-native-community/cli init LucidaProbe` (RN >= 0.74), then `pnpm add file:<repo>/sdks/react-native` (or `pnpm pack` it).
2. iOS: `cd ios && pod install` (the podspec depends on the `Lucida` pod), build for a simulator. Expect: it compiles; `NativeModules.LucidaReplay.captureWireframe({screen:"Home",maskText:true})` resolves JSON starting `{"width"`.
3. Android: `./gradlew :app:assembleDebug` (autolinked). Expect the same JSON.
4. In JS: `createClient("lc_pk_...", { replay: { enabled: true, module: NativeModules.LucidaReplay }, flagStream: true })`, grant consent, open a screen, and confirm
   `POST /v1/replay` chunks arrive and `GET /v1/flags/stream` connects (RN's `fetch` usually cannot stream response bodies; then the SDK silently polls every `pollMs`).
5. Queue cipher: with `queueCipher: nativeQueueCipher(NativeModules.LucidaReplay)` go offline, capture an event, and confirm the `lc_offline` AsyncStorage value is
   opaque base64 (no event name in it) and that the event is delivered after reconnecting and an app restart.
6. Native unit coverage that exists today: `swift test` (sdks/ios, ReplayBridgeTests) and `make sdk-android` (ReplayBridgeTest).

## In-app guides

Kinds `modal`, `banner`, `announcement`, `slideout`, `tour`, `carousel` (Back / Next with a slide pager) and, with an
anchoring presenter, `tooltip` / `hotspot`. A step's `native_id` anchors it to a native view: wrap it in `<GuideAnchor testID="checkout">` (React Native cannot look views up by testID from JS) and mount `<LucidaGuides />` as the last child of the app root: the bubble is drawn next
to the view and follows it on scroll and relayout; a hotspot is a pulsing dot that opens the step. When the view does not
appear within `wait_ms` (default 3 s, max 15 s) the SDK sends `$guide_target_missing {step_id, selector}` and shows the step
unanchored; a view gone for 2 s closes the step. The resolved `appearance` tokens (background, text, accent, radius,
font) apply, with `appearance.dark.tokens` when `theme_mode` is dark, or auto and the device is dark.

On TV the buttons are focusable and the primary one (`Next` / `Done`) takes the preferred focus, so a remote can answer a
step. The remote's back button closes a modal step.

## Apple Watch and Wear OS events

The watch app is native ([`LucidaWatch`](https://github.com/lucidaanalytics/lucida-ios#apple-watch), [`lucida-wear`](https://github.com/lucidaanalytics/lucida-android#wear-os));
it relays to the phone, and this SDK receives. Pass the native module and there is nothing else to call:

```ts
import { NativeModules } from "react-native";

const client = await createClient("lc_pk_...", { asyncStorage: AsyncStorage, watch: NativeModules.LucidaWatch });
```

- Events that arrive before JavaScript starts are kept on the phone (newest 200) and relayed when the client is created.
- Consent and distinct_id are pushed to the watch at start and after `optIn`, `optOut`, `identify` and `reset`.
- A relayed event keeps the watch's `uuid`, timestamp, distinct_id and session, and gets the phone's super properties and
  groups; `beforeSend` and `personProfiles` apply.
- It is dropped without analytics consent, when it happened while consent was revoked (even if granted again since), or
  when `reset()` has retired its distinct_id. Use `asyncStorage`, so this is remembered across launches.

**iOS.** Nothing to add. The module takes the `WCSession` delegate once you pass `watch`. If your app already has a
delegate (for example through `react-native-watch-connectivity`), do not pass `watch`; forward instead:

```ts
import { updateApplicationContext, watchEvents } from "react-native-watch-connectivity";

const push = () => void updateApplicationContext(client.watchContext());
push(); // call again after optIn, optOut, identify and reset
watchEvents.on("user-info", (info) => client.relayWatchEvent(info));
```

**Wear OS.** The app adds Google's `play-services-wearable` (its SDK licence, so not bundled) and declares the listener.
The watch app needs the same `applicationId` and signing key as the phone app. With Expo, the config plugin does both:

```json
{ "expo": { "plugins": [["@lucida-analytics/react-native", { "wearOs": true }]] } }
```

Without Expo, in `android/app/build.gradle` add `implementation "com.google.android.gms:play-services-wearable:18.2.0"`, and in
the manifest, inside `<application>`:

```xml
<service android:name="com.lucida.reactnative.LucidaWatchListenerService" android:exported="true">
  <intent-filter>
    <action android:name="com.google.android.gms.wearable.DATA_CHANGED" />
    <data android:scheme="wear" android:host="*" android:pathPrefix="/lucida/event/" />
  </intent-filter>
</service>
```

## Out of scope

Push registration and attribution.
