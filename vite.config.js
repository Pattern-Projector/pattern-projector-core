import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  // Ensure Vite treats the project root as the base
  root: "./",
  optimizeDeps: {
    exclude: ["mupdf"],
  },
  worker: {
    format: "es",
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  build: {
    rollupOptions: {
      input: {
        prep: resolve(__dirname, "apps/prep/index.html"),
        trace: resolve(__dirname, "apps/trace/index.html"),
        project: resolve(__dirname, "apps/project/index.html"),
      },
    },
  },
});
