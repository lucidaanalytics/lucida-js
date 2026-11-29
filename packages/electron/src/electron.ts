// The slices of Electron's API the SDK touches, typed locally so `electron` is never imported by the package: the app
// passes its own `app`, `ipcMain`, `contextBridge`, `ipcRenderer` (and nothing works differently in tests).

export interface AppLike {
  getPath(name: "userData"): string;
  getVersion(): string;
  getName?(): string;
  getLocale?(): string;
  on(event: "browser-window-blur" | "browser-window-focus" | "before-quit", fn: () => void): unknown;
}

/** What `ipcMain.handle` hands the listener: who sent it, and from which frame (null once the frame navigated away). */
export interface IpcEventLike {
  sender: { id: number };
  senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
  handle(channel: string, fn: (event: IpcEventLike, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface WebContentsLike {
  id: number;
  once(event: "destroyed", fn: () => void): unknown;
}

export interface BrowserWindowLike {
  webContents: WebContentsLike;
}

export interface ElectronMainLike {
  app: AppLike;
  ipcMain: IpcMainLike;
  /** `BrowserWindow`, for "is any window still focused" (the `$app_backgrounded` check). */
  BrowserWindow?: { getFocusedWindow(): unknown };
}

export interface ContextBridgeLike {
  exposeInMainWorld(key: string, api: unknown): void;
}

export interface IpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** An Electron `UtilityProcess` seen from main. */
export interface UtilityProcessLike {
  on(event: "message", fn: (msg: unknown) => void): unknown;
  postMessage(msg: unknown): void;
}

/** `process.parentPort` inside a utility process. */
export interface ParentPortLike {
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  postMessage(msg: unknown): void;
}
