import react from "@vitejs/plugin-react";
import path from "path";
import type { ConfigEnv, UserConfig } from "vite";
import { defineConfig } from "vite";
import svgLoader from "vite-svg-loader";

import { pluginExposeRenderer } from "./vite.base.config";

// https://vitejs.dev/config
export default defineConfig((env) => {
  const forgeEnv = env as ConfigEnv<"renderer">;
  const { root, mode, forgeConfigSelf } = forgeEnv;
  const name = forgeConfigSelf.name ?? "";

  return {
    root,
    mode,
    base: "./",
    // The page has no Node runtime (nodeIntegration is off), so replace
    // process.env.NODE_ENV at build time instead of relying on a global.
    define: {
      "process.env.NODE_ENV": JSON.stringify(mode === "production" ? "production" : "development"),
    },
    build: {
      outDir: `.vite/renderer/${name}`,
    },
    plugins: [
      pluginExposeRenderer(name),
      react(),
      svgLoader({
        defaultImport: "url",
      }),
    ],
    resolve: {
      preserveSymlinks: true,
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    clearScreen: false,
  } as UserConfig;
});
