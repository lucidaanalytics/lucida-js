// Nitro server plugin registered by the module (`nitro.plugins`). `#imports` is Nitro's virtual module; the plain
// function default export is what `defineNitroPlugin` returns, so no nitropack import is needed.
import { useRuntimeConfig } from "#imports";
import { setupLucidaNitro } from "./server.js";
import type { LucidaServerConfig, NitroAppLike } from "./server.js";

export default function lucidaNitroPlugin(nitroApp: NitroAppLike): void {
  const rc = useRuntimeConfig() as { lucida?: LucidaServerConfig; public?: { lucida?: { apiKey?: string } } };
  setupLucidaNitro(nitroApp, rc.lucida ?? {}, rc.public?.lucida?.apiKey);
}
