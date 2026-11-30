import { lucidaRecords, maskSelectors, pagePrivacy, policyMatches, resolveReplay, urlAllowed, urlRules } from "../replay/index.js";
import type { MaskSelectors, ReplayConfig, ReplayOwner } from "../replay/index.js";
import type { Host, RemoteConfig } from "../types.js";
import { btn, el } from "./dom.js";

/** Attribute the preview stamps on each element with what a recording would show of it. */
export const PREVIEW_ATTR = "data-lc-privacy-preview";
type Decision = "block" | "mask" | "input";

/** The effective replay masking on one page, plus what a reviewer should know about it. */
export interface PrivacyPlan {
  selectors: MaskSelectors;
  maskInputs: boolean;
  warnings: string[];
}

/** Selectors that parse; the invalid ones are reported (a broken selector in the list masks nothing). */
function validSelectors(list: string[], kind: string, warnings: string[]): string[] {
  return list.filter((s) => {
    try {
      document.createDocumentFragment().querySelector(s);
      return true;
    } catch {
      warnings.push(`The ${kind} selector "${s}" is not valid CSS and protects nothing`);
      return false;
    }
  });
}

/** The same decisions the recorder makes on `url` (site config, remote config, URL rules), as a preview plan. */
export function privacyPlan(local: ReplayConfig, remote: RemoteConfig | null, url: string, owner?: ReplayOwner): PrivacyPlan {
  const warnings: string[] = [];
  if (!remote) warnings.push("Remote replay settings are not loaded (consent pending or offline): showing local settings and defaults");
  if (!lucidaRecords(owner)) warnings.push("Lucida does not record this page (Watchtower owns replay); the preview shows Lucida's rules");
  if (policyMatches(remote?.replay_never_record, url)) warnings.push("This page is on the never-record list: no recording is made here");
  const cfg = resolveReplay(local, remote) ?? resolveReplay(local, null);
  if (remote?.session_recording === false) warnings.push("Session recording is switched off for this project");
  if (!cfg) return { selectors: { mask: [], block: [], unmask: [], maskAllText: false }, maskInputs: true, warnings };
  if (!urlAllowed(url, cfg.include_urls, cfg.exclude_urls)) warnings.push("This URL is excluded from recording");
  if (!cfg.mask_all_inputs) warnings.push("Input values are recorded in clear text (mask_all_inputs is off); passwords stay masked");
  const raw = maskSelectors(cfg, pagePrivacy(urlRules(cfg.url_privacy_rules), url));
  const selectors = {
    mask: validSelectors(raw.mask, "mask", warnings),
    block: validSelectors(raw.block, "block", warnings),
    unmask: validSelectors(raw.unmask, "unmask", warnings),
    maskAllText: raw.maskAllText,
  };
  return { selectors, maskInputs: cfg.mask_all_inputs, warnings };
}

const FORM_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD"]);

/** What a recording shows of `node` under `plan`; null = recorded as is. */
export function decide(node: Element, plan: PrivacyPlan): Decision | null {
  const { mask, block, unmask, maskAllText } = plan.selectors;
  const within = (list: string[]): boolean => list.length > 0 && !!node.closest(list.join(","));
  if (within(block)) return "block";
  if (FORM_TAGS.has(node.tagName) && (plan.maskInputs || (node as HTMLInputElement).type === "password")) return "input";
  if (within(mask)) return "mask";
  return maskAllText && !within(unmask) ? "mask" : null;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const CARD = /\b(?:\d[ -]?){13,19}\b/;

/** Visible (unmasked) text that looks like personal data: an e-mail address or a card number. */
export function exposedPii(root: Element): { emails: number; cards: number } {
  const found = { emails: 0, cards: 0 };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.hasAttribute(PREVIEW_ATTR) || parent.closest("[data-lc-ignore]") || SKIP_TAGS.has(parent.tagName)) continue;
    const text = n.textContent ?? "";
    if (EMAIL.test(text)) found.emails++;
    if (CARD.test(text)) found.cards++;
  }
  return found;
}

/** The preview stylesheet: blocked boxes as hatched placeholders, masked text and inputs blurred out. */
export const PREVIEW_CSS = `
[${PREVIEW_ATTR}="block"]{background:repeating-linear-gradient(45deg,#222 0 6px,#444 6px 12px)!important;outline:2px solid #e44!important}
[${PREVIEW_ATTR}="block"] *{visibility:hidden!important}
[${PREVIEW_ATTR}="mask"],[${PREVIEW_ATTR}="input"]{color:transparent!important;text-shadow:0 0 7px rgba(80,80,80,.9)!important}
[${PREVIEW_ATTR}="input"]{outline:2px dashed #fa4!important}`;

/** Stamps every element under `root` with its decision; returns the counts per decision. */
export function applyPreview(root: Element, plan: PrivacyPlan): Record<Decision, number> {
  const counts: Record<Decision, number> = { block: 0, mask: 0, input: 0 };
  for (const node of [root, ...root.querySelectorAll("*")]) {
    if (SKIP_TAGS.has(node.tagName) || node.closest("[data-lc-ignore]")) continue;
    const d = decide(node, plan);
    if (d) {
      node.setAttribute(PREVIEW_ATTR, d);
      counts[d]++;
    } else node.removeAttribute(PREVIEW_ATTR);
  }
  return counts;
}

export function clearPreview(): void {
  for (const node of document.querySelectorAll(`[${PREVIEW_ATTR}]`)) node.removeAttribute(PREVIEW_ATTR);
}

/** Toolbar "Privacy preview": shows this page as a replay would record it, with warnings about the effective rules. */
export function privacyPreview(host: Host, note: (t: string) => void): { node: HTMLElement; teardown: () => void } {
  const node = el("div");
  const list = el("ul", undefined, "margin:4px 0;padding-left:16px");
  let style: HTMLStyleElement | undefined;
  const off = (): void => {
    style?.remove();
    style = undefined;
    clearPreview();
  };
  const show = async (): Promise<void> => {
    const remote = await host.loadConfig();
    const plan = privacyPlan(host.config.replay ?? {}, remote, location.href, host.config.replayOwner ?? host.config.replay?.owner);
    if (!style) {
      style = el("style");
      style.setAttribute("data-lc-ignore", "");
      style.textContent = PREVIEW_CSS;
      document.head.append(style);
    }
    const counts = applyPreview(document.body, plan);
    const pii = exposedPii(document.body);
    const warnings = [...plan.warnings];
    if (pii.emails) warnings.push(`${pii.emails} visible text block(s) contain an e-mail address: add a mask selector`);
    if (pii.cards) warnings.push(`${pii.cards} visible text block(s) look like a card number: add a mask selector`);
    list.replaceChildren(...warnings.map((w) => el("li", w)));
    note(`Privacy preview: ${counts.block} blocked, ${counts.mask} masked, ${counts.input} masked inputs${plan.selectors.maskAllText ? " (mask all text)" : ""}`);
  };
  node.append(
    btn("Show as recorded", () => void show()),
    btn("Refresh", () => void show(), "Re-apply after the page changed"),
    btn("Hide preview", () => (off(), note("Privacy preview off"))),
    list,
  );
  return { node, teardown: off };
}
