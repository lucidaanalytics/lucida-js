import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires with response_ms when the DOM changes after 3 s", async () => {
  const { capture, stop } = setup("slow_response", '<div><button id="b">Load</button></div>');
  const b = document.getElementById("b")!;
  b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await tick(3500);
  b.setAttribute("data-done", "1");
  await tick(10);
  expect(props(capture, "slow_response")[0].response_ms).toBeGreaterThan(3000);
  stop();
});

it("stays quiet for a fast response", async () => {
  const { capture, stop } = setup("slow_response", '<div><button id="b">Load</button></div>');
  const b = document.getElementById("b")!;
  b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await tick(500);
  b.setAttribute("data-done", "1");
  await tick(4000);
  expect(capture).not.toHaveBeenCalled();
  stop();
});
