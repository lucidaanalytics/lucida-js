import type { Props } from "@lucida-analytics/sdk-core";
import type { AutocaptureConfig, Host } from "../../types.js";
import { buildChain } from "../chain.js";
import { cssSelector, landmarkOf } from "../click.js";
import { hidden } from "../events.js";

const OPT_OUT = ".lc-no-rageclick,[data-lc-no-rageclick],.lc-no-capture,[data-lc-no-capture],.lc-mask,[data-lc-mask],[data-lc-block]";
const DEDUPE_MS = 10_000;
const SENSITIVE = /(?:\d[ -]?){9,}/;

export interface Ctx {
  host: Host;
  /** Capture one `$frustration` for `el` unless opted out or already sent for this kind+element within 10 s. */
  fire(kind: string, el: Element, extra?: Props): boolean;
  /** Masked, whitespace-collapsed text of an error element (max 120 chars); undefined when masked or sensitive. */
  message(el: Element): string | undefined;
  optedOut(el: Element): boolean;
}

export function makeCtx(host: Host): Ctx {
  const cfg: AutocaptureConfig = typeof host.config.autocapture === "object" ? host.config.autocapture : {};
  const sent = new WeakMap<Element, Map<string, number>>();
  const optedOut = (el: Element): boolean => !!el.closest(OPT_OUT) || hidden(el, cfg);
  return {
    host,
    optedOut,
    message(el) {
      if (optedOut(el) || cfg.captureText === false) return undefined;
      const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      return t && !SENSITIVE.test(t) ? t.slice(0, 120) : undefined;
    },
    fire(kind, el, extra = {}) {
      if (optedOut(el)) return false;
      const now = Date.now();
      const m = sent.get(el) ?? new Map<string, number>();
      sent.set(el, m);
      const last = m.get(kind);
      if (last !== undefined && now - last < DEDUPE_MS) return false;
      m.set(kind, now);
      const text = cfg.captureText === false ? undefined : buildChain(el, true, el, cfg.attributeIgnore).find((e) => e.text)?.text;
      const landmark = landmarkOf(el);
      host.client.capture("$frustration", {
        kind,
        selector: cssSelector(el),
        ...(text ? { el_text: text } : {}),
        ...(landmark ? { landmark } : {}),
        pathname: location.pathname,
        $lc_client_signal: true,
        ...extra,
      });
      return true;
    },
  };
}
