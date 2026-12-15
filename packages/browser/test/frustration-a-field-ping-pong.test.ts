import { afterEach, expect, it, vi } from "vitest";
import { props, setup } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires after 4 alternations without input", () => {
  const { capture, stop } = setup("field_ping_pong", '<input id="a"><input id="b">');
  const [a, b] = ["a", "b"].map((i) => document.getElementById(i)!) as [HTMLElement, HTMLElement];
  for (const el of [a, b, a, b, a]) el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(props(capture, "field_ping_pong")[0].fields).toEqual(["input#a", "input#b"]);
  stop();
});

it("typing resets the count", () => {
  const { capture, stop } = setup("field_ping_pong", '<input id="a"><input id="b">');
  const [a, b] = ["a", "b"].map((i) => document.getElementById(i)!) as [HTMLElement, HTMLElement];
  for (const el of [a, b, a]) el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  a.dispatchEvent(new Event("input", { bubbles: true }));
  for (const el of [b, a]) el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(capture).not.toHaveBeenCalled();
  stop();
});
