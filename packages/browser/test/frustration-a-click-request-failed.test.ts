import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());

it("fires when a fetch fails right after a click, without the query", async () => {
  const orig = window.fetch;
  window.fetch = (() => Promise.resolve(new Response("no", { status: 500 }))) as typeof fetch;
  const { capture, stop } = setup("click_request_failed", '<button id="b">Go</button>');
  document.getElementById("b")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await window.fetch("https://shop.test/api/cart?token=secret", { method: "post" });
  await tick(2100);
  expect(props(capture, "click_request_failed")[0]).toMatchObject({ request_url: "https://shop.test/api/cart", request_method: "POST", response_status: 500 });
  stop();
  window.fetch = orig;
});
