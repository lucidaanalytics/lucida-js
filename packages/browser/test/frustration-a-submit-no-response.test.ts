import { afterEach, expect, it, vi } from "vitest";
import { props, setup, tick } from "./frustration-a-helpers.js";

afterEach(() => vi.useRealTimers());
const submit = () => document.getElementById("f")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

it("fires when nothing happens for 4 s", async () => {
  const { capture, stop } = setup("submit_no_response", '<form id="f"><button>Save</button></form>');
  submit();
  await tick(4100);
  expect(props(capture, "submit_no_response")[0]).toMatchObject({ form: "form#f", selector: "form#f" });
  stop();
});

it("does not fire when a request starts", async () => {
  const orig = window.fetch;
  window.fetch = (() => Promise.resolve(new Response("ok"))) as typeof fetch;
  const { capture, stop } = setup("submit_no_response", '<form id="f"></form>');
  submit();
  await window.fetch("https://shop.test/save");
  await tick(4100);
  expect(capture).not.toHaveBeenCalled();
  stop();
  window.fetch = orig;
});
