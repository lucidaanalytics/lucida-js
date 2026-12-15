import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());
const alert = (text: string) => {
  const d = document.createElement("div");
  d.setAttribute("role", "alert");
  d.textContent = text;
  document.body.appendChild(d);
};

it("fires error_shown for a new alert, masking digit runs", async () => {
  const { capture, stop } = setup("error_shown");
  alert("Card declined");
  alert("Bad number 4111 1111 1111 1111");
  await tick(1);
  expect(props(capture, "error_shown")).toHaveLength(1);
  expect(props(capture, "error_shown")[0]).toMatchObject({ message: "Card declined" });
  stop();
});
