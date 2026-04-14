import { defineConfig } from "vite";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    // MuPDF's WASM needs to stay excluded from pre-bundling
    exclude: ["mupdf"],
  },
  worker: {
    format: "es",
  },
  build: {
    target: "esnext",
  },
  server: {
    // Required for SharedArrayBuffer/WASM security
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
