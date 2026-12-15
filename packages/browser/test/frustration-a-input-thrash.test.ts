import { afterEach, expect, it, vi } from "vitest";
import { props, setup } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires on the 3rd clear-and-retype cycle", () => {
  const { capture, stop } = setup("input_thrash", '<input id="q">');
  const q = document.getElementById("q") as HTMLInputElement;
  const set = (v: string) => ((q.value = v), q.dispatchEvent(new Event("input", { bubbles: true })));
  for (let i = 0; i < 3; i++) {
    set("abc");
    set("");
    set("x");
  }
  expect(props(capture, "input_thrash")[0]).toMatchObject({ field: "input#q", cycles: 3 });
  expect(JSON.stringify(capture.mock.calls)).not.toContain("abc");
  stop();
});
