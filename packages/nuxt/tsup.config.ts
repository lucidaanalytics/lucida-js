import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "runtime/plugin": "src/runtime/plugin.ts",
    "runtime/nitro-plugin": "src/runtime/nitro-plugin.ts",
    "runtime/server": "src/runtime/server.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  target: "es2022",
  external: ["vue", "#imports", "@lucida-analytics/browser", "@lucida-analytics/vue", "@lucida-analytics/node"],
});
