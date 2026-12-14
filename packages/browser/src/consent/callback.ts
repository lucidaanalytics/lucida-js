import type { Module } from "../types.js";
import { applyConsent } from "./record.js";

/** Categories a consent tool decided; omitted categories keep their current value. */
export type ConsentUpdate = { analytics?: boolean; replay?: boolean; marketing?: boolean };

/**
 * Follow any consent tool: `subscribe` receives `apply` and calls it with each decision (now, if the
 * visitor already chose, and on every change). Return an unsubscribe function if the tool has one.
 *
 *   callbackConsent((apply) => myCmp.onChange((c) => apply({ analytics: c.stats, replay: c.stats })))
 */
export function callbackConsent(subscribe: (apply: (u: ConsentUpdate) => void) => (() => void) | void): Module {
  return (host) => {
    let live = true;
    let off: (() => void) | void;
    try {
      off = subscribe((u) => {
        if (live && u && typeof u === "object") applyConsent(host, u, "callback", { onlyIfChanged: true, cookie: true });
      });
    } catch (e) {
      console.warn("[lucida] callbackConsent: subscribe threw", e);
    }
    return () => {
      live = false;
      if (typeof off === "function") off();
    };
  };
}
