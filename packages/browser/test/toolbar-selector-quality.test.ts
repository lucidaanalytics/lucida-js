import { describe, expect, it } from "vitest";
import { selectorFragility } from "../src/toolbar/index.js";

describe("toolbar selector fragility", () => {
  it("passes stable selectors", () => {
    for (const s of ["", "[data-attr=\"signup\"]", "#checkout .pay-button", "main nav a.cta", "[data-lc-id=\"x y z w v\"]", ".main_title"]) expect(selectorFragility(s)).toEqual([]);
  });

  it("flags positional pseudo-classes", () => {
    for (const s of ["ul > li:nth-child(2)", "p:nth-of-type(1)", "li:nth-last-child(1)", "td:nth-last-of-type(2)"]) expect(selectorFragility(s)[0]).toMatch(/position/);
  });

  it("flags generated class names", () => {
    for (const s of [".css-1x2abc", ".sc-bdVaJa", "._3f9a2c", ".Button__label___a1b2c", ".btn_a1b2c", ".w-\\[37px\\]"]) expect(selectorFragility(s)[0]).toMatch(/generated class names/);
  });

  it("flags descendant chains deeper than four levels", () => {
    expect(selectorFragility("body div > section ul li")[0]).toMatch(/5 levels/);
    expect(selectorFragility("div section ul li")).toEqual([]);
  });
});
