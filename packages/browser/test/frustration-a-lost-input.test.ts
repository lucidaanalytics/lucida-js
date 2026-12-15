import { afterEach, expect, it, vi } from "vitest";
import { props, setup } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());
const edit = (id: string) => document.getElementById(id)!.dispatchEvent(new Event("input", { bubbles: true }));

it("reports edited, unsubmitted forms on unload (count only)", () => {
  const { capture, stop, unload } = setup("lost_input", '<form id="f"><input id="a"><input id="b"></form><form id="g"><input id="c"></form>');
  edit("a");
  edit("b");
  edit("c");
  document.getElementById("g")!.dispatchEvent(new Event("submit", { bubbles: true }));
  unload();
  const p = props(capture, "lost_input");
  expect(p).toHaveLength(1);
  expect(p[0]).toMatchObject({ form: "form#f", dirty_fields: 2 });
  stop();
});
