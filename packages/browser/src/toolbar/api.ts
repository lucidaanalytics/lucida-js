import { evaluateAll } from "@lucida-analytics/sdk-core";
import type { EvalContext, EvalResult, FlagDefinition } from "@lucida-analytics/sdk-core";
import type { Guide, GuideStep, Host } from "../types.js";
import { defaultUiHost } from "../ui-host.js";

/** Session derived from the POST /v1/toolbar/exchange response (contract: sdks/browser/README.md). */
export interface ToolbarSession {
  session_token: string;
  project_id: string;
  expires_at?: string;
  permissions?: string[];
  user?: { email?: string };
}

/** One alternative of an action (lc_query `ActionStep`): every set field must match. */
export interface ActionStep {
  event?: string;
  selector?: string;
  text?: string;
  text_match?: "exact" | "contains";
  href?: string;
  href_match?: "exact" | "contains";
  url?: string;
  url_match?: "exact" | "contains" | "regex";
}

/** Visual event definition: the action matches when any step (picked element) does. */
export interface ActionDraft {
  name: string;
  steps: ActionStep[];
}

export interface SavedAction extends ActionDraft {
  id: string;
}

export type HeatType = "click" | "rage" | "dead" | "move" | "scroll";

/** `GET /heatmaps` for click/rage/dead/move: binned page coordinates. */
export interface HeatBins {
  /** `users`: distinct people in the bin (absent from older servers). */
  bins: Array<{ x: number; y: number; count: number; sessions: number; users?: number }>;
  total: number;
  max: number;
  x_bins: number;
  y_bin_px: number;
}
/** Toolbar heatmap narrowing, the same query params the web heatmap page sends; flag and variant go together. */
export interface HeatFilter {
  from?: string;
  to?: string;
  flag?: string;
  variant?: string;
}

/** `GET /heatmaps?type=scroll`: share of sessions reaching each 10% of the page. */
export interface ScrollReach {
  sessions: number;
  reach: Array<{ depth_pct: number; sessions: number }>;
}
/** `GET /heatmaps/confetti`: `dots` are `[x share of the width, y in page px, legend index]` (N-DXA-3). */
export interface Confetti {
  legend: Array<{ value: string; clicks: number }>;
  dots: Array<[number, number, number]>;
}
export interface HeatElement {
  selector: string;
  clicks: number;
  rage_clicks: number;
  dead_clicks: number;
  click_share: number | null;
}
export interface ElementPage {
  key: "selector" | "href";
  data: HeatElement[];
  next_cursor: string | null;
}
export interface ToolbarFlag {
  key: string;
  variants?: Array<{ key: string }>;
}

/** The experiment fields the visual editor reads and writes (GET/PATCH /experiments/{id}). */
export interface EditorExperiment {
  id: string;
  name: string;
  status: string;
  variants: Array<{ key: string; allocation_pct: number; payload?: Record<string, unknown> }>;
}

/** Guide document as the lc-api guides routes accept it (POST/PUT /guides). */
export interface GuideDoc {
  name: string;
  kind: Guide["kind"];
  steps: GuideStep[];
  targeting?: Record<string, unknown>;
}
export interface SavedGuide extends GuideDoc {
  id: string;
  status?: string;
}

/** `POST /guides/draft`: an unsaved guide the builder loads for editing. */
export interface GuideDraftReply {
  kind: Guide["kind"];
  name: string;
  steps: GuideStep[];
  targeting?: Record<string, unknown>;
}

export type NoteStatus = "pending" | "acknowledged" | "resolved" | "dismissed";
/** A field note as POST /page-notes takes it: pinned element, page path (no query string) and viewport. */
export interface NoteDraft {
  selector: string;
  url_path: string;
  viewport_w: number;
  viewport_h: number;
  body: string;
}
export interface PageNote extends NoteDraft {
  id: string;
  status: NoteStatus;
  author: string | null;
  assignee: string | null;
  screenshot_asset: string | null;
  created_at: string;
}

/** Scope the guide builder needs. */
export const GUIDE_SCOPE = "guides:write";
/** Scope field notes need (LC-EXP-108). */
export const NOTES_SCOPE = "notes:write";
/** Scope the experiment visual editor needs (LC-EXT-37). */
export const EXPERIMENT_SCOPE = "experiments:write";
/** `?__lc_edit=<experiment id>` opens the visual editor for that experiment (with a toolbar token). */
export const EDIT_PARAM = "__lc_edit";

export const TOOLBAR_PARAM = "__lc_toolbar";

