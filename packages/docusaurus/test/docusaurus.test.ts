import { afterEach, describe, expect, it } from "vitest";
import lucidaPlugin, { initScript, validateOptions } from "../src/index.js";
import { onRouteDidUpdate } from "../src/client.js";

const env = process.env.NODE_ENV;
afterEach(() => {
  process.env.NODE_ENV = env;
  delete (globalThis as { window?: unknown }).window;
});

describe("docusaurus plugin", () => {
  it("rejects a missing or secret key and bad hosts", () => {
    expect(() => validateOptions({ options: {} })).toThrow(/apiKey/);
    expect(() => validateOptions({ options: { apiKey: "lc_sk_x" } })).toThrow(/public key/);
    expect(() => validateOptions({ options: { apiKey: "lc_pk_x", apiHost: "capture.example.com" } })).toThrow(/apiHost/);
  });

  it("injects the loader in production only, unless enableInDevelopment", () => {
    process.env.NODE_ENV = "development";
    expect(lucidaPlugin({}, { apiKey: "lc_pk_x" }).injectHtmlTags().headTags).toEqual([]);
    expect(lucidaPlugin({}, { apiKey: "lc_pk_x" }).getClientModules()).toEqual([]);
    expect(lucidaPlugin({}, { apiKey: "lc_pk_x", enableInDevelopment: true }).injectHtmlTags().headTags).toHaveLength(2);
    process.env.NODE_ENV = "production";
    const p = lucidaPlugin({}, { apiKey: "lc_pk_x", appHost: "https://cdn.example.com/" });
    const [init, loader] = p.injectHtmlTags().headTags;
    expect(init?.innerHTML).toContain('["init","lc_pk_x",{"consent":{"mode":"opt_in"}}]');
    expect(loader?.attributes).toEqual({ async: true, src: "https://cdn.example.com/lucida.js" });
    expect(p.getClientModules()[0]).toMatch(/client$/);
  });

  it("passes config through, sets apiHost and escapes </script>", () => {
    const s = initScript({ apiKey: "lc_pk_x", apiHost: "https://c.example.com", config: { consent: { mode: "opt_out" }, uiHost: "</script>" } });
    expect(s).toContain('"apiHost":"https://c.example.com"');
    expect(s).toContain('"mode":"opt_out"');
    expect(s).not.toContain("</script>");
    expect(s).toContain('{"routePageviews":false}');
    expect(initScript({ apiKey: "lc_pk_x", config: { capturePageview: true } })).toContain('{"routePageviews":true}');
  });

  it("client module captures on pathname change only when it owns route pageviews", () => {
    const w: { __LUCIDA_DOCUSAURUS__?: { routePageviews: boolean }; lucidaQueue?: unknown[][] } = {};
    (globalThis as { window?: unknown }).window = w;
    const a = { pathname: "/docs/a" };
    const b = { pathname: "/docs/b" };
    w.__LUCIDA_DOCUSAURUS__ = { routePageviews: false };
    onRouteDidUpdate({ location: b, previousLocation: a });
    expect(w.lucidaQueue).toBeUndefined(); // SDK history mode already counts it
    w.__LUCIDA_DOCUSAURUS__ = { routePageviews: true };
    onRouteDidUpdate({ location: a, previousLocation: null }); // initial page: the SDK's pageview
    onRouteDidUpdate({ location: a, previousLocation: a }); // anchor on the same page
    onRouteDidUpdate({ location: b, previousLocation: a });
    expect(w.lucidaQueue).toEqual([["capture", "$pageview"]]);
  });
});
