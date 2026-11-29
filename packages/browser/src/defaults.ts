import type { BrowserConfig } from "./types.js";

/**
 * `defaults: "YYYY-MM-DD"` presets: the newest row dated on or before the given date applies under the page's own
 * config. A new default is added as a new row, so a page pinned to an older date keeps the behaviour it was built on.
 */
export const CONFIG_PRESETS: ReadonlyArray<readonly [string, Partial<BrowserConfig>]> = [["2026-11-29", { autocapture: { deadSwipes: {} } }]];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The page config over the preset for `config.defaults` (object options merge one level; `true` counts as `{}`). */
export function withDefaults(config: BrowserConfig): BrowserConfig {
  const day = config.defaults;
  let preset: Partial<BrowserConfig> | undefined;
  for (const [date, p] of CONFIG_PRESETS) if (day && date <= day) preset = p;
  if (!preset) return config;
  const out: Record<string, unknown> = { ...preset, ...config };
  const own = config as Record<string, unknown>;
  for (const [k, v] of Object.entries(preset)) {
    const mine = own[k];
    if (isObj(v) && (mine === undefined || mine === true || isObj(mine))) out[k] = { ...v, ...(isObj(mine) ? mine : {}) };
  }
  return out as BrowserConfig;
}
