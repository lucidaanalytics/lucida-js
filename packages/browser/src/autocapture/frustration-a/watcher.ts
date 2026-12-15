import type { Host } from "../../types.js";

export type Response = { ms: number | null; kind?: "dom" | "nav" | "net-start" | "net-done" };

interface Pending {
  el: Element;
  t0: number;
  href: string;
  startCounts: boolean;
  done(r: Response): void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ResponseWatcher {
  /**
   * Calls `done` once: with the first response to an action on `el` (navigation, a DOM change near it of >3 nodes or
   * an attribute, a network completion, and with `startCounts` a request starting), or `{ms: null}` after `timeoutMs`.
   */
  watch(el: Element, timeoutMs: number, startCounts: boolean, done: (r: Response) => void): void;
  /** Called when the pathname changes (SPA route) or the page hides. */
  onRoute(fn: () => void): void;
  stop(): void;
}

/** The one shared response watcher: MutationObserver + fetch/XHR hooks + navigation, used by dead_enter, submit_no_response, slow_response. */
export function startResponseWatcher(host: Host): ResponseWatcher {
  const pending = new Set<Pending>();
  const routeFns: Array<() => void> = [];
  let path = location.pathname;
  let poll: ReturnType<typeof setInterval> | undefined;

  const settle = (p: Pending, r: Response): void => {
    if (!pending.delete(p)) return;
    clearTimeout(p.timer);
    if (!pending.size && poll) (clearInterval(poll), (poll = undefined));
    p.done(r);
  };
  const signal = (kind: NonNullable<Response["kind"]>, near?: (p: Pending) => boolean, startedAt?: number): void => {
    for (const p of [...pending]) {
      if (kind === "net-start" && !p.startCounts) continue;
      if (startedAt !== undefined && startedAt < p.t0) continue;
      if (near && !near(p)) continue;
      settle(p, { ms: Date.now() - p.t0, kind });
    }
  };
  const checkRoute = (): void => {
    if (location.pathname !== path) {
      path = location.pathname;
      for (const f of routeFns) f();
    }
    signal("nav", (p) => p.href !== location.href);
  };

  const scope = (el: Element): Element => el.closest("form,dialog,[role=dialog],main,section") ?? el.parentElement ?? el;
  const mo = new MutationObserver((records) => {
    signal("dom", (p) => {
      const sc = scope(p.el);
      let nodes = 0;
      for (const r of records) {
        if (!sc.contains(r.target) && !r.target.contains(p.el)) continue;
        if (r.type !== "childList") return true;
        nodes += r.addedNodes.length + r.removedNodes.length;
      }
      return nodes > 3;
    });
    checkRoute();
  });
  mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  const apiHost = host.config.apiHost;
  const skip = (u: string): boolean => !!apiHost && u.startsWith(apiHost);
  const realFetch = window.fetch;
  const wrappedFetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const p = realFetch.call(this, input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (skip(url)) return p;
    const t = Date.now();
    signal("net-start", undefined, t);
    const end = (): void => signal("net-done", undefined, t);
    p.then(end, end);
    return p;
  } as typeof fetch;
  window.fetch = wrappedFetch;
  const proto = XMLHttpRequest.prototype;
  const realSend = proto.send;
  const realOpen = proto.open;
  const urls = new WeakMap<XMLHttpRequest, string>();
  proto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    urls.set(this, String(url));
    return (realOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof realOpen;
  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    if (!skip(urls.get(this) ?? "")) {
      const t = Date.now();
      signal("net-start", undefined, t);
      this.addEventListener("loadend", () => signal("net-done", undefined, t));
    }
    return realSend.call(this, body);
  };

  const onHide = (): void => {
    signal("nav");
    for (const f of routeFns) f();
  };
  window.addEventListener("popstate", checkRoute);
  window.addEventListener("hashchange", checkRoute);
  window.addEventListener("pagehide", onHide);

  return {
    watch(el, timeoutMs, startCounts, done) {
      const p: Pending = { el, t0: Date.now(), href: location.href, startCounts, done, timer: setTimeout(() => settle(p, { ms: null }), timeoutMs) };
      pending.add(p);
      poll ??= setInterval(checkRoute, 250); // pushState is not observable without patching history: poll while something waits
    },
    onRoute: (fn) => void routeFns.push(fn),
    stop() {
      mo.disconnect();
      if (window.fetch === wrappedFetch) window.fetch = realFetch;
      if (proto.send !== realSend) proto.send = realSend;
      if (proto.open !== realOpen) proto.open = realOpen;
      window.removeEventListener("popstate", checkRoute);
      window.removeEventListener("hashchange", checkRoute);
      window.removeEventListener("pagehide", onHide);
      if (poll) clearInterval(poll);
      for (const p of pending) clearTimeout(p.timer);
      pending.clear();
    },
  };
}
