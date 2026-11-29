// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { connect } from "../src/renderer.js";
import { makeBridge } from "../src/preload.js";
import type { Op } from "../src/index.js";

afterEach(() => void delete (globalThis as Record<string, unknown>)["lucida"]);

function install() {
  const ops: Op[] = [];
  (globalThis as Record<string, unknown>)["lucida"] = makeBridge(async (op) => (ops.push(op), op.op === "flag" ? "v2" : undefined));
  return ops;
}

it("throws without a bridge, forwards calls and screen with one", async () => {
  expect(() => connect()).toThrow(/no bridge/);
  const ops = install();
  const c = connect({ screen: "editor" });
  await c.capture("x");
  expect(await c.isFeatureEnabled("f")).toBe(true);
  expect(ops.map((o) => o.op)).toEqual(["screen", "capture", "flag"]);
});

it("autocapture is off by default and sends DOM clicks over the bridge when on", async () => {
  const ops = install();
  document.body.innerHTML = '<button id="b">Save</button>';
  const off = connect();
  document.getElementById("b")!.click();
  expect(ops.filter((o) => o.op === "capture")).toHaveLength(0);
  off.stop();
  const on = connect({ autocapture: true });
  document.getElementById("b")!.click();
  await new Promise((r) => setTimeout(r, 0));
  expect(ops.some((o) => o.op === "capture" && o.event === "$autocapture")).toBe(true);
  on.stop();
});
