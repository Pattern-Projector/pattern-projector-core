interface Layer {
  id: number;
  name: string;
  visible: boolean;
}

function getLayers(doc: any): Layer[] {
  try {
    const layerCount = doc.countLayers?.();

    if (!layerCount || layerCount <= 0) {
      console.log("No layers found in document");
      return [];
    }

    const layers: Layer[] = [];
    const seenNames = new Set<string>();

    for (let i = 0; i < layerCount; i++) {
      const name = doc.getLayerName?.(i) || `Layer ${i + 1}`;
      const visible = doc.isLayerVisible?.(i) ?? true;

      if (!seenNames.has(name)) {
        seenNames.add(name);
        layers.push({ id: i, name, visible });
      }
    }

    console.log(`Extracted ${layers.length} unique layers.`);
    return layers;
  } catch (err) {
    console.error("Failed to extract layers:", err);
    return [];
  }
}

function renderWithLayers(
  doc: any,
  enabledLayerIndices: number[],
  pageIndex: number,
  mupdf: any,
): string {
  const page = doc.loadPage(pageIndex);
  const bounds = page.getBounds();

  // Set layer visibility before rendering
  try {
    const layerCount = doc.countLayers?.();
    if (layerCount && layerCount > 0) {
      // Get names of enabled layers
      const enabledNames = new Set<string>();
      enabledLayerIndices.forEach((idx) => {
        const name = doc.getLayerName?.(idx) || `Layer ${idx}`;
        enabledNames.add(name);
      });

      // Set visibility: enable if name matches, disable otherwise
      for (let i = 0; i < layerCount; i++) {
        const name = doc.getLayerName?.(i) || `Layer ${i}`;
        const shouldBeVisible = enabledNames.has(name);
        doc.setLayerVisible?.(i, shouldBeVisible);
      }
    }
  } catch (err) {
    console.warn("Failed to set layer visibility:", err);
  }

  const buf = new mupdf.Buffer();
  const writer = new mupdf.DocumentWriter(buf, "svg", "");
  const device = writer.beginPage(bounds);
  page.run(device, [1, 0, 0, 1, 0, 0]);
  writer.endPage();
  writer.close();

  const svg = buf.asString();
  buf.destroy();
  page.destroy();
  return svg;
}

function stripSVGTags(svg: string): string {
  return svg.replace(/<\/?svg[^>]*>/g, "");
}

function stitchSVGs(
  svgs: string[],
  cols: number,
  pageWidthPt: number,
  pageHeightPt: number,
  marginPt: number,
): string {
  const rows = Math.ceil(svgs.length / cols);

  // Cell size is the page size minus margins on all sides
  const cellW = pageWidthPt - marginPt * 2;
  const cellH = pageHeightPt - marginPt * 2;

  // Total canvas size
  const totalW = cellW * cols;
  const totalH = cellH * rows;

  const pieces = svgs.map((svg, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Position in the grid (no margin between cells)
    const x = col * cellW;
    const y = row * cellH;

    const inner = stripSVGTags(svg);

    // Create a clipped SVG for each page that shows only the trimmed content
    return `<svg x="${x}" y="${y}" width="${cellW}" height="${cellH}" 
                 viewBox="${marginPt} ${marginPt} ${cellW} ${cellH}"
                 overflow="hidden" xmlns="http://www.w3.org/2000/svg">
      ${inner}
    </svg>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" 
               width="${totalW}" height="${totalH}" 
               viewBox="0 0 ${totalW} ${totalH}">
    ${pieces.join("\n")}
  </svg>`;
}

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
