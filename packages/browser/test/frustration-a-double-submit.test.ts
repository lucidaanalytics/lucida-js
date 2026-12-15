import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());
const submit = () => document.getElementById("f")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

it("fires on a 2nd submit within 3 s, not after", async () => {
  const { capture, stop } = setup("double_submit", '<form id="f"></form>');
  submit();
  await tick(3500);
  submit();
  expect(capture).not.toHaveBeenCalled();
  await tick(1000);
  submit();
  expect(props(capture, "double_submit")[0]).toMatchObject({ submits: 2, selector: "form#f" });
  stop();
});
