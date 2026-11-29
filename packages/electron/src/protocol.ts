// Calls from preload bridges and utility processes to the main-process client. The main process treats every one as
// untrusted input: parseOp checks the shape before anything runs.
import type { FlagValue, Props } from "@lucida-analytics/sdk-core";

export const CHANNEL = "lucida:call";
export const TAG = "__lucida";

export type Op =
  | { op: "capture"; event: string; props?: Props }
  | { op: "screen"; name: string; props?: Props }
  | { op: "identify"; id: string; set?: Props; setOnce?: Props }
  | { op: "alias"; alias: string }
  | { op: "group"; type: string; key: string; props?: Props }
  | { op: "register"; props: Props }
  | { op: "reset" }
  | { op: "optIn" }
  | { op: "optOut" }
  | { op: "flag"; key: string }
  | { op: "payload"; key: string }
  | { op: "flags" }
  | { op: "distinctId" }
  | { op: "flush" };

export type Reply = { ok: true; value?: FlagValue | Record<string, FlagValue> | string | unknown } | { ok: false; error: string };

const MAX_STR = 1000;
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_STR;
const props = (v: unknown): v is Props => typeof v === "object" && v !== null && !Array.isArray(v);
const optProps = (v: unknown): boolean => v === undefined || props(v);

/** The op when `m` is a well-formed call, else undefined. Extra fields are dropped. */
export function parseOp(m: unknown): Op | undefined {
  if (!props(m) || typeof m["op"] !== "string") return undefined;
  const { op, event, name, id, alias, type, key, props: pr, set, setOnce } = m;
  if (!optProps(pr) || !optProps(set) || !optProps(setOnce)) return undefined;
  const P = pr === undefined ? {} : { props: pr as Props };
  switch (op) {
    case "capture": return str(event) ? { op, event, ...P } : undefined;
    case "screen": return str(name) ? { op, name, ...P } : undefined;
    case "identify":
      return str(id) ? { op, id, ...(set === undefined ? {} : { set: set as Props }), ...(setOnce === undefined ? {} : { setOnce: setOnce as Props }) } : undefined;
    case "alias": return str(alias) ? { op, alias } : undefined;
    case "group": return str(type) && str(key) ? { op, type, key, ...P } : undefined;
    case "register": return pr === undefined ? undefined : { op, props: pr as Props };
    case "flag":
    case "payload": return str(key) ? { op, key } : undefined;
    case "reset":
    case "optIn":
    case "optOut":
    case "flags":
    case "distinctId":
    case "flush": return { op };
    default: return undefined;
  }
}

/**
 * True when `url` is allowed by one of the patterns: a RegExp, or a string that is the URL itself or a prefix ending
 * at a path boundary (`https://app.example.com` allows `https://app.example.com/x`, never `https://app.example.com.evil`).
 */
export function urlAllowed(url: string | undefined, allowed: ReadonlyArray<string | RegExp>): boolean {
  if (!url) return false;
  return allowed.some((a) => {
    if (typeof a !== "string") return a.test(url);
    const prefix = /[/:]$/.test(a) ? a : `${a}/`;
    return url === a || url.startsWith(prefix);
  });
}
