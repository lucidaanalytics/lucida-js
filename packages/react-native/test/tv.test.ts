import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient, FOCUS_DWELL_MS, memoryTransport, tvHandlers } from "../src/index.js";
import type { NativeConfig } from "../src/index.js";
import { modernFileIo } from "../src/storage/file-storage.js";
import type { ModernFs } from "../src/storage/file-storage.js";

const fetchStub = (async () => ({ ok: true, status: 200, json: async () => ({ flags: {} }) })) as unknown as typeof fetch;

async function setup(over: NativeConfig = {}) {
  const sink = memoryTransport();
  const client = await createClient("lc_pk_test", { tv: true, platform: "ios", transport: sink, fetch: fetchStub, flushAt: 1000, ...over });
  const named = (name: string) => sink.events.filter((e) => e.event === name);
  return { client, sink, named };
}

afterEach(() => void vi.useRealTimers());

describe("TV", () => {
  it("caps the queue at 100 events on Apple TV only", async () => {
    // 151 = $app_opened + 150
    for (const [platform, want] of [["ios", 100], ["android", 151]] as const) {
      const { client, sink } = await setup({ platform });
      for (let i = 0; i < 150; i++) client.capture("e");
      await client.flush();
      expect(sink.events).toHaveLength(want);
      await client.shutdown();
    }
  });

  it("opt_in sends nothing before consent, then applies beforeSend", async () => {
    const { client, sink, named } = await setup({ consent: { mode: "opt_in" }, beforeSend: [(e) => (e.event === "secret" ? null : e)] });
    client.capture("early");
    await client.flush();
    expect(sink.events).toHaveLength(0);
    client.optIn();
    client.capture("secret");
    client.capture("late");
    await client.flush();
    expect(named("late")).toHaveLength(1);
    expect(named("secret")).toHaveLength(0);
    expect(named("early")).toHaveLength(0);
  });

  it("captures select at once and focus only where it rests, without rage clicks", async () => {
    vi.useFakeTimers();
    const { client, named } = await setup({ autocapture: { enabled: true } });
    const onPress = vi.fn();
    const onFocus = vi.fn();
    const a = tvHandlers(client.autocapture, { name: "Tile", label: "A" }, { onPress, onFocus });
    const b = tvHandlers(client.autocapture, { name: "Tile", label: "B" });
    a.onFocus(undefined);
    b.onFocus(undefined);
    vi.advanceTimersByTime(FOCUS_DWELL_MS);
    for (let i = 0; i < 4; i++) a.onPress(undefined);
    await client.flush();
    expect(named("$autocapture").map((e) => [e.properties.$event_type, e.properties.$el_text])).toEqual([
      ["focus", "B"],
      ["touch", "A"],
      ["touch", "A"],
      ["touch", "A"],
      ["touch", "A"],
    ]);
    expect(named("$rageclick")).toHaveLength(0);
    expect(onPress).toHaveBeenCalledTimes(4);
    expect(onFocus).toHaveBeenCalledOnce();
  });

  it("never starts replay on Apple TV", async () => {
    const capture = vi.fn(async () => "");
    const { client } = await setup({ replay: { enabled: true, module: { captureWireframe: capture } } });
    client.replay.start();
    expect(client.replay.isRecording()).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it("adapts the expo-file-system File / Directory classes", async () => {
    const files = new Map<string, string>();
    class File {
      constructor(readonly uri: string) {}
      get exists() {
        return files.has(this.uri);
      }
      create() {
        files.set(this.uri, "");
      }
      write(c: string) {
        files.set(this.uri, c);
      }
      async text() {
        const v = files.get(this.uri);
        if (v === undefined) throw new Error("missing");
        return v;
      }
      delete() {
        files.delete(this.uri);
      }
    }
    class Directory {
      constructor(readonly uri: string) {}
      create() {}
      list() {
        return [...files.keys()].map((k) => ({ name: k.slice(this.uri.length) }));
      }
    }
    const io = modernFileIo({ File, Directory } as unknown as ModernFs);
    await io.writeAsStringAsync("d/k", "v");
    expect(await io.readAsStringAsync("d/k")).toBe("v");
    expect(await io.readDirectoryAsync("d/")).toEqual(["k"]);
    await io.deleteAsync("d/k");
    await io.deleteAsync("d/k");
    expect(files.size).toBe(0);
  });
});
