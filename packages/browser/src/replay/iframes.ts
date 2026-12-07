import type { Host } from "../types.js";

/** Cross-origin iframe capture helpers (LC-EXP-24). rrweb trusts any `type:"rrweb"` message whose origin matches its own claim, so the allowlists live here. */

export const inIframe = (): boolean => window.parent !== window;

/** Origin of the embedding page: ancestorOrigins where available (Chromium/Safari), else the referrer. */
export function parentOrigin(): string | undefined {
  const anc = (location as { ancestorOrigins?: ArrayLike<string> }).ancestorOrigins;
  if (anc?.length) return anc[0];
  try {
    return document.referrer ? new URL(document.referrer).origin : undefined;
  } catch {
    return undefined;
  }
}

/** Iframe side: may this frame post its events to the embedding page? */
export const mayPostToParent = (allowed: string[]): boolean => {
  const o = parentOrigin();
  return !!o && allowed.includes(o);
};

/**
 * Parent side: drops rrweb messages from origins off the allowlist before rrweb's own listener
 * sees them (ours is registered first and stops propagation). Returns the unregister function.
 */
export function guardIframeMessages(allowed: string[]): () => void {
  const h = (e: MessageEvent): void => {
    const d = e.data as { type?: unknown } | null;
    if (d && typeof d === "object" && d.type === "rrweb" && !allowed.includes(e.origin)) e.stopImmediatePropagation();
  };
  window.addEventListener("message", h);
  return () => window.removeEventListener("message", h);
}

const ASK = "lc:consent?";
const SAY = "lc:consent";
type Consent = { analytics?: boolean; replay?: boolean; marketing?: boolean };

/**
 * Parent side: answers an allowed frame's consent question and pushes every later change to the page's
 * iframes (postMessage drops it for any frame not on an allowed origin). Returns the teardown.
 */
export function shareConsent(host: Host, allowed: string[]): () => void {
  let closed = false;
  const say = (): { type: string; consent: Consent } => ({ type: SAY, consent: host.client.getConsent() });
  const h = (e: MessageEvent): void => {
    const d = e.data as { type?: unknown } | null;
    if (d?.type === ASK && allowed.includes(e.origin)) (e.source as Window | null)?.postMessage(say(), e.origin);
  };
  window.addEventListener("message", h);
  host.core.onChange((c) => {
    if (closed || c !== "consent") return;
    for (const f of Array.from(document.querySelectorAll("iframe"))) for (const o of allowed) f.contentWindow?.postMessage(say(), o);
  });
  return () => {
    closed = true;
    window.removeEventListener("message", h);
  };
}

/**
 * Iframe side (`inheritConsent: true`): takes the embedding page's consent instead of asking the visitor again.
 * Only the parent window on an allowed origin is believed. Returns the teardown.
 */
export function inheritConsent(host: Host, allowed: string[]): () => void {
  const parent = parentOrigin();
  if (!inIframe() || !parent || !allowed.includes(parent)) return () => undefined;
  const h = (e: MessageEvent): void => {
    const d = e.data as { type?: unknown; consent?: Consent } | null;
    if (e.source !== window.parent || e.origin !== parent || d?.type !== SAY || !d.consent) return;
    const c: Consent = {};
    for (const k of ["analytics", "replay", "marketing"] as const) if (typeof d.consent[k] === "boolean") c[k] = d.consent[k];
    host.client.setConsent(c);
  };
  window.addEventListener("message", h);
  window.parent.postMessage({ type: ASK }, parent);
  return () => window.removeEventListener("message", h);
}
