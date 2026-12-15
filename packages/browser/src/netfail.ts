/** A failed fetch/XHR, kept only as metadata: never a body or a header. */
export interface FailedRequest {
  at: number;
  request_url: string;
  request_method: string;
  /** 0 for a network error. */
  response_status: number;
  /** Script URL that made the call, when the stack shows one outside the SDK. */
  request_initiator?: string;
}

const MAX = 20;
const KEEP_MS = 10_000;
const FRAME_URL = /((?:https?|file|chrome-extension|moz-extension|safari-web-extension):\/\/[^\s()]+?):\d+(?::\d+)?\)?\s*$/;

/** Origin + path of `raw` (query string and fragment dropped); `undefined` when it cannot be parsed. */
export function bareUrl(raw: string): string | undefined {
  try {
    const u = new URL(raw, location.href);
    return u.origin + u.pathname;
  } catch {
    return undefined;
  }
}

/** First stack frame whose script is not the SDK's own (the SDK's file is the file of the frame that called this). */
function initiator(): string | undefined {
  const urls = (new Error().stack ?? "").split("\n").map((l) => FRAME_URL.exec(l)?.[1]);
  const self = urls.find(Boolean);
  const first = urls.find((u) => u && u !== self);
  return first && bareUrl(first);
}

/**
 * Remembers the last 20 failed requests (status >= 400, or a network error) for 10 s. Wraps fetch and XHR with its
 * own undo, apart from `patchRequests`. Requests to `skipPrefix` (the Lucida api host) are never recorded.
 * Returns `recent()` (newest last) and the undo.
 */
export function observeFailures(skipPrefix: string): { recent: () => FailedRequest[]; stop: () => void } {
  const log: FailedRequest[] = [];
  const record = (rawUrl: string, method: string, status: number, from: string | undefined): void => {
    const request_url = bareUrl(rawUrl);
    if (!request_url || (skipPrefix && rawUrl.startsWith(skipPrefix))) return;
    const at = Date.now();
    log.push({ at, request_url, request_method: method.toUpperCase(), response_status: status, ...(from ? { request_initiator: from } : {}) });
    while (log.length > MAX || (log[0] && at - log[0].at > KEEP_MS)) log.shift();
  };

  const realFetch = window.fetch;
  const wrappedFetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const from = initiator();
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const p = realFetch.call(this, input, init);
    p.then(
      (r) => void (r.status >= 400 && record(url, method, r.status, from)),
      () => record(url, method, 0, from),
    );
    return p;
  } as typeof fetch;
  window.fetch = wrappedFetch;

  const proto = XMLHttpRequest.prototype;
  const { open, send } = proto;
  const meta = new WeakMap<XMLHttpRequest, { url: string; method: string }>();
  proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    meta.set(this, { url: String(url), method });
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof open;
  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this);
    if (m) {
      const from = initiator();
      this.addEventListener("loadend", () => {
        if (this.status >= 400 || this.status === 0) record(m.url, m.method, this.status, from);
      });
    }
    return send.call(this, body);
  };

  return {
    recent: () => log.filter((r) => Date.now() - r.at <= KEEP_MS),
    stop: () => {
      if (window.fetch === wrappedFetch) window.fetch = realFetch;
      proto.open = open;
      proto.send = send;
    },
  };
}

/**
 * The failed request an error most likely came from: within 3 s before `now`; when the message names a 4xx/5xx
 * status ("403"), the latest one with that status, else the latest of all.
 */
export function matchFailure(recent: readonly FailedRequest[], message: string, now = Date.now()): FailedRequest | undefined {
  const near = recent.filter((r) => r.at <= now && now - r.at <= 3000);
  const status = /\b([45]\d\d)\b/.exec(message)?.[1];
  return (status && [...near].reverse().find((r) => r.response_status === Number(status))) || near[near.length - 1];
}
