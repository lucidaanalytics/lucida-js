import { afterEach, describe, expect, it } from "vitest";
import { createClient } from "../src/client.js";
import { replayStatus } from "../src/replay/status.js";
import { replay } from "../src/replay/index.js";
import type { Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";
import { replayFetch, until as untilRaw } from "./replay-helpers.js";

// events reach the fake transport on flush: flush while waiting
const until = async (c: () => boolean, ms = 8000, client?: Client): Promise<void> => untilRaw(() => (void client?.flush(), c()), ms);

let live: Client | undefined;
afterEach(async () => {
  document.body.innerHTML = "";
  await live?.shutdown();
  live = undefined;
});

function boot(remote: unknown, extra: Record<string, unknown> = {}, fetchFn?: typeof fetch) {
  document.body.innerHTML = "<p>page-copy</p>";
  const t = fakeTransport();
  live = createClient(
    "lc_pk_test",
    { persistence: "memory", apiHost: "https://ingest.test", transport: t, fetch: fetchFn ?? replayFetch(remote).fn, capturePageview: false, consent: { mode: "opt_out", ...extra }, replay: { flush_interval_ms: 40 } },
    [replay],
  );
  return { t, client: live };
}
const probe = async (t: ReturnType<typeof fakeTransport>, client: Client, name = "probe") => {
  client.capture(name);
  await client.flush();
  return [...t.events()].reverse().find((e) => e.event === name)?.properties;
};

describe("replay status diagnostics", () => {
  it("consent still resolving reads consent_pending, not no_consent", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = (async (u: string) => (String(u).includes("/v1/config") && (await gate), new Response(JSON.stringify({ consent_default: "opt_out" }), { status: 200 }))) as unknown as typeof fetch;
    const { t, client } = boot({}, { geo: true }, f);
    client.capture("early"); // held until the config answers; its props were stamped at capture time
    release();
    await until(() => t.events().some((e) => e.event === "early") || client.consentStatus() === "pending");
    await client.flush();
    expect(t.events().find((e) => e.event === "early")?.properties?.$replay_disabled_reason).toBe("consent_pending");
  });

  it("a sampled-out session says sampling and sends one $replay_status", async () => {
    const { t, client } = boot({ replay_sample_rate: 0 });
    await until(() => [...t.events()].some((e) => e.event === "$replay_status"), 4000, client);
    const p = await probe(t, client);
    expect(p?.$recording_status).toBe("sampled");
    expect(p?.$replay_excluded_reason).toBe("sampling");
    expect(p?.$replay_disabled_reason).toBe("sampling");
    expect([...t.events()].filter((e) => e.event === "$replay_status")).toHaveLength(1);
  });

  it("the new-user event starts recording a sampled-out session (start reason first_sessions_rule)", async () => {
    const { t, client } = boot({ replay_sample_rate: 0, replay_record_after_event: { event: "signed_up", sessions: 3 } });
    await until(() => [...t.events()].some((e) => e.event === "$replay_status"), 4000, client);
    expect(client.replay.isRecording()).toBe(false);
    client.capture("signed_up");
    await until(() => client.replay.isRecording());
    expect(client.replay.isRecording()).toBe(true);
    expect((await probe(t, client))?.$session_recording_start_reason).toBe("first_sessions_rule");
  });
});

describe("upload health props", () => {
  it("reports drops and per-status upload errors only when there are some", () => {
    const st = replayStatus();
    expect(st.props("s")).not.toHaveProperty("$replay_upload_errors");
    st.upload = () => ({ droppedChunks: 0, droppedBytes: 0, errors: {} });
    expect(st.props("s")).not.toHaveProperty("$replay_upload_errors");
    st.upload = () => ({ droppedChunks: 2, droppedBytes: 900, errors: { "503": 4, "0": 1 } });
    expect(st.props("s")).toMatchObject({ $replay_dropped_chunks: 2, $replay_dropped_bytes: 900, $replay_upload_errors: { "503": 4, "0": 1 } });
  });
});
