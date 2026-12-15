import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, rect, setup } from "./frustration-b-helpers.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("disabled_click", () => {
  it("fires on the second click within 3 s, once per 10 s", () => {
    document.body.innerHTML = `<button id="b" disabled>Pay</button>`;
    const s = setup("disabled_click");
    const b = document.querySelector("#b")!;
    click(b);
    vi.advanceTimersByTime(1000);
    click(b);
    click(b);
    expect(s.props()).toEqual([expect.objectContaining({ kind: "disabled_click", clicks: 2, el_text: "Pay", $lc_client_signal: true, selector: "button#b" })]);
    s.stop();
  });
  it("honors opt-out", () => {
    document.body.innerHTML = `<button id="b" class="lc-no-rageclick" aria-disabled="true">x</button>`;
    const s = setup("disabled_click");
    click(document.querySelector("#b")!);
    click(document.querySelector("#b")!);
    expect(s.capture).not.toHaveBeenCalled();
  });
});

describe("near_miss_click", () => {
  it("click 8 px outside a button then on it", () => {
    document.body.innerHTML = `<button id="b">Go</button><p id="p">x</p>`;
    rect(document.querySelector("#b")!, { left: 100, right: 200, top: 100, bottom: 140 });
    const s = setup("near_miss_click");
    click(document.querySelector("#p")!, { clientX: 100, clientY: 148 });
    vi.advanceTimersByTime(500);
    click(document.querySelector("#b")!);
    expect(s.props()[0]).toMatchObject({ kind: "near_miss_click", miss_px: 8, target: "button#b" });
  });
});

describe("misclick_shift", () => {
  it("fires when the element under the pointer moved > 20 px", () => {
    document.body.innerHTML = `<button id="a">A</button><button id="c">C</button>`;
    const a = document.querySelector("#a")!;
    rect(a, { top: 0, left: 0 });
    const s = setup("misclick_shift");
    a.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 }));
    rect(a, { top: 60, left: 0 });
    vi.advanceTimersByTime(200);
    click(document.querySelector("#c")!, { clientX: 5, clientY: 5 });
    expect(s.props()[0]).toMatchObject({ kind: "misclick_shift", intended: "button#a", shift_px: 60 });
  });
});
