/** Docusaurus client module: a `$pageview` per pathname change, only when the SDK does not track history itself. */

interface Loc {
  pathname: string;
}
type LucidaWindow = { __LUCIDA_DOCUSAURUS__?: { routePageviews?: boolean }; lucidaQueue?: unknown[][] };

export function onRouteDidUpdate({ location, previousLocation }: { location: Loc; previousLocation: Loc | null }): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as LucidaWindow;
  // The initial page is the SDK's own pageview; same-path updates are anchors or query tweaks, not new pages.
  if (!w.__LUCIDA_DOCUSAURUS__?.routePageviews || !previousLocation || previousLocation.pathname === location.pathname) return;
  (w.lucidaQueue ??= []).push(["capture", "$pageview"]);
}
