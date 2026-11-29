import { Lucida, requestContextInit, withContext } from "@lucida-analytics/node";
import type { HeaderBag, LucidaOptions, RequestContextOptions } from "@lucida-analytics/node";

/** Private `runtimeConfig.lucida` (server only): the secret key never reaches the client bundle. */
export interface LucidaServerConfig {
  /** Server key (`lc_sk_`): capture plus local flag evaluation. Falls back to the public key when unset. */
  serverKey?: string;
  host?: string;
  /** Extra @lucida-analytics/node options (flushAt, featureFlagsPollingIntervalMs, ...). */
  options?: LucidaOptions;
  /** Request context options (requestFilter, trustProxy, extraProperties). */
  requestContext?: RequestContextOptions;
}

/** The h3 event slice the plugin reads (h3 1.x: `event.headers` is a Headers, `event.node.req` the Node request). */
export interface H3EventLike {
  method?: string;
  path?: string;
  headers?: HeaderBag;
  node?: { req: { method?: string; url?: string; headers: HeaderBag; socket?: { remoteAddress?: string | undefined } } };
}

/** The Nitro app slice the plugin touches (Nitro 2.x). */
export interface NitroAppLike {
  h3App: { handler: (event: H3EventLike) => unknown };
  hooks: { hook(name: "close", fn: () => Promise<void> | void): unknown };
}

let current: Lucida | undefined;

/** The server client, for Nitro server routes and API handlers. Undefined until the Nitro plugin ran (or with no key). */
export const useLucidaServer = (): Lucida | undefined => current;

function initOf(event: H3EventLike, o: RequestContextOptions | undefined) {
  const req = event.node?.req;
  const headers = event.headers ?? req?.headers ?? {};
  const path = event.path ?? req?.url ?? "";
  const host = typeof (headers as { get?: unknown }).get === "function" ? (headers as Headers).get("host") : (headers as Record<string, string | undefined>)["host"];
  return requestContextInit(
    {
      headers,
      method: event.method ?? req?.method,
      path: path.split("?")[0],
      url: host ? `http://${host}${path}` : undefined,
      remoteAddr: req?.socket?.remoteAddress,
    },
    o,
  );
}

/**
 * Wire one @lucida-analytics/node client into a Nitro app: every request runs inside a fresh `withContext`, so
 * `useLucidaServer()?.capture({ event })` picks up the browser's distinct and session id from the tracing headers;
 * the queue is flushed and shut down in the Nitro `close` hook. No key: nothing is wired.
 */
export function setupLucidaNitro(nitroApp: NitroAppLike, cfg: LucidaServerConfig, publicKey?: string): Lucida | undefined {
  const key = cfg.serverKey ?? publicKey;
  if (!key) return undefined;
  const client = new Lucida(key, {
    ...(cfg.host ? { host: cfg.host } : {}),
    ...(key.startsWith("lc_sk_") ? { secretKey: key } : {}),
    ...cfg.options,
  });
  current = client;
  const inner = nitroApp.h3App.handler;
  nitroApp.h3App.handler = (event) => {
    if (cfg.requestContext?.requestFilter && !cfg.requestContext.requestFilter(event)) return inner(event);
    return withContext(initOf(event, cfg.requestContext), () => inner(event), { fresh: true });
  };
  nitroApp.hooks.hook("close", async () => {
    await client.shutdown();
    if (current === client) current = undefined;
  });
  return client;
}
