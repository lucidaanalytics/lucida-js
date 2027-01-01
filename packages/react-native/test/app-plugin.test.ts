// @vitest-environment node
import Module, { createRequire } from "node:module";
import { afterAll, describe, expect, it } from "vitest";

// `@expo/config-plugins` is an optional peer: stand in for it, running each mod at once.
type Config = { gradle: { contents: string }; manifest: { manifest: { application: Array<{ service?: Array<{ $: Record<string, string> }> }> } } };
type Mod = (c: Config & { modResults: unknown }) => unknown;
const run = (key: "gradle" | "manifest") => (c: Config, fn: Mod) => (fn({ ...c, modResults: c[key] }), c);
const fake = { withAppBuildGradle: run("gradle"), withAndroidManifest: run("manifest"), createRunOncePlugin: (p: unknown) => p };

const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const load = loader._load;
loader._load = (request, ...rest) => (request === "@expo/config-plugins" ? fake : load.call(Module, request, ...rest));
const withLucida = createRequire(import.meta.url)("../app.plugin.cjs") as (c: Config, props?: { wearOs?: boolean }) => Config;
afterAll(() => void (loader._load = load));

const fresh = (): Config => ({ gradle: { contents: "android {}\n" }, manifest: { manifest: { application: [{}] } } });

describe("expo config plugin", () => {
  it("leaves the project alone without wearOs", () => {
    expect(withLucida(fresh())).toEqual(fresh());
  });

  it("wearOs adds play-services-wearable and the listener service, once", () => {
    const c = withLucida(withLucida(fresh(), { wearOs: true }), { wearOs: true });
    expect(c.gradle.contents.match(/play-services-wearable/g)).toHaveLength(1);
    const services = c.manifest.manifest.application[0]!.service!;
    expect(services.map((s) => s.$["android:name"])).toEqual(["com.lucida.reactnative.LucidaWatchListenerService"]);
  });
});
