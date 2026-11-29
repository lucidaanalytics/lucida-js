import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronMainLike, IpcEventLike } from "../src/index.js";

type Handler = (event: IpcEventLike, ...args: unknown[]) => unknown;

export function fakeElectron(version = "1.2.0", dir = mkdtempSync(join(tmpdir(), "lucida-electron-"))) {
  const handlers = new Map<string, Handler>();
  const appEvents = new Map<string, Array<() => void>>();
  const destroyed = new Map<number, () => void>();
  let focused: unknown = {};
  const electron: ElectronMainLike = {
    app: {
      getPath: () => dir,
      getVersion: () => version,
      getName: () => "Notes",
      on: (ev, fn) => void appEvents.set(ev, [...(appEvents.get(ev) ?? []), fn]),
    },
    ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn), removeHandler: (ch) => void handlers.delete(ch) },
    BrowserWindow: { getFocusedWindow: () => focused },
  };
  return {
    electron,
    dir,
    window: (id: number) => ({ webContents: { id, once: (_e: "destroyed", fn: () => void) => void destroyed.set(id, fn) } }),
    destroy: (id: number) => destroyed.get(id)?.(),
    invoke: (senderId: number, url: string | null, msg: unknown) =>
      Promise.resolve(handlers.get("lucida:call")!({ sender: { id: senderId }, senderFrame: url === null ? null : { url } }, msg)),
    fire: (ev: string) => appEvents.get(ev)?.forEach((f) => f()),
    setFocused: (w: unknown) => (focused = w),
    hasHandler: () => handlers.has("lucida:call"),
  };
}

export function recorder() {
  const batches: Array<{ batch: Array<{ event: string; distinct_id?: string; properties: Record<string, unknown> }> }> = [];
  return {
    events: () => batches.flatMap((b) => b.batch),
    transport: { send: async (_u: string, body: string) => (batches.push(JSON.parse(body)), { status: 200 }) },
  };
}

export const flagsFetch = (flags: Record<string, unknown>) =>
  (async () => new Response(JSON.stringify({ flags }), { status: 200 })) as unknown as typeof fetch;
export const noFlags = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
