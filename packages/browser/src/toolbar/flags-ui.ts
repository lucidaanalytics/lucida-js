import type { EvalResult } from "@lucida-analytics/sdk-core";
import type { FlagValue, Host } from "../types.js";
import type { ToolbarApi, ToolbarFlag } from "./api.js";
import { getFlagOverrides, setFlagOverride } from "./api.js";
import { btn, el, input, labelled, select } from "./dom.js";
import { startCompare } from "./flag-compare.js";

const DEFAULT = "__default";

/** The values a flag can be forced to: on/off for boolean flags, each variant key for multivariate ones. */
export function overrideChoices(f: ToolbarFlag | undefined, current: FlagValue | undefined): Array<[string, string]> {
  const vs = f?.variants?.map((v) => v.key) ?? [];
  const values = vs.length ? vs : typeof current === "string" ? [current] : [];
  return [[DEFAULT, "(no override)"], ["true", "on"], ["false", "off"], ...values.map((v): [string, string] => [`v:${v}`, v])];
}

const encode = (v: FlagValue | undefined): string => (v === undefined ? DEFAULT : typeof v === "boolean" ? String(v) : `v:${v}`);
const decode = (s: string): FlagValue | null => (s === DEFAULT ? null : s === "true" ? true : s === "false" ? false : s.slice(2));

/** "value (reason)" of an evaluate-as result; the server-only reasons stay visible as such. */
export const asLabel = (r: EvalResult | undefined): string => (r ? `${String(r.variant ?? r.value)} (${r.reason})` : "-");

/** The overrides that reproduce an evaluate-as result here (flags only the server can decide are left alone). */
export function overridesFrom(results: Record<string, EvalResult>): Record<string, boolean | string> {
  const out: Record<string, boolean | string> = {};
  for (const [k, r] of Object.entries(results)) {
    if (r.reason !== "requires_server") out[k] = r.variant ?? r.value;
  }
  return out;
}

/** Parse the optional person properties JSON; null when it is not an object. */
export function parseProps(text: string): Record<string, unknown> | null {
  if (!text.trim()) return {};
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Per-browser flag overrides: search, a value picker per flag (variants included) and a reload prompt. */
export function flagsPanel(host: Host, api: ToolbarApi): { node: HTMLElement; teardown: () => void } {
  const node = el("div");
  const search = input("", "Search flags");
  const list = el("div");
  const reload = el("div");
  let live: Record<string, FlagValue> = {};
  let defs: ToolbarFlag[] = [];
  let evalAs: Record<string, EvalResult> | null = null;
  const who = input("", "distinct_id");
  const props = input("", '{"plan":"pro"}');
  const asNote = el("div");
  const promptReload = (): void => void reload.replaceChildren(el("span", "Overrides apply on the next page load. "), btn("Reload now", () => location.reload()));
  const render = (): void => {
    const ov = getFlagOverrides();
    const q = search.value.trim().toLowerCase();
    const keys = [...new Set([...defs.map((d) => d.key), ...Object.keys(live)])].filter((k) => !q || k.toLowerCase().includes(q)).sort();
    list.replaceChildren(
      ...keys.map((k) => {
        const s = select(overrideChoices(defs.find((d) => d.key === k), ov[k] ?? live[k]), encode(ov[k]));
        s.onchange = () => {
          setFlagOverride(k, decode(s.value));
          promptReload();
          render();
        };
        const row = labelled(`${k} = ${String(ov[k] ?? live[k] ?? "-")}${k in ov ? " (override)" : ""}${evalAs ? ` | as ${who.value}: ${asLabel(evalAs[k])}` : ""}`, s);
        const variants = defs.find((d) => d.key === k)?.variants?.map((v) => v.key) ?? [];
        if (variants.length > 1) {
          row.append(
            btn("Compare variants", () => {
              if (!startCompare(k, variants)) reload.replaceChildren(el("span", "Could not start the comparison (browser storage blocked)"));
            }, "Screenshot this page with each variant and show them side by side"),
          );
        }
        return row;
      }),
    );
    if (!keys.length) list.append(el("div", q ? "No flag matches" : "No flags"));
  };
  search.oninput = render;
  const stop = host.client.onFlags((f) => {
    live = f;
    render();
  });
  void api.flags().then((d) => {
    defs = d;
    render();
  });
  const evaluate = btn("Evaluate", async () => {
    const p = parseProps(props.value);
    if (!who.value.trim() || !p) return void asNote.replaceChildren(el("span", "Enter a distinct_id and, optionally, person properties as a JSON object"));
    evalAs = await api.evaluateAs(who.value.trim(), p);
    asNote.replaceChildren(
      el("span", evalAs ? `Showing what ${who.value.trim()} gets. ` : "Could not evaluate: the toolbar session needs flags:read"),
      ...(evalAs ? [btn("Apply as my overrides", () => {
        for (const [k, v] of Object.entries(overridesFrom(evalAs ?? {}))) setFlagOverride(k, v);
        promptReload();
        render();
      })] : []),
    );
    render();
  });
  node.append(
    el("b", "Feature flags (this browser)"),
    labelled("Search", search),
    labelled("Evaluate as", who),
    labelled("Person properties (JSON)", props),
    evaluate,
    asNote,
    list,
    reload,
  );
  return { node, teardown: stop };
}
