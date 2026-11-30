import type { ReactNode } from "react";
import { LucidaNextProvider, LucidaRouteViews } from "@lucida-analytics/next/client";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LucidaNextProvider apiKey="lc_pk_ci" options={{ apiHost: "https://capture.lucidace.com" }}>
          <LucidaRouteViews />
          {children}
        </LucidaNextProvider>
      </body>
    </html>
  );
}
