// Subpath `@lucida-analytics/electron/utility`: inside a utility process (`utilityProcess.fork`). Calls go over
// `process.parentPort` to the main client, which serves them once main called `client.attachUtilityProcess(child)`.
import type { ParentPortLike } from "./electron.js";
import { makeBridge, unwrap } from "./preload.js";
import type { LucidaBridge } from "./preload.js";
import { TAG } from "./protocol.js";
import type { Reply } from "./protocol.js";

/** Same API as the preload bridge. `port` defaults to `process.parentPort`. */
export function connectUtility(port?: ParentPortLike): LucidaBridge {
  const p = port ?? (process as unknown as { parentPort?: ParentPortLike }).parentPort;
  if (!p) throw new Error("@lucida-analytics/electron/utility: no process.parentPort; use it inside utilityProcess.fork()");
  let seq = 0;
  const waiting = new Map<number, (r: Reply) => void>();
  p.on("message", (e) => {
    const m = e.data as { [TAG]?: unknown; id?: unknown; reply?: Reply } | null;
    if (!m || m[TAG] !== 1 || typeof m.id !== "number" || !m.reply) return; // the app's own messages
    waiting.get(m.id)?.(m.reply);
    waiting.delete(m.id);
  });
  return makeBridge(
    (op) =>
      new Promise((resolve) => {
        const id = ++seq;
        waiting.set(id, (r) => resolve(unwrap(r)));
        p.postMessage({ ...op, [TAG]: 1, id });
      }),
  );
}
