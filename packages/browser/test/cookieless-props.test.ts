import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { init } from "../src/index.js";
import type { Client } from "../src/index.js";
import { fakeTransport } from "./helpers.js";

// O-7: which in-page measures arrive on cookieless events and $pageleave.
let live: Client | undefined;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState({}, "", "/enter");
});
afterEach(async () => {
  await live?.shutdown();
  live = undefined;
  document.body.innerHTML = "";
  history.replaceState({}, "", "/");
});

const MEASURES = ["$engagement_time_ms", "$scroll_depth", "$scroll_depth_px", "$session_engagement_time_ms"];

async function walk(client: Client, t: ReturnType<typeof fakeTransport>) {
  await vi.waitFor(async () => (await client.flush(), expect(t.events().some((e) => e.event === "$pageview")).toBe(true)));
  client.capture("entered");
  history.pushState({}, "", "/thanks");
  await client.flush();
  const leave = t.events().find((e) => e.event === "$pageleave")!;
  const step = t.events().find((e) => e.event === "entered")!;
  return { leave, step };
}

describe("cookieless events keep the in-page measures", () => {
  it('cookieless: "always": $pageleave and custom events carry them, no distinct_id', async () => {
    const t = fakeTransport();
    live = init("lc_pk_test", { cookieless: "always", transport: t, offlineQueue: false, apiHost: "https://ingest.test", fetch: (async () => new Response("{}")) as never });
    const { leave, step } = await walk(live, t);
    for (const k of MEASURES) expect(leave.properties).toHaveProperty(k);
    expect(step.properties).toHaveProperty("$engagement_time_ms");
    expect(step.properties).toHaveProperty("$session_engagement_time_ms");
    expect(leave).not.toHaveProperty("distinct_id");
  });

  it('cookieless: "on_reject" after a decline: same measures, no session or pageview ids, no $set_once', async () => {
    const t2 = fakeTransport();
    live = init("lc_pk_test", { cookieless: "on_reject", consent: { mode: "opt_in" }, transport: t2, offlineQueue: false, apiHost: "https://ingest.test", fetch: (async () => new Response("{}")) as never });
    live.optOut();
    const { leave, step } = await walk(live, t2);
    for (const k of MEASURES) expect(leave.properties).toHaveProperty(k);
    expect(step.properties).toHaveProperty("$engagement_time_ms");
    for (const k of ["$session_id", "$pageview_id", "$prev_pageview_id"]) expect(leave.properties).not.toHaveProperty(k);
    const pv = t2.events().find((e) => e.event === "$pageview")!;
    expect(pv).not.toHaveProperty("$set_once");
  });

  it("a geo cookieless default: same measures on $pageleave, anonymous", async () => {
    const t = fakeTransport();
    const f = (async (u: string) => new Response(u.includes("/v1/config") ? JSON.stringify({ consent_default: "cookieless" }) : "{}")) as unknown as typeof fetch;
    live = init("lc_pk_test", { persistence: "localStorage", consent: { geo: true }, transport: t, offlineQueue: false, apiHost: "https://ingest.test", fetch: f });
    await vi.waitFor(() => expect(live!.getConsentMode()).toBe("cookieless"), { timeout: 3000 });
    const { leave } = await walk(live, t);
    for (const k of MEASURES) expect(leave.properties).toHaveProperty(k);
    expect(leave).not.toHaveProperty("distinct_id");
    expect(leave.properties).not.toHaveProperty("$session_id");
  });
});
