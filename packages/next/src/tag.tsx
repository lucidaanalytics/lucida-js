"use client";

import type { Client } from "@lucida-analytics/browser";
import { LucidaTag as BaseTag, type LucidaTagProps } from "@lucida-analytics/react";
import { useState } from "react";
import { useAppRouteViews } from "./route-views.js";

export interface LucidaNextTagProps extends LucidaTagProps {
  /**
   * App Router: send each `$pageview` with `$route` (`/[username]`), detected from `usePathname`/`useParams`.
   * The SDK's own pageview capture is switched off so views are not doubled; the SDK still loads lazily.
   */
  routeTemplates?: boolean;
}

function TagRouteViews({ client }: { client: Client | null }) {
  useAppRouteViews(client);
  return null;
}

/** `LucidaTag` from `@lucida-analytics/react`, plus `routeTemplates` for the Next App Router. */
export function LucidaTag({ routeTemplates, ...p }: LucidaNextTagProps) {
  const [client, setClient] = useState<Client | null>(null);
  if (!routeTemplates) return <BaseTag {...p} />;
  const options = { capturePageview: false, capturePageleave: true, ...p.options };
  const onReady = (c: Client) => {
    setClient(c);
    p.onReady?.(c);
  };
  return (
    <>
      <BaseTag {...p} options={options} onReady={onReady} />
      <TagRouteViews client={client} />
    </>
  );
}
