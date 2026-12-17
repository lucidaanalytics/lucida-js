import { describe, expect, it, vi } from "vitest";
import { Lucida } from "../src/index.js";
import type { Outbox, RequestInfo } from "../src/index.js";
import { fakeGateway } from "./helpers.js";

const mk = (extra: object = {}, fetchImpl?: typeof fetch) => {
  const gw = fakeGateway();
  const c = new Lucida("lc_pk_x", { fetch: fetchImpl ?? gw.fetch, flushAt: 1000, streamFlags: false, fetchRetryDelayMs: 1, ...extra });
  return { c, gw };
};
const cap = (c: Lucida, n = 1) => {
  for (let i = 0; i < n; i++) c.capture({ distinctId: "u", event: "e" + i });
};

describe("onRequest", () => {
  it("reports one final outcome after retries, with response fields, no body or key", async () => {
    const infos: RequestInfo[] = [];
    let n = 0;
    const f = (async () =>
      ++n < 3
        ? new Response("", { status: 503 })
        : new Response('{"status":1,"accepted":2,"rejected":[{"index":1,"reason":"bad"}],"warnings":[{"index":0,"kind":"k"}]}', { status: 200 })) as unknown as typeof fetch;
    const { c } = mk({ onRequest: (i: RequestInfo) => infos.push(i) }, f);
    cap(c, 2);
    await c.flush();
    await vi.waitFor(() => expect(infos).toHaveLength(1));
    expect(infos[0]).toMatchObject({ status: 200, attempts: 3, events: 2, gzip: false, accepted: 2, rejected: [{ index: 1, reason: "bad" }], warnings: [{ index: 0, kind: "k" }] });
    expect(JSON.stringify(infos[0])).not.toContain("lc_pk_x");
  });

  it("reports gzip, null response fields, and swallows hook errors", async () => {
    const infos: RequestInfo[] = [];
    const { c, gw } = mk({ onRequest: (i: RequestInfo) => (infos.push(i), (() => { throw new Error("boom"); })()) });
    cap(c, 60);
    await c.flush();
    expect(gw.events()).toHaveLength(60);
    expect(infos[0]).toMatchObject({ gzip: true, accepted: null, rejected: null, warnings: null, attempts: 1 });
  });

  it("reports a non-retryable status once", async () => {
    const infos: RequestInfo[] = [];
    const { c } = mk({ onRequest: (i: RequestInfo) => infos.push(i) }, (async () => new Response("", { status: 400 })) as unknown as typeof fetch);
    cap(c);
    await c.flush();
    expect(infos).toMatchObject([{ status: 400, attempts: 1, accepted: null }]);
  });

  it("reports a custom transport's tries, with its json answer", async () => {
    const infos: RequestInfo[] = [];
    let n = 0;
    const transport = {
      send: async (_url: string, _body: string) => (++n < 2 ? { status: 503 } : { status: 200, json: { status: 1, accepted: 3, rejected: [], warnings: [] } }),
    };
    const { c } = mk({ transport, onRequest: (i: RequestInfo) => infos.push(i) });
    cap(c, 3);
    await c.flush();
    await vi.waitFor(() => expect(infos).toHaveLength(1));
    expect(infos[0]).toMatchObject({ status: 200, attempts: 2, events: 3, gzip: false, accepted: 3, rejected: [], warnings: [] });
  });
});

describe("shutdown", () => {
  it("returns flushed and dropped", async () => {
    const { c } = mk();
    cap(c, 3);
    expect(await c.shutdown()).toEqual({ flushed: 3, dropped: 0 });
  });

  it("counts a failed batch as dropped", async () => {
    const { c } = mk({}, (async () => new Response("", { status: 400 })) as unknown as typeof fetch);
    cap(c, 2);
    expect(await c.shutdown()).toEqual({ flushed: 0, dropped: 2 });
  });

  it("gives up after timeoutMs and counts the rest as dropped", async () => {
    const { c } = mk({}, (() => new Promise(() => undefined)) as unknown as typeof fetch);
    cap(c, 2);
    expect(await c.shutdown({ timeoutMs: 30 })).toEqual({ flushed: 0, dropped: 2 });
  });
});

class MemOutbox implements Outbox {
  items: { uuid: string }[] = [];
  acked: string[] = [];
  push(e: never[]) {
    this.items.push(...(e as { uuid: string }[]));
  }
  drain(max: number) {
    return this.items.slice(0, max) as never[];
  }
  ack(ids: string[]) {
    this.acked.push(...ids);
    this.items = this.items.filter((i) => !ids.includes(i.uuid));
  }
}

describe("outbox", () => {
  it("writes to the outbox, sends from it and acks after success", async () => {
    const ob = new MemOutbox();
    const { c, gw } = mk({ outbox: ob });
    cap(c, 3);
    await c.flush();
    expect(gw.events().map((e) => e.event)).toEqual(["e0", "e1", "e2"]);
    expect(ob.acked).toHaveLength(3);
    expect(ob.items).toHaveLength(0);
    expect(await c.shutdown()).toEqual({ flushed: 0, dropped: 0 });
  });

  it("keeps events unacked when delivery keeps failing, and a new sender delivers them", async () => {
    const ob = new MemOutbox();
    const down = mk({ outbox: ob, fetchRetryCount: 1 }, (async () => new Response("", { status: 503 })) as unknown as typeof fetch);
    cap(down.c, 2);
    expect(await down.c.shutdown()).toEqual({ flushed: 0, dropped: 0 });
    expect(ob.items).toHaveLength(2);
    expect(ob.acked).toHaveLength(0);
    const up = mk({ outbox: ob, flushIntervalMs: 5 });
    await up.c.flush();
    expect(up.gw.events()).toHaveLength(2);
    expect(ob.items).toHaveLength(0);
  });

  it("acks and drops a batch the gateway rejects", async () => {
    const ob = new MemOutbox();
    const errs: unknown[] = [];
    const { c } = mk({ outbox: ob, onError: (e: unknown) => errs.push(e) }, (async () => new Response("", { status: 400 })) as unknown as typeof fetch);
    cap(c);
    await c.flush();
    expect(ob.items).toHaveLength(0);
    expect(errs).toHaveLength(1);
  });
});
