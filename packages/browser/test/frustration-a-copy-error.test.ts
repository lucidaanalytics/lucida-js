import { afterEach, expect, it, vi } from "vitest";
import { props, setup } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires when the selection is inside an error element", () => {
  const { capture, stop } = setup("copy_error", '<p class="form-error" id="e">Invalid email</p>');
  const e = document.getElementById("e")!;
  const r = document.createRange();
  r.selectNodeContents(e);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(r);
  document.dispatchEvent(new Event("copy", { bubbles: true }));
  expect(props(capture, "copy_error")[0]).toMatchObject({ message: "Invalid email" });
  stop();
});
