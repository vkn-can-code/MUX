import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "src/shared/**/*.ts",
        "src/main/utils/**/*.ts",
        "src/main/electron-user-agent.ts",
        "src/main/ipc/stream-provider/stream-providers/allanime/allanime-gql.ts",
        "src/renderer/helpers/i18n/*.ts",
        "src/renderer/lib/utils.ts",
        "src/renderer/lib/for-each-with-concurrency.ts",
        "src/renderer/lib/player-preferences.ts",
      ],
      exclude: ["**/*.d.ts", "**/*-types.ts", "src/shared/types/**"],
    },
  },
});
