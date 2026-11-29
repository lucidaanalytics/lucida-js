import { describe, expect, it } from "vitest";
import type { EvalResult } from "@lucida-analytics/sdk-core";
import { toolbarApi } from "../src/toolbar/api.js";
import { asLabel, overridesFrom, parseProps } from "../src/toolbar/flags-ui.js";
import { advance, type CompareJob } from "../src/toolbar/index.js";
import type { Host } from "../src/types.js";

const result = (value: EvalResult["value"], reason: EvalResult["reason"], variant?: string): EvalResult => ({ value, reason, condition_index: 0, ...(variant ? { variant } : {}) });

describe("toolbar flags: evaluate as another person", () => {
  it("evaluates the dry run's definitions for that person", async () => {
    let sent: unknown;
    const host = {
      config: { apiHost: "https://api.test" },
      fetch: async (url: string, init?: RequestInit) => {
        sent = { url, body: JSON.parse(String(init?.body)) };
        return new Response(JSON.stringify({
          flags: [{ key: "pro-only", type: "boolean", active: true, salt: "s", aggregation: { kind: "person" }, conditions: [{ rollout_pct: 100, filters: [{ type: "person", key: "plan", op: "eq", value: "pro" }] }] }],
          context: { distinct_id: "ada", person_properties: { plan: "pro" } },
        }));
      },
    } as unknown as Host;
    const api = toolbarApi(host, { session_token: "t", project_id: "p1" });
    const r = await api.evaluateAs("ada", { plan: "pro" });
    expect(sent).toMatchObject({ url: expect.stringMatching(/\/v1\/projects\/p1\/flags\/dry-run$/), body: { environment: "production", context: { distinct_id: "ada", person_properties: { plan: "pro" } } } });
    expect(r?.["pro-only"]).toMatchObject({ value: true, reason: "condition_match" });
  });

  it("turns results into overrides, leaving server-only flags alone", () => {
    expect(overridesFrom({ a: result(true, "condition_match"), b: result("test", "condition_match", "test"), c: result(false, "requires_server") })).toEqual({ a: true, b: "test" });
    expect(asLabel(result("test", "condition_match", "test"))).toBe("test (condition_match)");
    expect(asLabel(undefined)).toBe("-");
    expect(parseProps("")).toEqual({});
    expect(parseProps('{"plan":"pro"}')).toEqual({ plan: "pro" });
    expect(parseProps("[1]")).toBeNull();
    expect(parseProps("{")).toBeNull();
  });
});

describe("toolbar flags: variant comparison", () => {
  it("captures each variant in turn, then restores the original override", () => {
    let job: CompareJob = { flag: "hero", variants: ["control", "test"], index: 0, original: null, shots: [] };
    const first = advance(job, "data:a");
    expect(first.override).toBe("test");
    expect(first.job).toMatchObject({ index: 1, shots: [{ variant: "control", png: "data:a" }] });
    expect(first.job.done).toBeUndefined();
    job = first.job;
    const last = advance(job, null);
    expect(last.override).toBeNull();
    expect(last.job).toMatchObject({ done: true, shots: [{ variant: "control" }, { variant: "test", png: null }] });
    expect(advance({ ...job, original: "control" }, null).override).toBe("control");
  });
});
