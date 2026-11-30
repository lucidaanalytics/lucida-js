import { afterEach, describe, expect, it } from "vitest";
import type { RemoteConfig } from "../src/types.js";
import { PREVIEW_ATTR, applyPreview, clearPreview, exposedPii, privacyPlan } from "../src/toolbar/privacy-preview.js";

afterEach(() => {
  document.body.innerHTML = "";
});

const at = (sel: string) => document.querySelector(sel)!.getAttribute(PREVIEW_ATTR);

describe("toolbar privacy preview", () => {
  it("marks blocked, masked and input elements the way the recorder decides", () => {
    document.body.innerHTML = `<div class="card"><span>4111</span></div><p class="secret">x</p><p id="plain">ok</p><input id="q"><div data-lc-ignore><input id="tb"></div>`;
    const plan = privacyPlan({ block_selectors: [".card"], mask_selectors: [".secret"] }, {} as RemoteConfig, "https://a.test/");
    const counts = applyPreview(document.body, plan);
    expect(at(".card")).toBe("block");
    expect(at(".card span")).toBe("block");
    expect(at(".secret")).toBe("mask");
    expect(at("#q")).toBe("input");
    expect(at("#plain")).toBeNull();
    expect(at("#tb")).toBeNull();
    expect(counts).toEqual({ block: 2, mask: 1, input: 1 });
    clearPreview();
    expect(document.querySelectorAll(`[${PREVIEW_ATTR}]`)).toHaveLength(0);
  });

  it("applies URL rules and mask-all-text with the unmask allow-list", () => {
    document.body.innerHTML = `<p id="a">a</p><p id="b" data-lc-unmask>b</p>`;
    const remote = { replay_url_privacy_rules: [{ url: "/checkout*", mask_all_text: true }] } as unknown as RemoteConfig;
    applyPreview(document.body, privacyPlan({}, remote, "https://a.test/checkout/pay"));
    expect(at("#a")).toBe("mask");
    expect(at("#b")).toBeNull();
    applyPreview(document.body, privacyPlan({}, remote, "https://a.test/home"));
    expect(at("#a")).toBeNull();
  });

  it("warns about clear-text inputs, invalid selectors, never-record pages and a missing remote config", () => {
    const plan = privacyPlan({ mask_all_inputs: false, mask_selectors: ["[[bad"] }, { replay_never_record: ["/admin*"] } as RemoteConfig, "https://a.test/admin");
    expect(plan.warnings.join("\n")).toMatch(/clear text/);
    expect(plan.warnings.join("\n")).toMatch(/"\[\[bad" is not valid CSS/);
    expect(plan.warnings.join("\n")).toMatch(/never-record/);
    expect(plan.selectors.mask).not.toContain("[[bad");
    expect(privacyPlan({}, null, "https://a.test/").warnings.join("\n")).toMatch(/not loaded/);
  });

  it("counts visible e-mail addresses and card numbers but not masked ones", () => {
    document.body.innerHTML = `<p>mail me at a@b.co</p><p>4111 1111 1111 1111</p><p class="m">c@d.io</p>`;
    applyPreview(document.body, privacyPlan({ mask_selectors: [".m"] }, {} as RemoteConfig, "https://a.test/"));
    expect(exposedPii(document.body)).toEqual({ emails: 1, cards: 1 });
  });
});
