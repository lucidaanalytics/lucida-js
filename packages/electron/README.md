# @lucida-analytics/electron

Lucida analytics and feature flags for Electron apps. One client in the **main process** owns identity, consent,
sessions, storage, the queue and flags. Windows talk to it through a sandbox-safe **preload** bridge, pages use a thin
**renderer** client (with optional DOM autocapture), and **utility processes** call it over `parentPort`. Every process
shares one person, one session and one set of flags.

```sh
npm install @lucida-analytics/electron
```

## Main process

```ts
import { app, BrowserWindow, ipcMain } from "electron";
import { createClient } from "@lucida-analytics/electron/main";

const lucida = createClient("lc_pk_...", {
  electron: { app, ipcMain, BrowserWindow },
  allowedUrls: ["app://bundle", "file://"], // pages whose bridge may call the client
});

app.whenReady().then(() => {
  const win = new BrowserWindow({ webPreferences: { preload: join(__dirname, "preload.js"), sandbox: true, contextIsolation: true } });
  lucida.registerWindow(win);
  win.loadURL("app://bundle/index.html");
});
lucida.capture("export_finished", { format: "pdf" });
```

- Storage is `lucida.json` in `app.getPath("userData")` (override with `storageDir`). Nothing is written before analytics
  consent (`consent: { mode: "opt_in" }` keeps everything in memory until `optIn()`).
- Events are sent with the `@lucida-analytics/node` transport (gzip, timeout, retry with backoff).
- Lifecycle events (`lifecycleEvents: false` turns them off): `$app_installed` on the first run, `$app_updated` with
  `$previous_app_version` when the version changed, `$app_opened` at start and when a window gets focus back
  (`from_background: true`), `$app_backgrounded` when no app window has focus (the queue is flushed then and on quit).
- Every event carries `$app_version`, `$app_name`, `$os`, `$os_version`, `$electron_version` and `$locale`.

## Preload

```ts
import { contextBridge, ipcRenderer } from "electron";
import { exposeLucida } from "@lucida-analytics/electron/preload";

exposeLucida({ contextBridge, ipcRenderer, allowedUrls: ["app://bundle", "file://"] });
```

The bridge (`window.lucida`) is exposed only when the page URL matches `allowedUrls`. The main process checks again on
every call: the sending window must be registered and the sending frame's URL must be allowed, so a page that navigated
away, an embedded iframe or another window gets `not allowed`. Calls are shape-checked and `$lc_*` properties are
removed. Bundle the preload (it imports only the two Electron objects you pass), which keeps it sandbox-safe.

## Renderer

```ts
import { connect } from "@lucida-analytics/electron/renderer";

const lucida = connect({ screen: "editor", autocapture: true });
lucida.capture("note_saved", { words: 120 });
if (await lucida.isFeatureEnabled("ai-summary")) showSummary();
```

`autocapture` (default off) runs the browser SDK's DOM autocapture (clicks, changes, submits, copy, outbound links,
rage and dead clicks) and sends each event over the bridge. Pageview tracking stays off: send `screen()` instead.
Renderer events carry `$process_type: "renderer"`.

## Utility processes

```ts
// main
const child = utilityProcess.fork(join(__dirname, "indexer.js"));
lucida.attachUtilityProcess(child);

// indexer.js
import { connectUtility } from "@lucida-analytics/electron/utility";
const lucida = connectUtility();
lucida.capture("index_built", { files: 812 });
```

## Flags

Flags are fetched in the main process (`POST /v1/flags`, after consent) and cached in `lucida.json`, so a cold start
has the last values offline. They reload after `identify`, `reset` and `group`. Each flag value sends one
`$feature_flag_called`, whichever process reads it first. `getFlag`, `isFeatureEnabled`, `getFlagPayload`, `getFlags`,
`reloadFlags` in main; the same (async) on the bridge.

## API

Main client: `capture`, `screen`, `identify`, `alias`, `group`, `register`, `reset`, `optIn`, `optOut`, `setConsent`,
`isOptedOut`, flag reads, `registerWindow`, `attachUtilityProcess`, `flush`, `shutdown`. Bridge, renderer and utility:
`capture`, `screen`, `identify`, `alias`, `group`, `register`, `reset`, `optIn`, `optOut`, `getFlag`, `getFlagPayload`,
`getFlags`, `distinctId`, `flush` (renderer adds `isFeatureEnabled` and `stop`).
