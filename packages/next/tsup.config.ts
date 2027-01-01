import { defineConfig } from "tsup";

// `client` keeps the "use client" directive of its entry file (esbuild preserves an entry's directive). No banner: a
// banner on top of it emitted the directive twice, which Next 14's client-reference transform rejects.
// outDir lib, not dist: Next treats any module path containing `/next/dist/` as its own internals, so
// `@lucida-analytics/next/dist/client.js` came back empty at server render ("Element type is invalid").
// Neither config cleans (the package script does): they run in parallel, and one's clean deleted the other's client.d.ts.
const common = { format: ["esm" as const], dts: true, target: "es2022", outDir: "lib", noExternal: ["@lucida-analytics/sdk-core"] };
export default defineConfig([
  { ...common, entry: { index: "src/index.ts", server: "src/server.ts" } },
  { ...common, entry: { client: "src/client.tsx" } },
]);
