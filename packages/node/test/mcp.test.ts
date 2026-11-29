import { describe, expect, it } from "vitest";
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
