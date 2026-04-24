import { getLayers, renderWithLayers, stitchSVGs } from "@/lib/pdf-logic";

/**
 * Detects the document format from the buffer signature.
 * Returns format strings recognizable by MuPDF's openDocument.
 */
function getMuPDFFormat(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer.slice(0, 12));
  const signature = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (signature.startsWith("25504446")) return "pdf";
  if (signature.startsWith("89504e47")) return "png";
  if (signature.startsWith("ffd8ff")) return "jpeg";
  if (signature.startsWith("47494638")) return "gif";
  if (signature.startsWith("52494646") && signature.endsWith("57454250"))
    return "webp";

  const text = new TextDecoder().decode(buffer.slice(0, 1024));
  if (/<svg/i.test(text)) return "svg";

  return "pdf";
}

/** Maps standard MIME types to short format names MuPDF prefers */
function normalizeFormat(mime: string): string | undefined {
  if (!mime) return undefined;
  if (mime.includes("pdf")) return "pdf";
  if (mime.includes("svg")) return "svg";
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpeg";
  if (mime.includes("gif")) return "gif";
  if (mime.includes("webp")) return "webp";
  return mime;
}

/** Parses range strings like "1-3,0,5" into 0-based indices. -1 represents a blank page. */
function getPageNumbers(range: string, total: number): number[] {
  if (!range || range.trim() === "" || range === "1-") {
    return Array.from({ length: total }, (_, i) => i);
  }
  const result: number[] = [];
  const parts = range.split(",");
  for (const part of parts) {
    if (part.includes("-")) {
      const [startStr, endStr] = part.split("-");
      const start = parseInt(startStr) || 1;
      const end = endStr === "" ? total : parseInt(endStr) || total;
      for (let i = start; i <= end; i++) {
        if (i > 0 && i <= total) result.push(i - 1);
        else if (i === 0) result.push(-1);
      }
    } else {
      const val = parseInt(part);
      if (val === 0) result.push(-1);
      else if (val > 0 && val <= total) result.push(val - 1);
    }
  }
  return result;
}

self.onmessage = async (event) => {
  const mupdf = await import("mupdf");
  const { type, pdfBuffer, mimeType: providedMimeType, pageRange } = event.data;
  const mimeType =
    normalizeFormat(providedMimeType) || getMuPDFFormat(pdfBuffer);

  try {
    if (type === "GET_THUMBNAIL") {
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const page = doc.loadPage(0);
        try {
          const bounds = page.getBounds();
          const buf = new mupdf.Buffer();
          try {
            const writer = new mupdf.DocumentWriter(buf, "svg", "");
            try {
              const device = writer.beginPage(bounds);
              try {
                page.run(device, [1, 0, 0, 1, 0, 0]);
              } finally {
                writer.endPage();
                if (device) (device as any).destroy();
              }
              writer.close();
            } finally {
              (writer as any).destroy();
            }
            const svg = buf.asString();
            self.postMessage({ type: "THUMBNAIL", svg });
          } finally {
            buf.destroy();
          }
        } finally {
          page.destroy();
        }
      } finally {
        doc.destroy();
      }
      return;
    }

    if (type === "GET_LAYERS") {
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      const layers = getLayers(doc);
      const pageCount = doc.countPages();
      doc.destroy();
      self.postMessage({ type: "LAYERS", layers, pageCount });
      return;
    }

    if (type === "EXPORT") {
      const { enabledLayers, cols, marginPt, pageRange, format } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const pageCount = doc.countPages();
        const pagesToRender = getPageNumbers(pageRange || "", pageCount);

        // Get dimensions from the first valid page
        const firstValid = pagesToRender.find((p) => p !== -1) ?? 0;
        const dimPage = doc.loadPage(firstValid);
        let pageWidth = 0;
        let pageHeight = 0;
        try {
          const bounds = dimPage.getBounds();
          pageWidth = bounds[2] - bounds[0];
          pageHeight = bounds[3] - bounds[1];
        } finally {
          dimPage.destroy();
        }

        const rows = Math.ceil(pagesToRender.length / cols);
        const totalWidth = cols * (pageWidth - marginPt) + marginPt;
        const totalHeight = rows * (pageHeight - marginPt) + marginPt;

        // Focus on SVG Export for simplification as requested
        const svgs: string[] = [];
        for (const i of pagesToRender) {
          if (i === -1) {
            svgs.push(
              `<svg width="${pageWidth}" height="${pageHeight}"></svg>`,
            );
            continue;
          }
          svgs.push(renderWithLayers(doc, enabledLayers, i, mupdf));
        }

        const stitched = stitchSVGs(
          svgs,
          cols,
          pageWidth,
          pageHeight,
          marginPt,
        );
        const data = new TextEncoder().encode(stitched);

        self.postMessage({ type: "EXPORT_RESULT", data, format: "svg" }, [
          data.buffer,
        ]);
      } finally {
        doc.destroy();
      }
      return;
    }

    if (type === "RENDER") {
      const { enabledLayers, cols, marginPt, renderIndividual, pageRange } =
        event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const pageCount = doc.countPages();

        const svgs: string[] = [];
        let pageWidthPt = 0;
        let pageHeightPt = 0;
        const pagesToRender = getPageNumbers(pageRange || "", pageCount);

        // Get dimensions from the first valid page
        const firstValid = pagesToRender.find((p) => p !== -1) ?? 0;
        const dimPage = doc.loadPage(firstValid);
        try {
          const bounds = dimPage.getBounds();
          pageWidthPt = bounds[2] - bounds[0];
          pageHeightPt = bounds[3] - bounds[1];
        } finally {
          dimPage.destroy();
        }

        for (const i of pagesToRender) {
          if (i === -1) {
            svgs.push(
              `<svg width="${pageWidthPt}" height="${pageHeightPt}" xmlns="http://www.w3.org/2000/svg"></svg>`,
            );
            continue;
          }

          const svg = renderWithLayers(doc, enabledLayers, i, mupdf);
          svgs.push(svg);
        }

        if (renderIndividual) {
          self.postMessage({ type: "RESULT", svgs, renderIndividual: true });
        } else {
          const stitched = stitchSVGs(
            svgs,
            cols,
            pageWidthPt,
            pageHeightPt,
            marginPt,
          );
          self.postMessage({
            type: "RESULT",
            svg: stitched,
            renderIndividual: false,
          });
        }
      } finally {
        doc.destroy();
      }
      return;
    }

    // Legacy: handle simple render request (no layers)
    const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
    const pageCount = doc.countPages();
    const svgs: string[] = [];

    for (let i = 0; i < pageCount; i++) {
      const svg = renderWithLayers(doc, [], i, mupdf);
      svgs.push(svg);
    }

    doc.destroy();
    self.postMessage({ type: "RESULT", svgs });
  } catch (err) {
    self.postMessage({ type: "ERROR", message: (err as Error).message });
  }
};
