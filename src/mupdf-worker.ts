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

self.onmessage = async (event) => {
  const mupdf = await import("mupdf");
  const { type, pdfBuffer, mimeType: providedMimeType } = event.data;
  const mimeType =
    normalizeFormat(providedMimeType) || getMuPDFFormat(pdfBuffer);

  try {
    if (type === "GET_THUMBNAIL") {
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      const page = doc.loadPage(0);
      const bounds = page.getBounds();
      const buf = new mupdf.Buffer();
      const writer = new mupdf.DocumentWriter(buf, "svg", "");
      const device = writer.beginPage(bounds);
      page.run(device, [1, 0, 0, 1, 0, 0]);
      writer.endPage();
      writer.close();
      const svg = buf.asString();
      buf.destroy();
      page.destroy();
      doc.destroy();
      self.postMessage({ type: "THUMBNAIL", svg });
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

    if (type === "RENDER") {
      const { enabledLayers, cols, marginPt, renderIndividual } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      const pageCount = doc.countPages();

      const svgs: string[] = [];
      let pageWidthPt = 612; // Default Letter width
      let pageHeightPt = 792; // Default Letter height

      for (let i = 0; i < pageCount; i++) {
        if (i === 0) {
          const page = doc.loadPage(0);
          const bounds = page.getBounds();
          pageWidthPt = bounds[2] - bounds[0];
          pageHeightPt = bounds[3] - bounds[1];
          page.destroy();
        }

        const svg = renderWithLayers(doc, enabledLayers, i, mupdf);
        svgs.push(svg);
      }

      if (renderIndividual) {
        self.postMessage({ type: "RESULT", svgs });
      } else {
        const stitched = stitchSVGs(
          svgs,
          cols,
          pageWidthPt,
          pageHeightPt,
          marginPt,
        );
        self.postMessage({ type: "RESULT", svg: stitched });
      }

      doc.destroy();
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