/** Exchange the one-time `?__lc_toolbar=<token>` for a short-lived session. null = rejected. */
/** Where the toolbar talks to the Lucida API: `uiHost` when ingestion goes through a reverse proxy that only forwards capture. */
export const toolbarHost = (host: Host): string => (host.config.uiHost ?? defaultUiHost(host.config.apiHost ?? "")).replace(/\/+$/, "");

export async function exchangeToken(host: Host, token: string): Promise<ToolbarSession | null> {
  try {
    const r = await host.fetch(`${toolbarHost(host)}/v1/toolbar/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      body: JSON.stringify({ token, origin: location.origin }),
    });
    if (!r.ok) return null;
    const b = (await r.json()) as { token: string; project_id: string; scopes: string[]; expires_at: string };
    return { session_token: b.token, project_id: b.project_id, expires_at: b.expires_at, permissions: b.scopes };
  } catch {
    return null;
  }
}

/** Authenticated calls with the session bearer token. Failures resolve to null. */
export function toolbarApi(host: Host, s: ToolbarSession) {
  const base = `${toolbarHost(host)}/v1/projects/${encodeURIComponent(s.project_id)}`;
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T | null> => {
    try {
      const r = await host.fetch(base + path, {
        ...init,
        credentials: "omit",
        headers: { Authorization: `Bearer ${s.session_token}`, "Content-Type": "application/json" },
      });
      return r.ok ? ((await r.json()) as T) : null;
    } catch {
      return null;
    }
  };
  /** PUT a PNG; true when stored. */
  const putPng = async (path: string, png: Blob): Promise<boolean> => {
    try {
      const r = await host.fetch(base + path, {
        method: "PUT",
        credentials: "omit",
        headers: { Authorization: `Bearer ${s.session_token}`, "Content-Type": "image/png" },
        body: png,
      });
      return r.ok;
    } catch {
      return false;
    }
  };
  const heatQ = (path: string, viewport: string, f: HeatFilter = {}) => {
    const extra = Object.entries({ from: f.from, to: f.to, ...(f.flag && f.variant ? { flag: f.flag, variant: f.variant } : {}) })
      .filter(([, v]) => v)
      .map(([k, v]) => `&${k}=${encodeURIComponent(v as string)}`)
      .join("");
    return `url=${encodeURIComponent(path)}&viewport=${viewport}${extra}`;
  };
  return {
    scopes: s.permissions ?? [],
    createAction: (a: ActionDraft) => call<SavedAction>("/actions", { method: "POST", body: JSON.stringify(a) }),
    updateAction: (id: string, a: ActionDraft) =>
      call<SavedAction>(`/actions/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(a) }),
    /** Resolves true when the server deleted it (204 has no body). */
    deleteAction: async (id: string): Promise<boolean> => {
      try {
        const r = await host.fetch(`${base}/actions/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "omit",
          headers: { Authorization: `Bearer ${s.session_token}` },
        });
        return r.ok;
      } catch {
        return false;
      }
    },
    /** Store the element screenshot of an action (PNG); true when saved. */
    putActionScreenshot: (id: string, png: Blob) => putPng(`/actions/${encodeURIComponent(id)}/screenshot`, png),
    /** Field notes (LC-EXP-108) pinned on one page path, newest first. */
    listNotes: (path: string) => call<{ data: PageNote[] }>(`/page-notes?limit=100&url_path=${encodeURIComponent(path)}`).then((r) => r?.data ?? []),
    createNote: (n: NoteDraft) => call<PageNote>("/page-notes", { method: "POST", body: JSON.stringify(n) }),
    updateNote: (id: string, patch: { status?: NoteStatus; body?: string }) =>
      call<PageNote>(`/page-notes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    putNoteScreenshot: (id: string, png: Blob) => putPng(`/page-notes/${encodeURIComponent(id)}/screenshot`, png),
    listActions: () => call<{ data: SavedAction[] }>("/actions?limit=200").then((r) => r?.data ?? []),
    flags: () => call<{ data: ToolbarFlag[] }>("/flags?limit=200").then((r) => r?.data ?? []),
    /**
     * Every flag as another person would get it ("evaluate as"): the side-effect-free dry run serves the definitions and
     * that person's segment memberships, the shared evaluator decides here. null when refused (needs `flags:read`).
     */
    evaluateAs: async (distinctId: string, personProps: Record<string, unknown> = {}, groups?: Record<string, string>): Promise<Record<string, EvalResult> | null> => {
      const context = { distinct_id: distinctId, person_properties: personProps, ...(groups && Object.keys(groups).length ? { groups } : {}) };
      const r = await call<{ flags: unknown[]; context: Record<string, unknown> }>("/flags/dry-run", {
        method: "POST",
        body: JSON.stringify({ environment: "production", context }),
      });
      return r ? evaluateAll(r.flags as FlagDefinition[], r.context as unknown as EvalContext) : null;
    },
    /** `path` is the page path (or a `*` pattern); the server bins by its normalized path. */
    heat: (path: string, viewport: string, type: Exclude<HeatType, "scroll">, f?: HeatFilter) =>
      call<HeatBins>(`/heatmaps?${heatQ(path, viewport, f)}&type=${type}`),
    scroll: (path: string, viewport: string, f?: HeatFilter) => call<ScrollReach>(`/heatmaps?${heatQ(path, viewport, f)}&type=scroll`),
    /** Click dots coloured by `breakdown` (`channel`, `device`, ..., `event:<key>`, `person:<key>`). */
    confetti: (path: string, viewport: string, breakdown: string, f?: HeatFilter) =>
      call<Confetti>(`/heatmaps/confetti?${heatQ(path, viewport, f)}&breakdown=${encodeURIComponent(breakdown)}`),
    elements: (path: string, viewport: string, cursor?: string | null, byHref = false, f?: HeatFilter) =>
      call<ElementPage>(
        `/heatmaps/elements?${heatQ(path, viewport, f)}&limit=50${byHref ? "&key=href" : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      ),
    listGuides: () => call<{ data: SavedGuide[] }>("/guides?limit=100").then((r) => r?.data ?? []),
    createGuide: (g: GuideDoc) => call<SavedGuide>("/guides", { method: "POST", body: JSON.stringify(g) }),
    updateGuide: (id: string, g: GuideDoc) =>
      call<SavedGuide>(`/guides/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(g) }),
    /** Unsaved AI draft from a prompt and/or recorded clicks (deterministic when no LLM is configured). */
    draftGuide: (req: { prompt?: string; recorded_steps?: Array<{ selector: string; url: string; text?: string }> }) =>
      call<GuideDraftReply>("/guides/draft", { method: "POST", body: JSON.stringify(req) }),
    /** Save a project guide theme (toolbar "derive theme from this page"). */
    createTheme: (t: { name: string; tokens: Record<string, unknown>; font_family?: string; radius?: number; custom_css?: string; is_default?: boolean }) =>
      call<{ id: string; name: string }>("/guide-themes", { method: "POST", body: JSON.stringify(t) }),
    experiment: (id: string) => call<EditorExperiment>(`/experiments/${encodeURIComponent(id)}`),
    /** Draft experiments only (the API answers 409 once it runs). */
    saveVariants: (id: string, variants: EditorExperiment["variants"]) =>
      call<EditorExperiment>(`/experiments/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ variants }) }),
    /** Point-and-click goal: click action + proportion metric attached to the experiment. */
    addGoal: (id: string, g: { name: string; selector: string; text?: string; url?: string; role?: "primary" | "secondary" }) =>
      call<{ metric_id: string }>(`/experiments/${encodeURIComponent(id)}/goals`, { method: "POST", body: JSON.stringify(g) }),
    /** Upload an image for an `image` change (PNG, JPEG, GIF or WebP, up to 2 MiB); resolves to its public URL. */
    uploadAsset: async (img: Blob): Promise<string | null> => {
      try {
        const r = await host.fetch(`${base}/experiments/assets`, {
          method: "POST",
          credentials: "omit",
          headers: { Authorization: `Bearer ${s.session_token}`, "Content-Type": img.type || "application/octet-stream" },
          body: img,
        });
        return r.ok ? ((await r.json()) as { url: string }).url : null;
      } catch {
        return null;
      }
    },
  };
}

export type ToolbarApi = ReturnType<typeof toolbarApi>;

const OVERRIDE_KEY = "lc_flag_overrides";

/** Local (this browser only) flag overrides, honoured by the flags module. */
export function setFlagOverride(key: string, value: boolean | string | null): void {
  const o = getFlagOverrides();
  if (value === null) delete o[key];
  else o[key] = value;
  try {
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(o));
  } catch {
    /* storage blocked: override lasts until reload only */
  }
}

export function getFlagOverrides(): Record<string, boolean | string> {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDE_KEY) ?? "{}") as Record<string, boolean | string>;
  } catch {
    return {};
  }
}
