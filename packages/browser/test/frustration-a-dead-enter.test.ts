import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());
const press = (el: Element) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

it("fires on the 2nd dead Enter within 5 s", async () => {
  const { capture, stop } = setup("dead_enter", '<main><button id="go">Go</button></main>');
  const b = document.getElementById("go")!;
  press(b);
  await tick(1100);
  expect(capture).not.toHaveBeenCalled();
  press(b);
  await tick(1100);
  expect(props(capture, "dead_enter")[0]).toMatchObject({ selector: "button#go", el_text: "Go", landmark: "main", presses: 2, $lc_client_signal: true });
  stop();
});

it("does not fire when the DOM responds", async () => {
  const { capture, stop } = setup("dead_enter", '<div><button id="go">Go</button></div>');
  const b = document.getElementById("go")!;
  for (let i = 0; i < 2; i++) {
    press(b);
    b.setAttribute("data-x", String(i));
    await tick(1100);
  }
  expect(capture).not.toHaveBeenCalled();
  stop();
});
