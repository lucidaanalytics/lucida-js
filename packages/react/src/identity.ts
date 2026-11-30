import type { Client } from "@lucida-analytics/browser";
import { useEffect, useRef } from "react";

/**
 * Keep the Lucida identity in step with your session: identify when `id` becomes a non-empty string different from
 * the last one, reset only on a signed-in to signed-out transition (never on a first or repeated signed-out render).
 * `props` are sent with identify; changing them alone does not re-identify.
 */
export function useIdentityTransition(client: Client | null, id?: string | null, props?: Record<string, unknown>): void {
  const prev = useRef<string | null>(null);
  // Latest props live in a ref so a props-only change does not re-run the identify effect.
  const latestProps = useRef(props);
  useEffect(() => {
    latestProps.current = props;
  }, [props]);
  useEffect(() => {
    if (!client) return;
    const next = id || null;
    if (next && next !== prev.current) client.identify(next, latestProps.current);
    else if (!next && prev.current) client.reset();
    prev.current = next;
  }, [client, id]);
}
