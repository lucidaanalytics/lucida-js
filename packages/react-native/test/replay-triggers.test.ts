import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { consoleEntry, createEarlyTriggerEvents, createReplayTriggers, fnv1a32, installTelemetry, parseTriggerGroups, redactUrl } from "../src/index.js";
import type { TelemetryEntry } from "../src/index.js";

type Step = { screen?: string; event?: string; properties?: Record<string, unknown>; flags?: Record<string, unknown> };
const vectors = JSON.parse(readFileSync(resolve(process.env.LUCIDA_TESTDATA ?? resolve(process.cwd(), "../../testdata"), "replay/trigger_groups.json"), "utf8")) as {
  cases: Array<{ name: string; session_id: string; groups: unknown[]; steps: Step[]; fired: string | null; min_duration_ms?: number }>;
};

describe("replay trigger groups", () => {
  it.each(vectors.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const t = createReplayTriggers(parseTriggerGroups(c.groups));
    for (const s of c.steps) {
      if (s.screen !== undefined) t.screen(s.screen);
      if (s.event !== undefined) t.event(s.event, s.properties ?? {});
      if (s.flags) t.flags(s.flags);
    }
    const fired = t.decide(c.session_id);
    expect(fired?.id ?? null).toBe(c.fired);
    if (c.min_duration_ms !== undefined) expect(fired?.min_duration_ms).toBe(c.min_duration_ms);
  });

  it("hashes like every other SDK", () => {
    expect(fnv1a32("foobar")).toBe(0xbf9cf968);
  });

  it("a new session starts over", () => {
    const t = createReplayTriggers(parseTriggerGroups([{ id: "co", events: ["x"] }]));
    t.event("x", {});
    expect(t.decide("s-1")?.id).toBe("co");
    expect(t.decide("s-2")).toBeNull();
  });

  it("events before the config count for their own session only", () => {
    const early = createEarlyTriggerEvents();
    early.add("x", { $session_id: "old" });
    const t = createReplayTriggers(parseTriggerGroups([{ id: "co", events: ["x"] }]));
    early.drain(t, "s-1");
    expect(t.decide("s-1")).toBeNull();
    const early2 = createEarlyTriggerEvents();
    early2.add("x", { $session_id: "s-1" });
    const t2 = createReplayTriggers(parseTriggerGroups([{ id: "co", events: ["x"] }]));
    early2.drain(t2, "s-1");
    expect(t2.decide("s-1")?.id).toBe("co");
  });
});

describe("replay network and console", () => {
  it("redacts query values, user info and fragments", () => {
    expect(redactUrl("https://u:p@api.example.com/v1/items?token=abc&page=2#f")).toBe("https://api.example.com/v1/items?token=&page=");
    expect(redactUrl("/relative")).toBe("");
  });

  it("masks console text by default and caps it", () => {
    expect(consoleEntry("log", ["secret"], true).payload.args).toEqual(["[masked]"]);
    expect((consoleEntry("log", ["a".repeat(5000)], false).payload.args as string[])[0]).toHaveLength(1000);
  });

  it("wraps fetch and console, skips the Lucida host and restores on undo", async () => {
    const out: TelemetryEntry[] = [];
    const logs: unknown[][] = [];
    const origFetch = async (input: RequestInfo | URL) => ({ status: String(input).includes("fail") ? 500 : 200 }) as Response;
    const origLog = (...a: unknown[]) => void logs.push(a);
    const target: Record<string, unknown> = { fetch: origFetch, console: { log: origLog } };
    let t = 0;
    const undo = installTelemetry({ network: true, logs: true, maskLogs: false, apiHost: "https://ingest.test", emit: (e) => out.push(e), now: () => (t += 10), target });
    await (target.fetch as typeof fetch)("https://api.other.test/x?q=1", { method: "post" });
    await (target.fetch as typeof fetch)("https://ingest.test/v1/batch");
    (target.console as { log: (...a: unknown[]) => void }).log("hello", 1);
    expect(logs).toEqual([["hello", 1]]);
    expect(out.map((e) => e.tag)).toEqual(["network", "console"]);
    expect(out[0]!.payload).toMatchObject({ method: "POST", url: "https://api.other.test/x?q=", status: 200, duration: 10, type: "fetch" });
    expect(out[1]!.payload).toEqual({ level: "log", args: ["hello 1"] });
    undo();
    expect(target.fetch).toBe(origFetch);
    expect((target.console as { log: unknown }).log).toBe(origLog);
  });
});
