/** Guide content types (split from types.ts; import them from types.ts). */
import type { PropFilter, TargetConditions } from "./types.js";

export interface GuideButton {
  label: string;
  action: "next" | "back" | "dismiss" | "link" | "event" | "start_tour" | "snooze";
  url?: string;
  /** With `snooze`: hide the guide and show it again after this many hours (1..720). */
  snooze_hours?: number;
  event?: string;
  /** With `next`: jump to a LATER step id, or "end". */
  goto?: string;
}

export interface GuideStep {
  id: string;
  title?: string;
  body?: string;
  selector?: string;
  /** Tried in order when `selector` matches nothing (e.g. a stable data attribute, then a class path). */
  fallback_selectors?: string[];
  /** Tooltip / tour: wait up to this long (ms, default 3000, max 15000) for the target to appear before showing the step unanchored. */
  wait_ms?: number;
  /** How the step moves on: its buttons (default), a click on the target, or a `change` of the target field (value never read). */
  advance?: "button" | "click" | "input";
  /** Close the step (as dismissed, reason `auto_close`) after this many seconds (1..600). */
  auto_close_s?: number;
  /** Last step: a short confetti burst on completion (skipped under prefers-reduced-motion). */
  confetti?: boolean;
  /** Act on the page when the step shows. Never on password / masked / card fields; values are never read. */
  automation?: GuideAutomation;
  /** Mobile anchor (accessibility identifier / view tag / Flutter key / RN testID); the web ignores it. */
  native_id?: string;
  /** `form_validation` guides: the field and its format rules. */
  validation?: { selector: string; rules: GuideRule[] };
  placement?: "top" | "bottom" | "left" | "right";
  /** Page (URL substring) this step lives on; a tour waits for it across navigations. */
  url?: string;
  buttons?: GuideButton[];
  /** First matching rule wins when Next is pressed on a step with no `goto`. Keys are person properties. */
  branch?: Array<{ key: string; op: PropFilter["op"] | "element_present" | "element_absent" | "flag_on" | "flag_off"; value?: unknown; goto: string }>;
  /** Checklist item: completes itself when this event is captured (all `props` equal). */
  complete_on?: { event: string; props?: Record<string, string | number | boolean> };
  /** Per-locale text; `buttons` are labels by position. */
  i18n?: Record<string, { title?: string; body?: string; buttons?: string[] }>;
  /** Rich media under the text (https only; embeds are sandboxed iframes of known video hosts). */
  media?: GuideMedia[];
  /** Resource-center module this item renders: other guides, announcements, or help-doc search. */
  module?: "guides" | "announcements" | "search";
  /** `guides` module: which guides to list (default: every tour, checklist and modal). */
  guide_ids?: string[];
  /** `search` module: help-doc search URL with `{q}`, opened in a new tab. */
  search_url?: string;
}

export interface GuideAutomation {
  action: "click" | "focus" | "fill";
  selector: string;
  /** `fill` only: a builder-set constant. */
  value?: string;
}

/** One format rule of a `form_validation` step (checked in the page; the value never leaves it). */
export interface GuideRule {
  type: "required" | "email" | "url" | "phone" | "regex" | "min_length" | "max_length" | "number";
  value?: string | number;
  message: string;
}

/** Colors (#hex), radius and font applied to the rendered guide. */
export interface GuideTokens {
  background?: string;
  text?: string;
  accent?: string;
  radius?: number;
  /** CSS font-family list (letters, digits, spaces, commas, quotes, hyphens). */
  font?: string;
  shadow?: "none" | "sm" | "lg";
  button_radius?: number;
  /** Secondary (non-first) buttons. */
  secondary?: string;
  secondary_text?: string;
}

export interface GuideMedia {
  type: "image" | "video" | "embed";
  url: string;
  alt?: string;
}

export type GuideKind = "tooltip" | "modal" | "banner" | "tour" | "checklist" | "resource_center" | "announcement" | "hotspot" | "beacon" | "badge" | "launcher" | "slideout" | "inline" | "carousel" | "form_validation";

/** Shape of go/gateway GET /v1/guides; conditions are the client targeting keys. */
export interface Guide {
  id: string;
  name: string;
  kind: GuideKind;
  steps: GuideStep[];
  conditions: TargetConditions;
  appearance?: {
    i18n?: Record<string, { name?: string }>;
    launcher_label?: string;
    tokens?: GuideTokens;
    /** Dark variant, used when `theme_mode` is dark, or auto and the visitor prefers dark. */
    dark?: { tokens?: GuideTokens };
    theme_mode?: "auto" | "light" | "dark";
    /** Theme font (resolved by the gateway from `theme_id`); `tokens.font` wins. */
    font_family?: string;
    /** Dim the page behind the guide (default: modal only). */
    overlay?: boolean;
    /** Close (as dismissed) on a click outside the guide (default: modal only). */
    dismiss_on_outside_click?: boolean;
    /** Slideout edge. */
    side?: "left" | "right";
    [k: string]: unknown;
  };
  version?: number;
  /** When the guide first went live (announcements list newest first). */
  published_at?: string;
  /** A draft served to one of its QA users (gateway): targeting is skipped, events carry `$guide_preview`. */
  preview?: boolean;
  /** This person is in the guide's holdout (decided by the gateway); the guide carries no steps. */
  held_out?: boolean;
  /** A workflow queued this guide for this person (gateway): it shows on the next eligible page view, skipping delay, sampling and wait_days. */
  queued?: boolean;
}
