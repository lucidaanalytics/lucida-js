import { defineConfig } from "tsup";

// `client` keeps the "use client" directive of its entry file (esbuild preserves an entry's directive). No banner: a
// banner on top of it emitted the directive twice, which Next 14's client-reference transform rejects.
const common = { format: ["esm" as const], dts: true, target: "es2022", noExternal: ["@lucida-analytics/sdk-core"] };
export default defineConfig([
  { ...common, entry: { index: "src/index.ts", server: "src/server.ts" }, clean: true },
  { ...common, entry: { client: "src/client.tsx" } },
]);
