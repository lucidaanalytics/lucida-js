// Main-process barrel (also `@lucida-analytics/electron/main`). Preload, renderer and utility code import their own
// subpaths so no Node or DOM code leaks across process types.
export { createClient, dispatch, LIB, LIB_VERSION } from "./main.js";
export type { ElectronClient, ElectronConfig } from "./main.js";
export { CHANNEL, parseOp, urlAllowed } from "./protocol.js";
export type { Op, Reply } from "./protocol.js";
export { fileStorage, STORAGE_FILE } from "./storage.js";
export type {
  AppLike, BrowserWindowLike, ContextBridgeLike, ElectronMainLike, IpcEventLike, IpcMainLike, IpcRendererLike, ParentPortLike,
  UtilityProcessLike, WebContentsLike,
} from "./electron.js";
