import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", preload: "src/preload.ts", renderer: "src/renderer.ts", utility: "src/utility.ts" },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  target: "es2022",
  external: ["electron", "@lucida-analytics/node", "@lucida-analytics/browser"],
});
