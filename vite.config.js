import { defineConfig } from "vite";
import path from "path";
import { marked } from "marked";

function markdownDocsPlugin() {
  return {
    name: "markdown-docs",
    transform(code, id) {
      if (id.endsWith(".md")) {
        const sections = code.split(/^##\s+/m).filter(Boolean);
        const parsedSections = sections.map(section => {
          const lines = section.split("\n");
          const title = lines.shift()?.trim() || "";
          const sectionId = title.toLowerCase().split(" ")[0];
          const contentMarkdown = lines.join("\n").trim();
          const html = marked.parse(contentMarkdown);
          return { title, id: sectionId, html };
        });
        return `export default ${JSON.stringify(parsedSections)};`;
      }
    }
  };
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  plugins: [markdownDocsPlugin()],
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
  preview: {
    headers: {
      // This applies to all files in preview mode.
      // It helps prevent the "stale code" issue during testing.
      "Cache-Control": "no-cache",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
