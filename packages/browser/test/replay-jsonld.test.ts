import { describe, expect, it } from "vitest";
import { jsonLdCapture, MAX_JSON_LD } from "../src/replay/jsonld.js";
import { resolveReplay } from "../src/replay/index.js";

const ld = (body: string, attrs = "") => `<script type="application/ld+json" ${attrs}>${body}</script>`;

function capture(over: { masked?: boolean; skip?: string; sid?: () => string; url?: () => string } = {}) {
  const out: Array<{ url: string; data: unknown }> = [];
  const c = jsonLdCapture({
    emit: (p) => out.push(p),
    sessionId: over.sid ?? (() => "s1"),
    url: over.url ?? (() => "https://shop.test/p/1?ref=x"),
    textMasked: () => over.masked ?? false,
    skipSelector: () => over.skip ?? "",
  });
  return { c, out };
}

describe("JSON-LD replay capture", () => {
  it("emits each parseable block once per session and page", () => {
    document.body.innerHTML = ld(`{"@type":"Product","name":"Mug"}`) + ld("{broken") + ld("   ");
    const { c, out } = capture();
    c.scan();
    c.scan();
    expect(out).toEqual([{ url: "https://shop.test/p/1?ref=x", data: { "@type": "Product", name: "Mug" } }]);
  });

  it("re-emits on a new session or a new path", () => {
    document.body.innerHTML = ld(`{"a":1}`);
    let sid = "s1";
    let url = "https://shop.test/a";
    const { c, out } = capture({ sid: () => sid, url: () => url });
    c.scan();
    url = "https://shop.test/a?q=2"; // same path: deduped
    c.scan();
    url = "https://shop.test/b";
    c.scan();
    sid = "s2";
    c.scan();
    expect(out).toHaveLength(3);
  });

  it("skips oversized, masked and mask-all-text blocks", () => {
    document.body.innerHTML = ld(`{"x":"${"a".repeat(MAX_JSON_LD)}"}`) + `<div class="secret">${ld(`{"b":1}`)}</div>`;
    const a = capture({ skip: ".secret" });
    a.c.scan();
    expect(a.out).toEqual([]);
    document.body.innerHTML = ld(`{"b":1}`);
    const b = capture({ masked: true });
    b.c.scan();
    expect(b.out).toEqual([]);
  });

  it("is off unless replay.captureJsonLd is true", () => {
    expect(resolveReplay({}, null)?.captureJsonLd).toBe(false);
    expect(resolveReplay({ captureJsonLd: true }, null)?.captureJsonLd).toBe(true);
  });
});
