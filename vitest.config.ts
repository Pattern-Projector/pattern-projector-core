import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // 'jsdom' mimics a browser environment so you can test DOM elements
      environment: "jsdom",
      globals: true,
      setupFiles: ["./tests/setup.ts"],
      exclude: ["**/node_modules/**", "**/dist/**", "**/*.spec.ts"],
    },
  }),
);
