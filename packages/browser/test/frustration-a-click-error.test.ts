import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("an alert within 2 s of a click becomes click_error on the clicked element", async () => {
  const { capture, stop } = setup("click_error", '<button id="pay">Pay</button>');
  document.getElementById("pay")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await tick(500);
  const d = document.createElement("div");
  d.setAttribute("role", "alert");
  d.textContent = "Payment failed";
  document.body.appendChild(d);
  await tick(1);
  expect(props(capture, "click_error")[0]).toMatchObject({ selector: "button#pay", message: "Payment failed" });
  stop();
});
