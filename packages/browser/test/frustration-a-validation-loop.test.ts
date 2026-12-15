import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires at the 3rd invalid event", () => {
  const { capture, stop } = setup("validation_loop", '<form><input id="e" required></form>');
  const e = document.getElementById("e")!;
  for (let i = 0; i < 3; i++) e.dispatchEvent(new Event("invalid"));
  expect(props(capture, "validation_loop")[0]).toMatchObject({ field: "input#e", invalid_count: 3 });
  stop();
});

it("counts aria-invalid toggles", async () => {
  const { capture, stop } = setup("validation_loop", '<input id="e">');
  const e = document.getElementById("e")!;
  for (let i = 0; i < 3; i++) {
    e.setAttribute("aria-invalid", "true");
    await tick(1);
    e.setAttribute("aria-invalid", "false");
    await tick(1);
  }
  expect(props(capture, "validation_loop")).toHaveLength(1);
  stop();
});
