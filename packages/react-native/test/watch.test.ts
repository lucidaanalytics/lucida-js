import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient, memoryStorage } from "../src/index.js";
import type { NativeConfig } from "../src/index.js";

const event = { uuid: "u-1", event: "lap", distinct_id: "user-1", timestamp: "2027-01-01T00:00:00.000Z", properties: { $lib: "lucida-watchos" } };

describe("watch relay", () => {
  it("keeps the watch ids and follows the phone's consent", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const client = await createClient("lc_pk_x", {
      consent: { mode: "opt_in" },
      flushAt: 100,
      beforeSend: [(e) => ({ ...e, properties: { ...e.properties, hooked: true } })],
      transport: { send: async (_u, body) => (sent.push(...(JSON.parse(body) as { batch: Array<Record<string, unknown>> }).batch), { status: 200 }) },
      fetch: (async () => ({ ok: true, status: 200, json: async () => ({ flags: {} }) })) as unknown as typeof fetch,
    });
    const message = { lucida_event: JSON.stringify(event) };
    expect(client.watchContext()).toEqual({ lucida: { analytics: false } });
    expect(client.relayWatchEvent(message)).toBe(false);
    client.optIn();
    expect(client.watchContext().lucida.distinct_id).toBe(client.distinctId);
    expect(client.relayWatchEvent(message)).toBe(true);
    expect(client.relayWatchEvent("{}")).toBe(false);
    expect(client.relayWatchEvent("not json")).toBe(false);
    await client.flush();
    expect(sent.find((e) => e["event"] === "lap")).toMatchObject({ uuid: "u-1", distinct_id: "user-1", timestamp: event.timestamp, properties: { hooked: true } });
  });

  const setup = async (extra: NativeConfig = {}) => {
    const sent: Array<Record<string, unknown>> = [];
    const client = await createClient("lc_pk_x", {
      flushAt: 100,
      transport: { send: async (_u, body) => (sent.push(...(JSON.parse(body) as { batch: Array<Record<string, unknown>> }).batch), { status: 200 }) },
      fetch: (async () => ({ ok: true, status: 200, json: async () => ({ flags: {} }) })) as unknown as typeof fetch,
      ...extra,
    });
    return { client, sent };
  };
  const at = (name: string, ms: number, id: string): string => JSON.stringify({ ...event, uuid: name, event: name, distinct_id: id, timestamp: new Date(ms).toISOString() });
  afterEach(() => vi.useRealTimers());

  it("drops events from revoked windows and retired ids, across restarts", async () => {
    vi.useFakeTimers({ now: Date.parse("2027-01-01T00:00:00Z"), toFake: ["Date"] });
    const store = memoryStorage();
    const asyncStorage = {
      multiGet: async (keys: readonly string[]) => keys.map((k): [string, string | null] => [k, store.get(k)]),
      setItem: async (k: string, v: string) => store.set(k, v),
      removeItem: async (k: string) => store.remove(k),
    };
    const { client, sent } = await setup({ asyncStorage });
    client.register({ plan: "pro" });
    client.identify("user-1");
    const tick = (): number => (vi.advanceTimersByTime(1000), Date.now());
    const before = at("before", tick(), "user-1");
    tick();
    client.optOut();
    const revoked = at("revoked", tick(), "user-1"); // the watch has not heard of it
    tick();
    client.optIn();
    const after = at("after", tick(), "user-1");
    expect([before, revoked, after].map((m) => client.relayWatchEvent(m))).toEqual([true, false, true]);
    await client.flush();
    expect(sent.find((e) => e["event"] === "after")).toMatchObject({ properties: { plan: "pro", $lib: "lucida-watchos", $consent: { analytics: true } } });

    const again = (await setup({ asyncStorage })).client;
    expect(again.relayWatchEvent(revoked)).toBe(false);
    again.reset();
    expect(again.relayWatchEvent(before)).toBe(false);
  });

  it("drains the native queue and keeps the watch told", async () => {
    const pushed: Array<[boolean, string | null]> = [];
    const batches = [[JSON.stringify(event)], null];
    const sent: Array<Record<string, unknown>> = [];
    const acked: Array<[string[], boolean]> = [];
    const { client } = await setup({
      transport: { send: async (_u, body) => (sent.push(...(JSON.parse(body) as { batch: Array<Record<string, unknown>> }).batch), { status: 200 }) },
      watch: {
        nextWatchEvents: async () => batches.shift() ?? null,
        ackWatchEvents: (e) => void acked.push([e, sent.some((x) => x["uuid"] === "u-1")]),
        pushWatchContext: (a, id) => void pushed.push([a, id]),
      },
    });
    await vi.waitFor(() => expect(acked).toHaveLength(1));
    expect(acked[0]).toEqual([[JSON.stringify(event)], true]); // acked only after the send
    client.identify("user-1");
    await client.flush(); // before the opt-out clears the queue
    client.optOut();
    expect(pushed.at(-2)).toEqual([true, "user-1"]);
    expect(pushed.at(-1)).toEqual([false, null]);
    client.optIn();
    await client.flush();
    expect(sent.some((e) => e["uuid"] === "u-1")).toBe(true);
  });
});
