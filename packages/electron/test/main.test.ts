import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClient, parseOp, urlAllowed } from "../src/index.js";
import { bridge, exposeLucida } from "../src/preload.js";
import { connectUtility } from "../src/utility.js";
import type { ParentPortLike, UtilityProcessLike } from "../src/index.js";
import { fakeElectron, flagsFetch, noFlags, recorder } from "./fake-electron.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("main client", () => {
  it("sends install, then update on a new version, with app props; identity survives restarts in userData/lucida.json", async () => {
    const f = fakeElectron("1.2.0");
    const r = recorder();
    const a = createClient("lc_pk_x", { electron: f.electron, transport: r.transport, fetch: noFlags });
    a.identify("user-7");
    await a.shutdown();
    expect(JSON.parse(readFileSync(join(f.dir, "lucida.json"), "utf8"))).toMatchObject({ lc_app_version: "1.2.0" });
    const g = fakeElectron("1.3.0", f.dir);
    const b = createClient("lc_pk_x", { electron: g.electron, transport: r.transport, fetch: noFlags });
    expect(b.distinctId).toBe("user-7");
    await b.flush();
    const names = r.events().map((e) => e.event);
    expect(names.slice(0, 2)).toEqual(["$app_installed", "$app_opened"]);
    const upd = r.events().find((e) => e.event === "$app_updated")!;
    expect(upd.properties).toMatchObject({ $previous_app_version: "1.2.0", $app_version: "1.3.0", $app_name: "Notes", $lib: "lucida-electron" });
  });

  it("writes nothing to disk before opt-in consent", async () => {
    const f = fakeElectron();
    const c = createClient("lc_pk_x", { electron: f.electron, transport: recorder().transport, fetch: noFlags, consent: { mode: "opt_in" } });
    c.capture("x");
    await c.shutdown();
    expect(() => readFileSync(join(f.dir, "lucida.json"), "utf8")).toThrow();
  });

  it("backgrounded when no window keeps focus, opened again on refocus", async () => {
    const f = fakeElectron();
    const r = recorder();
    const c = createClient("lc_pk_x", { electron: f.electron, transport: r.transport, fetch: noFlags });
    f.setFocused(null);
    f.fire("browser-window-blur");
    await tick();
    f.fire("browser-window-focus");
    await c.flush();
    const ev = r.events().filter((e) => e.event === "$app_backgrounded" || e.event === "$app_opened");
    expect(ev.map((e) => [e.event, e.properties.from_background])).toEqual([["$app_opened", false], ["$app_backgrounded", undefined], ["$app_opened", true]]);
  });

  it("serves only registered windows on allowed URLs and strips $lc_* from renderer props", async () => {
    const f = fakeElectron();
    const r = recorder();
    const c = createClient("lc_pk_x", { electron: f.electron, transport: r.transport, fetch: noFlags, allowedUrls: ["app://bundle"], lifecycleEvents: false });
    const msg = { op: "capture", event: "note_saved", props: { words: 3, $lc_org: "evil" } };
    expect(await f.invoke(1, "app://bundle/index.html", msg)).toEqual({ ok: false, error: "not allowed" });
    c.registerWindow(f.window(1));
    expect(await f.invoke(1, "https://evil.test/", msg)).toEqual({ ok: false, error: "not allowed" });
    expect(await f.invoke(1, "app://bundle.evil/x", msg)).toEqual({ ok: false, error: "not allowed" });
    expect(await f.invoke(1, null, msg)).toEqual({ ok: false, error: "not allowed" });
    expect(await f.invoke(1, "app://bundle/index.html", { op: "capture", event: 5 })).toEqual({ ok: false, error: "bad call" });
    expect(await f.invoke(1, "app://bundle/index.html", msg)).toEqual({ ok: true });
    f.destroy(1);
    expect(await f.invoke(1, "app://bundle/index.html", msg)).toEqual({ ok: false, error: "not allowed" });
    await c.flush();
    const e = r.events().filter((x) => x.event === "note_saved");
    expect(e).toHaveLength(1);
    expect(e[0]!.properties).toMatchObject({ words: 3, $process_type: "renderer" });
    expect(e[0]!.properties.$lc_org).toBeUndefined();
    await c.shutdown();
    expect(f.hasHandler()).toBe(false);
  });

  it("caches flags in main and sends one $feature_flag_called per flag value, whichever process reads it", async () => {
    const f = fakeElectron();
    const r = recorder();
    const c = createClient("lc_pk_x", { electron: f.electron, transport: r.transport, fetch: flagsFetch({ beta: { enabled: true, payload: { n: 1 } } }), allowedUrls: [/^app:\/\//], lifecycleEvents: false });
    c.registerWindow(f.window(2));
    await tick();
    expect(c.isFeatureEnabled("beta")).toBe(true);
    expect(await f.invoke(2, "app://x/", { op: "flag", key: "beta" })).toEqual({ ok: true, value: true });
    expect(await f.invoke(2, "app://x/", { op: "payload", key: "beta" })).toEqual({ ok: true, value: { n: 1 } });
    await c.flush();
    expect(r.events().filter((e) => e.event === "$feature_flag_called")).toHaveLength(1);
  });
});

describe("preload bridge", () => {
  it("is exposed only on allowed URLs and forwards calls over ipcRenderer.invoke", async () => {
    const exposed: Record<string, unknown> = {};
    const calls: unknown[][] = [];
    const ipcRenderer = { invoke: async (...a: unknown[]) => (calls.push(a), { ok: true, value: "d-1" }) };
    const contextBridge = { exposeInMainWorld: (k: string, api: unknown) => void (exposed[k] = api) };
    expect(exposeLucida({ contextBridge, ipcRenderer, allowedUrls: ["app://bundle"], url: "https://evil.test/" })).toBe(false);
    expect(exposed).toEqual({});
    expect(exposeLucida({ contextBridge, ipcRenderer, allowedUrls: ["app://bundle"], url: "app://bundle/index.html" })).toBe(true);
    const b = exposed["lucida"] as ReturnType<typeof bridge>;
    await b.capture("x", { a: 1 });
    expect(await b.distinctId()).toBe("d-1");
    expect(calls[0]).toEqual(["lucida:call", { op: "capture", event: "x", props: { a: 1 } }]);
  });

  it("a failed call resolves to undefined instead of throwing in the page", async () => {
    const b = bridge({ invoke: async () => ({ ok: false, error: "not allowed" }) });
    expect(await b.getFlag("x")).toBeUndefined();
    expect(await b.getFlags()).toEqual({});
  });
});

describe("utility process", () => {
  it("round-trips calls over parentPort to the main client", async () => {
    const f = fakeElectron();
    const r = recorder();
    const c = createClient("lc_pk_x", { electron: f.electron, transport: r.transport, fetch: noFlags, lifecycleEvents: false });
    let toChild: (e: { data: unknown }) => void = () => undefined;
    let toMain: (m: unknown) => void = () => undefined;
    const child: UtilityProcessLike = { on: (_e, fn) => void (toMain = fn), postMessage: (m) => toChild({ data: m }) };
    const port: ParentPortLike = { on: (_e, fn) => void (toChild = fn), postMessage: (m) => toMain(m) };
    c.attachUtilityProcess(child);
    const u = connectUtility(port);
    await u.capture("indexed", { files: 9 });
    expect(await u.distinctId()).toBe(c.distinctId);
    await c.flush();
    expect(r.events().find((e) => e.event === "indexed")!.properties).toMatchObject({ files: 9, $process_type: "utility" });
  });
});

it("parseOp and urlAllowed reject malformed input", () => {
  expect(parseOp({ op: "register" })).toBeUndefined();
  expect(parseOp({ op: "capture", event: "x", props: [1] })).toBeUndefined();
  expect(parseOp({ op: "nope" })).toBeUndefined();
  expect(parseOp({ op: "identify", id: "u", set: { a: 1 }, extra: 1 })).toEqual({ op: "identify", id: "u", set: { a: 1 } });
  expect(urlAllowed("file:///Applications/Notes.app/index.html", ["file://"])).toBe(true);
  expect(urlAllowed("https://app.example.com", ["https://app.example.com"])).toBe(true);
  expect(urlAllowed("https://app.example.com.evil/", ["https://app.example.com"])).toBe(false);
  expect(urlAllowed(undefined, [/./])).toBe(false);
});
