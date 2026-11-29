import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Storage } from "@lucida-analytics/sdk-core";

export const STORAGE_FILE = "lucida.json";

/**
 * A JSON file (`<userData>/lucida.json`) as the core's synchronous Storage: read once at start, served from memory,
 * written behind (one write per tick, tmp file then rename so a crash never leaves half a file). The core wraps it in
 * its consent gate, so nothing reaches disk before analytics consent.
 */
export function fileStorage(dir: string): Storage & { flushSync(): void } {
  const path = join(dir, STORAGE_FILE);
  let data: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (parsed && typeof parsed === "object") for (const [k, v] of Object.entries(parsed)) if (typeof v === "string") data[k] = v;
  } catch {
    data = {}; // first run or corrupt file: start empty
  }
  let dirty = false;
  const flushSync = (): void => {
    if (!dirty) return;
    dirty = false;
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(data));
      renameSync(`${path}.tmp`, path);
    } catch {
      /* read-only or full disk: keep the in-memory state */
    }
  };
  const later = (): void => {
    if (dirty) return;
    dirty = true;
    setTimeout(flushSync, 0);
  };
  return {
    get: (k) => data[k] ?? null,
    set(k, v) {
      data[k] = v;
      later();
    },
    remove(k) {
      if (!(k in data)) return;
      delete data[k];
      later();
    },
    flushSync,
  };
}
