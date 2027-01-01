import type { Core, NativeIdentity } from "@lucida-analytics/sdk-core";

/**
 * Webview handshake: a native shell (tauri-plugin-lucida) sets `window.__LUCIDA_NATIVE__` before the page loads and
 * again, with a `lucida:native` event, when its ids change. The page adopts them, so app and web count as one user
 * and session. Without that global nothing happens. Returns the teardown.
 */
export function followNative(core: Core, onIdentified: () => void): (() => void) | undefined {
  if (typeof window === "undefined") return undefined;
  const apply = (): void => {
    const n = (window as { __LUCIDA_NATIVE__?: Partial<NativeIdentity> }).__LUCIDA_NATIVE__;
    if (typeof n?.distinctId !== "string" || !n.distinctId) return;
    if (n.identified) onIdentified();
    core.adopt({ ...n, distinctId: n.distinctId });
  };
  apply();
  window.addEventListener("lucida:native", apply);
  return () => window.removeEventListener("lucida:native", apply);
}
