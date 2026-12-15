import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup } from "./frustration-b-helpers.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const tick = async () => {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(10);
};

describe("modal_bounce", () => {
  it("fires when a dialog is reopened twice within 20 s", async () => {
    document.body.innerHTML = `<div id="m" role="dialog" hidden>Hi</div>`;
    const m = document.querySelector("#m")!;
    const s = setup("modal_bounce");
    for (let i = 0; i < 3; i++) {
      m.removeAttribute("hidden");
      await tick();
      m.setAttribute("hidden", "");
      await tick();
    }
    m.removeAttribute("hidden");
    await tick();
    expect(s.props()[0]).toMatchObject({ kind: "modal_bounce", reopens: 2, selector: "div#m" });
  });
});

describe("hover_hunt", () => {
  it("fires after 4 look-clickable elements are hovered 800 ms each", () => {
    document.body.innerHTML = [1, 2, 3, 4].map((i) => `<span class="btn" id="e${i}">x</span>`).join("");
    const s = setup("hover_hunt");
    for (let i = 1; i <= 4; i++) {
      document.querySelector(`#e${i}`)!.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      vi.advanceTimersByTime(900);
    }
    expect(s.props()[0]).toMatchObject({ kind: "hover_hunt", elements: 4 });
  });
});
