/** Largest `application/ld+json` block (raw text, UTF-16 length) that is recorded. */
export const MAX_JSON_LD = 32 * 1024;

/** FNV-1a 32-bit: a cheap content key for dedupe, not a security hash. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * Structured-data capture (opt-in `replay.captureJsonLd`): `scan()` reads every
 * `script[type="application/ld+json"]` on the page and emits each new parseable block once per
 * session and page as a `$json_ld` custom event `{url, data}`. Blocks over [`MAX_JSON_LD`], inside
 * a masked/blocked selector, or on a page whose text is masked are skipped.
 */
export function jsonLdCapture(opts: {
  emit: (payload: { url: string; data: unknown }) => void;
  sessionId: () => string;
  url: () => string;
  /** The page's text is masked (mask-all-text): nothing is recorded. */
  textMasked: () => boolean;
  /** Mask/block selectors joined with `,` ("" = none). */
  skipSelector: () => string;
}) {
  const seen = new Set<string>();
  return {
    scan(): void {
      if (opts.textMasked()) return;
      const url = opts.url();
      const skip = opts.skipSelector();
      for (const el of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
        const raw = el.textContent ?? "";
        if (!raw.trim() || raw.length > MAX_JSON_LD) continue;
        try {
          if (skip && el.closest(skip)) continue;
        } catch {
          continue; // an invalid selector must fail closed
        }
        const key = `${opts.sessionId()}|${url.split(/[?#]/)[0]}|${fnv(raw)}`;
        if (seen.has(key)) continue;
        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch {
          continue;
        }
        seen.add(key);
        opts.emit({ url, data });
      }
    },
  };
}
