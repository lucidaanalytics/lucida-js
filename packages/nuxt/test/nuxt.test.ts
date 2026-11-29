import { createApp } from "vue";
import { describe, expect, it } from "vitest";
import { COMPOSABLES, lucidaModule, lucidaPlugin, setupLucidaNitro, useLucida, useLucidaServer } from "../src/index.js";
import type { H3EventLike, NitroAppLike, NuxtLike } from "../src/index.js";

function fakeNuxt() {
  const hooks: Record<string, (i: Array<{ name: string; from: string }>) => void> = {};
  const nuxt: NuxtLike = {
    options: { plugins: [], runtimeConfig: { public: {} }, build: { transpile: [] } },
    hook: (n, fn) => void (hooks[n] = fn),
  };
  return { nuxt, hooks };
}

describe("@lucida-analytics/nuxt", () => {
  it("module registers the plugin, runtime config, transpile rule and composable auto-imports", () => {
    const { nuxt, hooks } = fakeNuxt();
    lucidaModule({ apiKey: "lc_pk_x", options: { disabled: true } }, nuxt);
    expect(nuxt.options.runtimeConfig.public.lucida).toEqual({ apiKey: "lc_pk_x", options: { disabled: true } });
    const plugin = nuxt.options.plugins[0] as { src: string; mode: string };
    expect(plugin.src).toBe("@lucida-analytics/nuxt/runtime/plugin");
    expect(plugin.mode).toBe("all");
    expect(nuxt.options.build.transpile.some((t) => t instanceof RegExp && t.test("@lucida-analytics/vue"))).toBe(true);
    const imports: Array<{ name: string; from: string }> = [];
    hooks["imports:extend"]!(imports);
    expect(imports.map((i) => i.name)).toEqual([...COMPOSABLES]);
  });

  it("module keeps existing public.lucida values (env overrides) and lets options win only where given", () => {
    const { nuxt } = fakeNuxt();
    nuxt.options.runtimeConfig.public.lucida = { apiKey: "from-env", bootstrapFlags: { a: true } };
    lucidaModule({ options: { debug: true } }, nuxt);
    expect(nuxt.options.runtimeConfig.public.lucida).toEqual({ apiKey: "from-env", bootstrapFlags: { a: true }, options: { debug: true } });
  });

  it("plugin installs the Vue plugin from runtime config; composables work and the client is inert with no key", () => {
    const vueApp = createApp({ render: () => null });
    lucidaPlugin({ vueApp, $config: { public: {} } });
    let got: unknown = "unset";
    vueApp.runWithContext(() => void (got = useLucida()));
    expect(got).toBeNull();
    const app2 = createApp({ render: () => null });
    lucidaPlugin({ vueApp: app2, $config: { public: { lucida: { apiKey: "lc_pk_x", options: { disabled: true, persistence: "memory" } } } } });
    app2.runWithContext(() => void (got = useLucida()));
    expect(got).not.toBeNull();
  });

  it("module with server config fills private runtime config and registers the Nitro plugin; public config stays key-free", () => {
    const { nuxt } = fakeNuxt();
    lucidaModule({ apiKey: "lc_pk_x", server: { serverKey: "lc_sk_y", host: "https://h" } }, nuxt);
    expect(nuxt.options.runtimeConfig["lucida"]).toEqual({ serverKey: "lc_sk_y", host: "https://h" });
    expect(nuxt.options.runtimeConfig.public.lucida).toEqual({ apiKey: "lc_pk_x" });
    expect(nuxt.options.nitro?.plugins).toEqual(["@lucida-analytics/nuxt/runtime/nitro-plugin"]);
    const plain = fakeNuxt().nuxt;
    lucidaModule({ apiKey: "lc_pk_x" }, plain);
    expect(plain.options.nitro).toBeUndefined();
  });

  it("Nitro setup runs each request in a fresh context from the tracing headers and shuts down on close", async () => {
    let close: (() => Promise<void> | void) | undefined;
    const app: NitroAppLike = {
      h3App: { handler: () => useLucidaServer()?.capture({ event: "server_hit" }) },
      hooks: { hook: (_n, fn) => void (close = fn) },
    };
    const client = setupLucidaNitro(app, { serverKey: "lc_sk_y", options: { testMode: { fixture: [] } } })!;
    expect(useLucidaServer()).toBe(client);
    const event: H3EventLike = {
      method: "GET",
      path: "/api/x?q=1",
      headers: new Headers({ host: "shop.test", "x-lucida-distinct-id": "u-1", "x-lucida-session-id": "s-1" }),
    };
    await app.h3App.handler(event);
    const e = client.captured[0]!;
    expect(e.distinct_id).toBe("u-1");
    expect(e.properties).toMatchObject({ $session_id: "s-1", $request_path: "/api/x", $request_method: "GET", $current_url: "http://shop.test/api/x?q=1" });
    await close!();
    expect(useLucidaServer()).toBeUndefined();
    expect(setupLucidaNitro(app, {})).toBeUndefined();
  });
});
