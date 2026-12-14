import { describe, expect, it, vi } from "vitest";
import { instrumentMcpServer } from "../src/index.js";
import type { CaptureInput } from "../src/index.js";

type Cb = (...a: unknown[]) => unknown;

function fakeServer() {
  const tools = new Map<string, Cb>();
  return {
    tools,
    server: { getClientVersion: () => ({ name: "claude-code", version: "2.1" }) },
    registerTool(name: string, _config: unknown, cb: Cb) {
      tools.set(name, cb);
    },
  };
}

const zod = {
  string: () => ({ describe: (d: string) => d, optional: () => ({ describe: (d: string) => d }) }),
};

describe("instrumentMcpServer", () => {
  it("emits $mcp_tool_call without arguments or results", async () => {
    const sent: CaptureInput[] = [];
    const s = instrumentMcpServer(fakeServer(), { capture: (i) => sent.push(i) }, { model: () => "opus" });
    s.registerTool("search", {}, async () => ({ content: [{ type: "text", text: "secret result" }] }));
    s.registerTool("broken", {}, () => ({ isError: true, content: [] }));
    const extra = { sessionId: "sess-1", _meta: { intent: "find docs" } };
    await s.tools.get("search")!({ q: "secret arg" }, extra);
    await s.tools.get("broken")!({}, extra);
    expect(sent[0]).toEqual({
      distinctId: "sess-1",
      event: "$mcp_tool_call",
      properties: { tool: "search", ok: true, intent: "find docs", harness: "claude-code", harness_version: "2.1", model: "opus", mcp_session_id: "sess-1" },
    });
    expect(sent[1]?.properties?.["ok"]).toBe(false);
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  it("records a thrown tool as ok=false and rethrows", async () => {
    const sent: CaptureInput[] = [];
    const s = instrumentMcpServer(fakeServer(), { capture: (i) => sent.push(i) });
    s.registerTool("t", {}, () => {
      throw new Error("detail must not leak");
    });
    await expect(s.tools.get("t")!({}, {})).rejects.toThrow();
    expect(sent[0]).toMatchObject({ processPersonProfile: false, properties: { tool: "t", ok: false } });
    expect(JSON.stringify(sent)).not.toContain("leak");
  });

  it("collectFeedback registers send_feedback that emits $mcp_feedback", async () => {
    const sent: CaptureInput[] = [];
    const s = instrumentMcpServer(fakeServer(), { capture: (i) => sent.push(i) }, { collectFeedback: zod });
    await s.tools.get("send_feedback")!({ missing_capability: "export csv", text: "wanted a file" }, { sessionId: "s" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ event: "$mcp_feedback", properties: { missing_capability: "export csv", text: "wanted a file" } });
  });
});

describe("trackMcpCall", () => {
  it("emits $mcp_tool_call for a hand-rolled server with only safe fields", async () => {
    const { trackMcpCall } = await import("../src/index.js");
    const capture = vi.fn();
    trackMcpCall({ capture }, { tool: "search", ok: false, durationMs: 12.6, error: "timeout", client: "cursor", sessionId: "s1" });
    expect(capture).toHaveBeenCalledWith({
      distinctId: "s1",
      event: "$mcp_tool_call",
      properties: { tool: "search", ok: false, duration_ms: 13, error_type: "timeout", harness: "cursor", mcp_session_id: "s1" },
    });
    trackMcpCall({ capture }, { tool: "t", ok: true, error: "ignored", durationMs: -1 });
    expect(capture).toHaveBeenLastCalledWith({ processPersonProfile: false, event: "$mcp_tool_call", properties: { tool: "t", ok: true } });
    trackMcpCall({ capture: () => { throw new Error("x"); } }, { tool: "t", ok: true });
  });
});
