import { getFlagOverrides, setFlagOverride } from "./api.js";
import { btn, el } from "./dom.js";
import { captureElement } from "./screenshot.js";

/** sessionStorage key of a running comparison: it survives the reload between variants. */
export const COMPARE_KEY = "lc_toolbar_flag_compare";
/** Most variants one comparison captures (each screenshot is kept in sessionStorage until the modal shows). */
export const MAX_COMPARE = 6;
/** Time the page gets after load to render the variant before the capture. */
const SETTLE_MS = 1000;

export interface CompareJob {
  flag: string;
  variants: string[];
  /** Index of the variant this page load shows. */
  index: number;
  /** The override the flag had before the comparison (null = none), restored at the end. */
  original: boolean | string | null;
  shots: Array<{ variant: string; png: string | null }>;
  done?: boolean;
}

/** The next state after capturing the current variant, and the override the next page load needs. */
export function advance(job: CompareJob, png: string | null): { job: CompareJob; override: boolean | string | null } {
  const shots = [...job.shots, { variant: job.variants[job.index] ?? "", png }];
  const index = job.index + 1;
  return index < job.variants.length
    ? { job: { ...job, shots, index }, override: job.variants[index] ?? null }
    : { job: { ...job, shots, index, done: true }, override: job.original };
}

const save = (job: CompareJob | null): boolean => {
  try {
    if (job) sessionStorage.setItem(COMPARE_KEY, JSON.stringify(job));
    else sessionStorage.removeItem(COMPARE_KEY);
    return true;
  } catch {
    return false; // quota or blocked storage: the caller stops the comparison
  }
};

const load = (): CompareJob | null => {
  try {
    return JSON.parse(sessionStorage.getItem(COMPARE_KEY) ?? "null") as CompareJob | null;
  } catch {
    return null;
  }
};

/** Start comparing a multivariate flag: force the first variant and reload; `resumeCompare` carries on after each load. */
export function startCompare(flag: string, variants: string[]): boolean {
  const vs = [...new Set(variants)].slice(0, MAX_COMPARE);
  if (vs.length < 2) return false;
  const job: CompareJob = { flag, variants: vs, index: 0, original: getFlagOverrides()[flag] ?? null, shots: [] };
  if (!save(job)) return false;
  setFlagOverride(flag, vs[0] ?? null);
  location.reload();
  return true;
}

const toDataUrl = (b: Blob): Promise<string | null> =>
  new Promise((ok) => {
    const r = new FileReader();
    r.onload = () => ok(typeof r.result === "string" ? r.result : null);
    r.onerror = () => ok(null);
    r.readAsDataURL(b);
  });

const fixed = (css: string): HTMLDivElement => {
  const d = el("div", undefined, `position:fixed;inset:0;z-index:2147483646;font:13px system-ui;${css}`);
  d.setAttribute("data-lc-ignore", "");
  return d;
};

/** Side-by-side screenshots of every variant. */
function showModal(job: CompareJob): void {
  const m = fixed("background:rgba(0,0,0,.8);color:#eee;overflow:auto;padding:16px");
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-label", `Variants of ${job.flag}`);
  const row = el("div", undefined, "display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap");
  for (const s of job.shots) {
    const fig = el("figure", undefined, "margin:0;background:#111;padding:8px;border-radius:6px;max-width:45%");
    const cap = el("figcaption", `${job.flag} = ${s.variant}`, "margin-bottom:4px;font-weight:bold");
    fig.append(cap);
    if (s.png) fig.append(Object.assign(el("img", undefined, "max-width:100%;display:block"), { src: s.png, alt: `Page with ${job.flag} = ${s.variant}` }));
    else fig.append(el("div", "The browser could not capture this variant"));
    row.append(fig);
  }
  m.append(el("b", `Variants of ${job.flag}`), btn("Close", () => m.remove()), row);
  document.body.append(m);
}

/**
 * Carry on a comparison after a reload: hide the page behind a cover (the user never sees a half-switched page),
 * wait for it to settle, capture it, then force the next variant and reload; at the end restore the original override
 * and show the variants side by side. shortcut: captures the whole body scaled to 640px, so long pages come out small;
 * capture only the viewport when that matters.
 */
export async function resumeCompare(note: (t: string) => void): Promise<void> {
  const job = load();
  if (!job) return;
  if (job.done) {
    save(null);
    showModal(job);
    return;
  }
  const cover = fixed("background:#111;color:#eee;display:flex;align-items:center;justify-content:center");
  cover.textContent = `Comparing ${job.flag}: variant ${job.index + 1} of ${job.variants.length}...`;
  document.body.append(cover);
  if (document.readyState !== "complete") await new Promise((ok) => addEventListener("load", ok, { once: true }));
  await new Promise((ok) => setTimeout(ok, SETTLE_MS));
  cover.style.display = "none";
  const shot = captureElement(document.body); // the page is cloned synchronously, before the cover returns
  cover.style.display = "flex";
  const png = await shot;
  const next = advance(job, png ? await toDataUrl(png) : null);
  setFlagOverride(job.flag, next.override);
  if (!save(next.job)) {
    setFlagOverride(job.flag, job.original);
    save(null);
    cover.remove();
    return note("Not enough browser storage for the variant screenshots; the comparison stopped");
  }
  location.reload();
}
