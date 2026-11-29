export { createClient, LIB, LIB_VERSION } from "./client.js";
export type { CapacitorClient, CapacitorConfig } from "./client.js";
export {
  appLifecycle, capacitorBridge, fetchTransport, memoryStorage, preferencesStorage, PERSISTED_KEYS,
} from "./adapters.js";
export type { AppPluginLike, CapacitorBridgeLike, ListenerHandleLike, PreferencesLike } from "./adapters.js";
export { stripReserved } from "@lucida-analytics/sdk-core";
export type { RemoteFlagsService as FlagsService } from "@lucida-analytics/sdk-core";
