import type { LucidaPluginOptions } from "@lucida-analytics/vue";
import type { LucidaServerConfig } from "./runtime/server.js";

/** Module options. `apiKey` is a public key (safe in client bundles); `options` is the browser SDK config. */
export type LucidaModuleOptions = Pick<LucidaPluginOptions, "apiKey" | "options" | "bootstrapFlags"> & {
  /**
   * Server client (Nitro): private, kept in `runtimeConfig.lucida` (`NUXT_LUCIDA_SERVER_KEY` overrides the key).
   * Set it to get `useLucidaServer()` in server routes with the browser's ids on every request; leave it out for none.
   */
  server?: LucidaServerConfig;
};

/** The slice of the Nuxt instance the module touches (Nuxt >= 3.8), typed locally so `nuxt` stays an optional peer. */
export interface NuxtLike {
  options: {
    plugins: Array<string | { src: string; mode?: "all" | "client" | "server" }>;
    runtimeConfig: { public: Record<string, unknown>; [key: string]: unknown };
    build: { transpile: Array<string | RegExp> };
    nitro?: { plugins?: string[] };
  };
  hook(name: "imports:extend", fn: (imports: Array<{ name: string; from: string }>) => void): void;
}

export const COMPOSABLES = ["useLucida", "useCapture", "useFlag", "useFlagPayload", "useActiveFlags", "useConsent"] as const;

/**
 * Nuxt module (a plain `(options, nuxt)` function, which Nuxt accepts): `modules: [[lucidaModule, { apiKey }]]`.
 * Registers the runtime plugin, puts the options in `runtimeConfig.public.lucida` (so `NUXT_PUBLIC_LUCIDA_API_KEY`
 * overrides it per environment) and auto-imports the @lucida-analytics/vue composables. With `server`, it also puts that
 * config in the private `runtimeConfig.lucida` and registers the Nitro plugin (one @lucida-analytics/node client).
 */
export function lucidaModule(options: LucidaModuleOptions, nuxt: NuxtLike): void {
  const { server, ...client } = options;
  const pub = nuxt.options.runtimeConfig.public;
  pub.lucida = { ...(pub.lucida as object | undefined), ...client };
  if (server) {
    const rc = nuxt.options.runtimeConfig;
    rc.lucida = { ...(rc.lucida as object | undefined), ...server };
    nuxt.options.nitro ??= {};
    (nuxt.options.nitro.plugins ??= []).push("@lucida-analytics/nuxt/runtime/nitro-plugin");
  }
  nuxt.options.plugins.push({ src: "@lucida-analytics/nuxt/runtime/plugin", mode: "all" });
  nuxt.options.build.transpile.push(/@lucida-analytics\//);
  nuxt.hook("imports:extend", (imports) => {
    for (const name of COMPOSABLES) imports.push({ name, from: "@lucida-analytics/vue" });
  });
}
