import type { Storage } from "@lucida-analytics/sdk-core";

const KEY = "lc_replay_new_user";

/**
 * New-user recording: after the trigger event, the next N sessions bypass sampling. Stored as `{n, sid}`:
 * `n` sessions still to record, `sid` the session already accounted for (every page of it records, no re-count).
 */
export function newUserStore(storage: Storage) {
  const read = (): { n: number; sid: string } | undefined => {
    try {
      const v = JSON.parse(storage.get(KEY) ?? "null") as { n?: unknown; sid?: unknown } | null;
      return v && typeof v.n === "number" && typeof v.sid === "string" ? { n: v.n, sid: v.sid } : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    /** The trigger event happened in session `sid`: the next `n` sessions record. Caller checks replay consent. */
    arm(n: number, sid: string): void {
      storage.set(KEY, JSON.stringify({ n, sid }));
    },
    /** True when session `sid` records regardless of sampling; claims a remaining session on its first page. */
    bypass(sid: string): boolean {
      const v = read();
      if (!v) return false;
      if (v.sid === sid) return true;
      if (v.n <= 0) return false;
      storage.set(KEY, JSON.stringify({ n: v.n - 1, sid }));
      return true;
    },
  };
}
