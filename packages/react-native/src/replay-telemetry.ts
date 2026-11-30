/**
 * Replay-only network and console entries in the browser recorder's shapes (`replay/network.ts`, `console.ts`):
 * method, redacted URL, status and timing, never headers or bodies; log text withheld under masking.
 */
export const MAX_LOG_CHARS = 1000;

export type TelemetryEntry = { tag: "network" | "console"; payload: Record<string, unknown> };

/** Scheme, host, port and path; query keys kept with empty values; user info and fragment dropped. "" when unparseable. */
export function redactUrl(raw: string): string {
  const m = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/?#]*@)?([^/?#]*)([^?#]*)(?:\?([^#]*))?/i.exec(raw);
  if (!m) return "";
  const keys = (m[4] ?? "")
    .split("&")
    .filter(Boolean)
    .map((p) => (p.includes("=") ? `${p.slice(0, p.indexOf("="))}=` : p))
    .join("&");
  return `${m[1]!.toLowerCase()}://${m[2]}${m[3]}${keys ? `?${keys}` : ""}`;
}

export function networkEntry(method: string, url: string, status: number, start: number, duration: number, type: string): TelemetryEntry {
  return { tag: "network", payload: { method: method.toUpperCase(), url: redactUrl(url), status, start, duration: Math.max(0, duration), type } };
}

export function consoleEntry(level: string, args: readonly unknown[], masked: boolean): TelemetryEntry {
  const text = args.map((a) => (typeof a === "string" ? a : safeJson(a))).join(" ");
  return { tag: "console", payload: { level, args: [masked ? "[masked]" : text.slice(0, MAX_LOG_CHARS)] } };
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

const hostOf = (url: string): string => /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]*)/i.exec(url)?.[1]?.toLowerCase() ?? "";

export interface TelemetryOptions {
  network: boolean;
  logs: boolean;
  maskLogs: boolean;
  /** The Lucida host: its requests are never recorded. */
  apiHost: string;
  emit: (e: TelemetryEntry) => void;
  now: () => number;
  /** Where `fetch`, `XMLHttpRequest` and `console` live (tests pass their own). Default `globalThis`. */
  target?: Record<string, unknown>;
}

type Patchable = Record<string, unknown> & {
  fetch?: typeof fetch;
  XMLHttpRequest?: { prototype: { open: (...a: unknown[]) => void; send: (...a: unknown[]) => void } };
  console?: Record<string, (...a: unknown[]) => void>;
};

/** Wraps fetch, XMLHttpRequest and console on the target; returns the undo. The app's calls behave exactly as before. */
export function installTelemetry(o: TelemetryOptions): () => void {
  const g = (o.target ?? (globalThis as unknown as Record<string, unknown>)) as Patchable;
  const own = hostOf(o.apiHost);
  const record = (method: string, url: string, status: number, start: number, type: string): void => {
    if (hostOf(url) !== own) o.emit(networkEntry(method, url, status, start, o.now() - start, type));
  };
  const undo: Array<() => void> = [];
  if (o.network && typeof g.fetch === "function") {
    const orig = g.fetch;
    const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
      const start = o.now();
      try {
        const r = await orig(input, init);
        record(method, url, r.status, start, "fetch");
        return r;
      } catch (e) {
        record(method, url, 0, start, "fetch");
        throw e;
      }
    };
    g.fetch = wrapped as typeof fetch;
    undo.push(() => (g.fetch = orig));
  }
  const xhr = g.XMLHttpRequest?.prototype;
  if (o.network && xhr) {
    const { open, send } = xhr;
    type Tracked = { _lc?: { method: string; url: string }; status?: number; addEventListener?: (t: string, f: () => void) => void };
    xhr.open = function (this: Tracked, ...a: unknown[]) {
      this._lc = { method: String(a[0] ?? "GET"), url: String(a[1] ?? "") };
      open.apply(this, a);
    };
    xhr.send = function (this: Tracked, ...a: unknown[]) {
      const info = this._lc;
      const start = o.now();
      if (info) this.addEventListener?.("loadend", () => record(info.method, info.url, this.status ?? 0, start, "xmlhttprequest"));
      send.apply(this, a);
    };
    undo.push(() => {
      xhr.open = open;
      xhr.send = send;
    });
  }
  const con = g.console;
  let inLog = false;
  if (o.logs && con) {
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      const orig = con[level];
      if (typeof orig !== "function") continue;
      con[level] = (...args: unknown[]) => {
        orig.apply(con, args);
        if (inLog) return; // a log written while recording one is not recorded again
        inLog = true;
        try {
          o.emit(consoleEntry(level === "debug" ? "log" : level, args, o.maskLogs));
        } finally {
          inLog = false;
        }
      };
      undo.push(() => (con[level] = orig));
    }
  }
  return () => {
    for (const u of undo.reverse()) u();
  };
}
