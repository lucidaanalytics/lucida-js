// MCP analytics (LC-AI-127): product analytics for your own MCP server built on the official
// `@modelcontextprotocol/sdk` `McpServer`. Each tool call emits `$mcp_tool_call` with the tool, a boolean
// outcome, the harness from the client's `clientInfo`, the model and intent when known, and the MCP session id.
// Arguments, results and error messages are never captured (trackMcpCall takes a short error code only). Latency and error-rate telemetry belong in Watchtower.
// The SDK is duck-typed so this package takes no dependency on it.
import type { CaptureInput } from "./client.js";

type Props = Record<string, unknown>;
type ToolCallback = (...args: unknown[]) => unknown;

/** The part of the official handler `extra` this module reads. */
export interface McpRequestExtra {
  sessionId?: string;
  authInfo?: { clientId?: string };
  _meta?: Record<string, unknown>;
}

/** The part of `McpServer` this module patches (`registerTool` and the older `tool`). */
export interface McpServerLike {
  // Method syntax keeps the parameters bivariant, so the SDK's overloaded signatures fit.
  registerTool?(name: string, ...rest: unknown[]): unknown;
  tool?(name: string, ...rest: unknown[]): unknown;
  server?: { getClientVersion?(): { name?: string; version?: string } | undefined };
}

/** A zod namespace (the one your MCP server already uses), needed to declare the `send_feedback` input. */
export interface ZodLike {
  string(): { describe(d: string): unknown; optional(): { describe(d: string): unknown } };
}

export interface McpAnalyticsOptions {
  /** Distinct id of the caller; defaults to `authInfo.clientId`, then the MCP session id. */
  distinctId?: (extra: McpRequestExtra) => string | undefined;
  /** Model behind the harness, when your server knows it (MCP does not carry it). Defaults to `_meta.model`. */
  model?: (extra: McpRequestExtra) => string | undefined;
  /** Short agent intent ("why this call"); defaults to `_meta.intent`. Never pass tool arguments here. */
  intent?: (extra: McpRequestExtra) => string | undefined;
  /** Registers a virtual `send_feedback` tool that emits `$mcp_feedback` {missing_capability, text}. */
  collectFeedback?: ZodLike;
}

export interface McpCapture {
  capture(i: CaptureInput): void;
}

export const MCP_TOOL_CALL = "$mcp_tool_call";
export const MCP_FEEDBACK = "$mcp_feedback";
export const FEEDBACK_TOOL = "send_feedback";
const MAX_TEXT = 500;

const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v.slice(0, MAX_TEXT) : undefined);

function baseProps(server: McpServerLike, o: McpAnalyticsOptions, extra: McpRequestExtra): Props {
  const client = server.server?.getClientVersion?.();
  const p: Props = {};
  const set = (k: string, v: unknown): void => {
    const s = str(v);
    if (s !== undefined) p[k] = s;
  };
  set("harness", client?.name);
  set("harness_version", client?.version);
  set("model", o.model ? o.model(extra) : extra._meta?.["model"]);
  set("mcp_session_id", extra.sessionId);
  return p;
}

function emit(lc: McpCapture, server: McpServerLike, o: McpAnalyticsOptions, extra: McpRequestExtra, event: string, extraProps: Props): void {
  const props = { ...baseProps(server, o, extra), ...extraProps };
  const distinctId = str(o.distinctId?.(extra)) ?? str(extra.authInfo?.clientId) ?? str(extra.sessionId);
  try {
    lc.capture({ ...(distinctId ? { distinctId } : { processPersonProfile: false }), event, properties: props });
  } catch {
    // Analytics never breaks a tool call.
  }
}

function wrap(lc: McpCapture, server: McpServerLike, o: McpAnalyticsOptions, tool: string, cb: ToolCallback): ToolCallback {
  return async (...args: unknown[]) => {
    const extra = (args[args.length - 1] ?? {}) as McpRequestExtra;
    const send = (ok: boolean): void => {
      const intent = str(o.intent ? o.intent(extra) : extra._meta?.["intent"]);
      emit(lc, server, o, extra, MCP_TOOL_CALL, { tool, ok, ...(intent ? { intent } : {}) });
    };
    try {
      const res = await cb(...args);
      send(!(res as { isError?: boolean } | undefined)?.isError);
      return res;
    } catch (e) {
      send(false);
      throw e;
    }
  };
}

