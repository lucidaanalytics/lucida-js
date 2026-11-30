/**
 * Allowlisted vendor loaders for site destinations (LC-INT-99). Each template id matches one in
 * crates/lc-api-misc/src/site_app_templates.rs; the account id is checked again here before a script is added,
 * and the script URL is always the vendor's own host.
 */

/** Pushes one captured event to the vendor tag. */
export type Forward = (event: string, props: Record<string, string | number | boolean>) => void;

type AnyFn = (...args: unknown[]) => void;
type Win = Window & Record<string, unknown>;

interface Vendor {
  /** The input naming the vendor account. */
  key: string;
  valid: RegExp;
  /** Adds the tag; returns the event forwarder when the vendor takes custom events. */
  load(id: string, add: (src: string) => void): Forward | undefined;
}

const win = (): Win => window as unknown as Win;

function dataLayer(): unknown[] {
  const w = win();
  w.dataLayer = (w.dataLayer as unknown[] | undefined) ?? [];
  return w.dataLayer as unknown[];
}

const gtm: Vendor = {
  key: "container_id",
  valid: /^GTM-[A-Z0-9]{4,12}$/,
  load(id, add) {
    dataLayer().push({ "gtm.start": Date.now(), event: "gtm.js" });
    add(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`);
    return (event, props) => void dataLayer().push({ ...props, event });
  },
};

const ga4: Vendor = {
  key: "measurement_id",
  valid: /^G-[A-Z0-9]{4,16}$/,
  load(id, add) {
    const w = win();
    const layer = dataLayer();
    // gtag.js reads `arguments` objects from the data layer, not arrays.
    w.gtag ??= function gtag() {
      layer.push(arguments);
    };
    const gtag = w.gtag as AnyFn;
    gtag("js", new Date());
    gtag("config", id);
    add(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
    return (event, props) => gtag("event", event, props);
  },
};

interface Fbq extends AnyFn {
  callMethod?: AnyFn;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
}

const metaPixel: Vendor = {
  key: "pixel_id",
  valid: /^\d{5,20}$/,
  load(id, add) {
    const w = win();
    if (!w.fbq) {
      const fbq: Fbq = ((...args: unknown[]): void => {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue.push(args);
      }) as Fbq;
      fbq.queue = [];
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = "2.0";
      w.fbq = fbq;
      w._fbq ??= fbq;
      add("https://connect.facebook.net/en_US/fbevents.js");
    }
    const fbq = w.fbq as AnyFn;
    fbq("init", id);
    fbq("track", "PageView");
    return (event, props) => fbq("trackCustom", event, props);
  },
};

const linkedinInsight: Vendor = {
  key: "partner_id",
  valid: /^\d{3,12}$/,
  load(id, add) {
    const w = win();
    w._linkedin_partner_id = id;
    w._linkedin_data_partner_ids = [...((w._linkedin_data_partner_ids as string[] | undefined) ?? []), id];
    if (!w.lintrk) {
      const q: unknown[] = [];
      w.lintrk = Object.assign((a: unknown, b: unknown) => void q.push([a, b]), { q });
    }
    add("https://snap.licdn.com/li.lms-analytics/insight.min.js");
    return undefined;
  },
};

const TTQ_METHODS = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];

const tiktokPixel: Vendor = {
  key: "pixel_id",
  valid: /^[A-Z0-9]{10,30}$/,
  load(id, add) {
    const w = win();
    w.TiktokAnalyticsObject = "ttq";
    const ttq = ((w.ttq as unknown[] | undefined) ?? []) as unknown[] & Record<string, unknown>;
    w.ttq = ttq;
    for (const m of TTQ_METHODS) ttq[m] ??= (...args: unknown[]) => void ttq.push([m, ...args]);
    const lib = "https://analytics.tiktok.com/i18n/pixel/events.js";
    ttq._i = { ...(ttq._i as object | undefined), [id]: Object.assign([], { _u: lib }) };
    ttq._t = { ...(ttq._t as object | undefined), [id]: Date.now() };
    ttq._o = { ...(ttq._o as object | undefined), [id]: {} };
    add(`${lib}?sdkid=${encodeURIComponent(id)}&lib=ttq`);
    (ttq.page as AnyFn)();
    return (event, props) => (ttq.track as AnyFn)(event, props);
  },
};

export const VENDORS: Record<string, Vendor> = {
  gtm,
  ga4,
  meta_pixel: metaPixel,
  linkedin_insight: linkedinInsight,
  tiktok_pixel: tiktokPixel,
};

/** The event's own primitive properties; `$`-prefixed Lucida properties are never sent to an ad vendor. */
export function vendorProps(props: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(props)) {
    if (!k.startsWith("$") && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) out[k] = v;
  }
  return out;
}
