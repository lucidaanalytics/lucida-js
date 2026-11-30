"use client";
import type { ReactNode } from "react";
import { LucidaNextProvider, LucidaRouteViews } from "@lucida-analytics/next/client";
import { LucidaProvider } from "@lucida-analytics/react";

// Diagnostic: which component of the tree is undefined at server render.
export function Wrap({ children }: { children: ReactNode }) {
  console.log("[wrap]", typeof LucidaNextProvider, typeof LucidaRouteViews, typeof LucidaProvider);
  return (
    <LucidaNextProvider apiKey="lc_pk_ci" options={{ apiHost: "https://capture.lucidace.com" }}>
      <LucidaRouteViews />
      {children}
    </LucidaNextProvider>
  );
}
