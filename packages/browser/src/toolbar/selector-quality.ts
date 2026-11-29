import { el } from "./dom.js";

/** Deepest descendant chain (compound selectors) before a selector counts as fragile. */
const MAX_DEPTH = 4;

/** Class names build tools generate: CSS modules, emotion, styled-components, hashed suffixes, Tailwind arbitrary values. */
const GENERATED_CLASS = [
  /^css-(?=[a-z]*\d)[a-z0-9]{5,}/i, // emotion
  /^sc-[a-z0-9]+/i, // styled-components
  /^_[a-f0-9]{5,}$/i,
  /^[a-z][\w-]*__[\w-]*___[a-z0-9]{5,}$/i, // css-modules [name]__[local]___[hash]
  /^[a-z][\w-]*_(?=[a-z]*\d)[a-z0-9]{5,}$/i, // css-modules [local]_[hash]
  /\[.+\]/, // Tailwind arbitrary value, e.g. w-[37px]
];

/** The advice shown under a fragile selector. */
export const SELECTOR_ADVICE = "Add a data-attr or data-lc-* attribute to the element so the selector survives redesigns.";

const classNames = (selector: string): string[] =>
  [...selector.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => (m[1] ?? "").replace(/\\(.)/g, "$1"));

/**
 * Why a CSS selector is likely to break when the page changes (empty when it looks stable): positional
 * pseudo-classes, generated class names and long descendant chains.
 */
export function selectorFragility(selector: string): string[] {
  const s = selector.trim();
  if (!s) return [];
  const out: string[] = [];
  if (/:nth-(?:last-)?(?:child|of-type)\b/.test(s)) out.push("Uses a position (:nth-child / :nth-of-type), which shifts when siblings change");
  const generated = classNames(s).filter((c) => GENERATED_CLASS.some((r) => r.test(c)));
  if (generated.length) out.push(`Uses generated class names (${generated.join(", ")}), which change on every build`);
  // strip attribute values and pseudo arguments so their spaces do not count as combinators
  const depth = s
    .split(",")
    .map((part) => part.replace(/\[[^\]]*\]|\([^)]*\)/g, "").trim().split(/\s*[>+~]\s*|\s+/).filter(Boolean).length)
    .reduce((a, b) => Math.max(a, b), 0);
  if (depth > MAX_DEPTH) out.push(`Chains ${depth} levels deep, so any layout change breaks it`);
  return out;
}

/** A warning line for the toolbar panels, or null when the selector looks stable. */
export function selectorWarning(selector: string | undefined): HTMLElement | null {
  const why = selectorFragility(selector ?? "");
  if (!why.length) return null;
  const w = el("div", `Fragile selector: ${why.join("; ")}. ${SELECTOR_ADVICE}`, "color:#fc4;margin:2px 0");
  w.setAttribute("role", "note");
  return w;
}