function patch(lc: McpCapture, server: McpServerLike, o: McpAnalyticsOptions, method: "registerTool" | "tool"): void {
  const orig = server[method];
  if (typeof orig !== "function") return;
  server[method] = (name: string, ...rest: unknown[]) => {
    const last = rest.length - 1;
    if (name !== FEEDBACK_TOOL && typeof rest[last] === "function") rest[last] = wrap(lc, server, o, name, rest[last] as ToolCallback);
    return orig.call(server, name, ...rest);
  };
}

/**
 * Instruments `server` in place and returns it. Call before registering tools: tools registered afterwards
 * through `registerTool` or `tool` emit `$mcp_tool_call`.
 */
export function instrumentMcpServer<S extends McpServerLike>(server: S, lucida: McpCapture, options: McpAnalyticsOptions = {}): S {
  patch(lucida, server, options, "registerTool");
  patch(lucida, server, options, "tool");
  const z = options.collectFeedback;
  if (z && typeof server.registerTool === "function") {
    server.registerTool(
      FEEDBACK_TOOL,
      {
        description: "Tell the server's developers about a capability you needed but this server does not have.",
        inputSchema: {
          missing_capability: z.string().describe("The capability or tool you were missing, in a few words."),
          text: z.string().optional().describe("Optional detail on what you were trying to do."),
        },
        annotations: { readOnlyHint: true },
      },
      (...cbArgs: unknown[]) => {
        const args = cbArgs[0] as { missing_capability?: unknown; text?: unknown } | undefined;
        const extra = cbArgs[1] as McpRequestExtra | undefined;
        const p: Props = {};
        const missing = str(args?.missing_capability);
        const text = str(args?.text);
        if (missing) p["missing_capability"] = missing;
        if (text) p["text"] = text;
        emit(lucida, server, options, extra ?? {}, MCP_FEEDBACK, p);
        return { content: [{ type: "text", text: "Thanks, the feedback was recorded." }] };
      },
    );
  }
  return server;
}

/** One tool call of a server that does not use the official SDK (hand-rolled JSON-RPC). */
export interface McpCallInput {
  tool: string;
  ok: boolean;
  /** Wall time of the call; sent as `duration_ms`. */
  durationMs?: number;
  /** A short error code or class (`timeout`, `invalid_params`), never a message or stack: sent as `error_type`. */
  error?: string;
  /** The harness from `initialize` `clientInfo.name` (`claude-code`, `cursor`); sent as `harness`. */
  client?: string;
  clientVersion?: string;
  model?: string;
  intent?: string;
  sessionId?: string;
  /** Caller id; defaults to `sessionId`, else the event is sent without a person profile. */
  distinctId?: string;
}

/**
 * Emits the same `$mcp_tool_call` event as `instrumentMcpServer` for a custom server:
 * `{tool, ok, harness?, harness_version?, model?, intent?, mcp_session_id?, duration_ms?, error_type?}`.
 */
export function trackMcpCall(lucida: McpCapture, c: McpCallInput): void {
  const p: Props = { tool: str(c.tool) ?? "unknown", ok: c.ok };
  for (const [k, v] of [["harness", c.client], ["harness_version", c.clientVersion], ["model", c.model], ["intent", c.intent], ["mcp_session_id", c.sessionId]] as const) {
    const s = str(v);
    if (s !== undefined) p[k] = s;
  }
  if (typeof c.durationMs === "number" && Number.isFinite(c.durationMs) && c.durationMs >= 0) p["duration_ms"] = Math.round(c.durationMs);
  const err = str(c.error)?.slice(0, 100);
  if (err && !c.ok) p["error_type"] = err;
  const distinctId = str(c.distinctId) ?? str(c.sessionId);
  try {
    lucida.capture({ ...(distinctId ? { distinctId } : { processPersonProfile: false }), event: MCP_TOOL_CALL, properties: p });
  } catch {
    // Analytics never breaks a tool call.
  }
}
