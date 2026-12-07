import { uuidv7 } from "@lucida-analytics/sdk-core";
import type { Host } from "./types.js";

/**
 * One anonymous diagnostic event straight to /v1/batch, past the consent gate: no distinct id, no session, no URL,
 * no storage. `$process_person_profile: false` makes the gateway give it its own throwaway id. Used only for
 * setup alarms (consent mismatch, config timeout), never for visitor behaviour.
 */
export function sendAnonymous(host: Pick<Host, "apiKey" | "fetch" | "config">, event: string, props: Record<string, unknown>, lib: { name: string; version: string }): void {
  const ev = {
    uuid: uuidv7(Date.now()),
    event,
    timestamp: new Date().toISOString(),
    properties: { ...props, $process_person_profile: false, $lib: lib.name, $lib_version: lib.version },
  };
  const body = JSON.stringify({ api_key: host.apiKey, batch: [ev], sent_at: new Date().toISOString() });
  void host.fetch(`${host.config.apiHost}/v1/batch`, { method: "POST", body, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(() => {});
}
