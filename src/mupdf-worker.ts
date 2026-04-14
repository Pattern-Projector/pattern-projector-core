import { getLayers, renderWithLayers, stitchSVGs } from "@/lib/pdf-logic";

self.onmessage = async (event) => {
  const mupdf = await import("mupdf");
  const { type, pdfBuffer } = event.data;

  try {
    if (type === "GET_THUMBNAIL") {
      const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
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
      const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
      const layers = getLayers(doc);
      const pageCount = doc.countPages();
      doc.destroy();
      self.postMessage({ type: "LAYERS", layers, pageCount });
      return;
    }

    if (type === "RENDER") {
      const { enabledLayers, cols, marginPt } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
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

      const stitched = stitchSVGs(
        svgs,
        cols,
        pageWidthPt,
        pageHeightPt,
        marginPt,
      );
      doc.destroy();
      self.postMessage({ type: "RESULT", svg: stitched });
      return;
    }

    // Legacy: handle simple render request (no layers)
    const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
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
