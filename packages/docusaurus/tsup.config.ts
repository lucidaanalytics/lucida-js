import { defineConfig } from "tsup";

// The loader comes from the Lucida CDN, so only the browser SDK's types are bundled (into the .d.ts).
export default defineConfig({
  entry: { index: "src/index.ts", client: "src/client.ts" },
  format: ["esm"],
  dts: true,
  clean: true,
  target: "es2022",
  noExternal: [/^@lucida-analytics\//],
});
