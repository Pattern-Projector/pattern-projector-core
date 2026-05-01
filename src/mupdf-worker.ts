/// <reference lib="webworker" />

import {
  getLayers,
  renderWithLayers,
  stitchSVGs,
  getPageNumbers,
} from "@/lib/pdf-logic";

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
/** Extracts unique line and text styles using a more efficient single-pass attribute extractor.
 * Returns style groups with their variant selectors as a Set.
 */
function extractElementStyles(svg: string): any[] {
  const styleGroups = new Map<string, any>();
  const elementRegex = /<(path|text)\s+([^>]*?)>/g;
  let match;

  while ((match = elementRegex.exec(svg)) !== null) {
    const [, type, attrs] = match;

    if (type === "path") {
      const stroke = attrs.match(/stroke="([^"]+)"/)?.[1];
      if (!stroke || stroke === "none") continue;

      const width = attrs.match(/stroke-width="([^"]+)"/)?.[1] || "1";
      const dash = attrs.match(/stroke-dasharray="([^"]+)"/)?.[1] || "none";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      const strokeOpacity = attrs.match(/stroke-opacity="([^"]+)"/)?.[1] || "1";

      const roundedWidth = Math.round(parseFloat(width) * 100) / 100;
      const key = `path|${stroke}|${roundedWidth}|${dash}|${opacity}|${strokeOpacity}`;

      if (!styleGroups.has(key)) {
        styleGroups.set(key, {
          id: key,
          type: "path",
          stroke,
          width: width,
          dash,
          opacity,
          strokeOpacity,
          visible: true,
          variants: new Set<string>(),
        });
      }

      // Store exact raw selector for precise CSS targeting
      let selector = `path[stroke="${stroke}"][stroke-width="${width}"]`;
      selector +=
        dash === "none"
          ? ":not([stroke-dasharray])"
          : `[stroke-dasharray="${dash}"]`;
      if (opacity !== "1") selector += `[opacity="${opacity}"]`;
      if (strokeOpacity !== "1")
        selector += `[stroke-opacity="${strokeOpacity}"]`;
      styleGroups.get(key).variants.add(selector);
    } else if (type === "text") {
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      const fontFamily =
        attrs.match(/font-family="([^"]+)"/)?.[1] || "sans-serif";
      const rawSize = attrs.match(/font-size="([^"]+)"/)?.[1] || "12";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      const fontSize = Math.round(parseFloat(rawSize) * 10) / 10;
      const cleanFont = fontFamily.includes("+")
        ? fontFamily.split("+")[1]
        : fontFamily;

      // Include default fill to prevent collision
      const key = `text|${fill || "currentColor"}|${cleanFont}|${fontSize}|${opacity}`;

      if (!styleGroups.has(key)) {
        styleGroups.set(key, {
          id: key,
          type: "text",
          fill: fill || "currentColor",
          fontFamily: cleanFont,
          fontSize,
          opacity,
          visible: true,
          variants: new Set<string>(),
        });
      }

      // Build exact CSS selector for this specific text variant
      let selector = "text";
      selector += fill ? `[fill="${fill}"]` : ":not([fill])"; // Match explicit fill or absence
      selector += `[font-family="${fontFamily}"][font-size="${rawSize}"]`;
      if (opacity !== "1") selector += `[opacity="${opacity}"]`; // Only add if not default
      styleGroups.get(key).variants.add(selector);
    }
  }
  return Array.from(styleGroups.values()).map((group) => ({
    ...group,
    variants: Array.from(group.variants),
  }));
}

/** Filters SVG content by hiding specific line styles via CSS */
function filterSvgByStyles(svg: string, disabledStyleIds: string[]): string {
  const validIds = disabledStyleIds.filter((id) => id.includes(":::"));
  if (!validIds.length) return svg;

  let css = "";
  validIds.forEach((id) => {
    const selectorData = id.substring(id.indexOf(":::") + 3);
    selectorData.split(";").forEach((selector) => {
      css += `${selector} { display: none !important; }\n`;
    });
  });
  return svg.replace(/<svg([^>]*)>/, `<svg$1><style>${css}</style>`);
}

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

const ctx: Worker = self as any;

self.onmessage = async (event) => {
  const mupdf = await import("mupdf");
  const { type, pdfBuffer, mimeType: providedMimeType } = event.data;
  const mimeType =
    normalizeFormat(providedMimeType) || getMuPDFFormat(pdfBuffer);
  console.log(`[Worker] Received task: ${type}`);

  try {
    switch (type) {
      case "GET_THUMBNAIL": {
        const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
        try {
          const page = doc.loadPage(0);
          try {
            const bounds = page.getBounds();
            const pageWidth = bounds[2] - bounds[0];
            const pageHeight = bounds[3] - bounds[1];
            const buf = new mupdf.Buffer();
            try {
              const writer = new mupdf.DocumentWriter(buf, "svg", "");
              try {
                const device = writer.beginPage([0, 0, pageWidth, pageHeight]);
                try {
                  page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
                } finally {
                  writer.endPage();
                  if (device) (device as any).destroy();
                }
                writer.close();
              } finally {
                (writer as any).destroy();
              }
              const svg = buf.asString();
              ctx.postMessage({ type: "THUMBNAIL", svg });
            } finally {
              buf.destroy();
            }
          } finally {
            page.destroy();
          }
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_LAYERS": {
        console.log("[Worker] Processing GET_LAYERS");
        const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
        try {
          const layers = getLayers(doc);
          const pageCount = doc.countPages();
          ctx.postMessage({ type: "LAYERS", layers, pageCount });
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_DIMENSIONS": {
        console.log("[Worker] Processing GET_DIMENSIONS");
        const { pageIndex } = event.data;
        const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
        try {
          const page = doc.loadPage(pageIndex);
          try {
            const b = page.getBounds();
            ctx.postMessage({
              type: "DIMENSIONS",
              width: Math.abs(b[2] - b[0]),
              height: Math.abs(b[3] - b[1]),
            });
          } finally {
            page.destroy();
          }
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_STYLES":
        {
          console.log("[Worker] Processing GET_STYLES");
          const { pageIndices } = event.data;
          const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
          try {
            const allExtractedStyles: any[] = [];
            for (const idx of pageIndices) {
              if (idx === -1) continue;
              const page = doc.loadPage(idx);
              try {
                const bounds = page.getBounds();
                const w = Math.abs(bounds[2] - bounds[0]);
                const h = Math.abs(bounds[3] - bounds[1]);
                const buf = new mupdf.Buffer();
                let writer: any; // Declare writer here so it's accessible in finally
                try {
                  writer = new mupdf.DocumentWriter(buf, "svg", "text=text");
                  try {
                    const device = writer.beginPage([0, 0, w, h]);
                    try {
                      page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
                    } finally {
                      writer.endPage();
                      if (device) (device as any).destroy();
                    }
                    writer.close();
                  } finally {
                    if (writer) (writer as any).destroy(); // Ensure writer is defined before destroying
                  }
                  allExtractedStyles.push(
                    ...extractElementStyles(buf.asString()),
                  );
                } finally {
                  buf.destroy();
                }
              } finally {
                page.destroy();
              }
            }
            ctx.postMessage({ type: "STYLES", styles: allExtractedStyles });
          } finally {
            doc.destroy();
          }
        }
        break;

      case "EXPORT":
        {
          const {
            enabledLayers,
            cols, // This is currentLineCount from UI
            marginPt,
            pageRange,
            format,
            lineDirection,
            verticalAlignment,
            stitch,
            fileName,
            disabledStyleIds,
            gridDimensions, // Pass pre-calculated dimensions if available
          } = event.data;
          const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
          try {
            const pageCount = doc.countPages();
            const pagesToRender = getPageNumbers(pageRange || "", pageCount);

            const pageWidth = gridDimensions?.width || 0;
            const pageHeight = gridDimensions?.height || 0;

            // Calculate grid dimensions based on layout direction
            const numCols =
              lineDirection === "row"
                ? Math.ceil(pagesToRender.length / cols)
                : cols;
            const numRows =
              lineDirection === "row"
                ? cols
                : Math.ceil(pagesToRender.length / cols);

            // Total canvas: pages overlap by marginPt on shared edges
            const totalWidth = numCols * pageWidth - (numCols - 1) * marginPt;
            const totalHeight = numRows * pageHeight - (numRows - 1) * marginPt;

            if (format === "pdf") {
              // Apply layer visibility before rendering
              const docAny = doc as any;
              if (typeof docAny.countLayers === "function") {
                const n = docAny.countLayers();
                for (let i = 0; i < n; i++) {
                  docAny.setLayerVisible(i, enabledLayers.includes(i));
                }
              }

              const buf = new mupdf.Buffer();
              try {
                const writer = new mupdf.DocumentWriter(buf, "pdf", "");
                try {
                  if (stitch) {
                    const device = writer.beginPage([
                      0,
                      0,
                      totalWidth,
                      totalHeight,
                    ]);
                    try {
                      for (let idx = 0; idx < pagesToRender.length; idx++) {
                        const pageIdx = pagesToRender[idx];
                        if (pageIdx === -1) continue;

                        let col, row;
                        if (lineDirection === "row") {
                          row = idx % cols;
                          col = Math.floor(idx / cols);
                        } else {
                          col = idx % cols;
                          row = Math.floor(idx / cols);
                        }

                        const xOffset = col * (pageWidth - marginPt);
                        let yOffset = row * (pageHeight - marginPt);

                        if (verticalAlignment === "bottom") {
                          yOffset =
                            (numRows - 1 - row) * (pageHeight - marginPt);
                        }

                        const docPage = mupdf.Document.openDocument(
                          pdfBuffer,
                          mimeType,
                        );
                        try {
                          const page = docPage.loadPage(pageIdx);
                          const pBounds = page.getBounds();
                          page.run(device, [
                            1,
                            0,
                            0,
                            1,
                            xOffset - pBounds[0],
                            yOffset - pBounds[1],
                          ]);
                        } finally {
                          docPage.destroy();
                        }
                      }
                    } finally {
                      writer.endPage();
                      if (device) (device as any).destroy();
                    }
                  } else {
                    // Multi-page PDF Export (Unstitched)
                    for (const pageIdx of pagesToRender) {
                      if (pageIdx === -1) continue;
                      const docPage = mupdf.Document.openDocument(
                        pdfBuffer,
                        mimeType,
                      );
                      try {
                        const page = docPage.loadPage(pageIdx);
                        const pBounds = page.getBounds();
                        const pW = Math.abs(pBounds[2] - pBounds[0]);
                        const pH = Math.abs(pBounds[3] - pBounds[1]);
                        const device = writer.beginPage([0, 0, pW, pH]);
                        try {
                          page.run(device, [
                            1,
                            0,
                            0,
                            1,
                            -pBounds[0],
                            -pBounds[1],
                          ]);
                        } finally {
                          writer.endPage();
                          if (device) (device as any).destroy();
                        }
                      } finally {
                        docPage.destroy();
                      }
                    }
                  }
                } finally {
                  // writer.close() is MANDATORY before writer.destroy() to avoid leaks
                  try {
                    writer.close();
                  } catch (e) {
                    console.error("Failed to close PDF writer:", e);
                  }
                  (writer as any).destroy();
                }

                // buf.asUint8Array() is a WASM memory view — copy it before transfer
                const outData = new Uint8Array(buf.asUint8Array());
                ctx.postMessage(
                  {
                    type: "EXPORT_RESULT",
                    data: outData,
                    format: "pdf",
                    fileName,
                  },
                  [outData.buffer],
                );
              } finally {
                buf.destroy();
              }
            } else {
              // SVG Export
              const svgs: string[] = [];
              for (const i of pagesToRender) {
                if (i === -1) {
                  svgs.push(
                    `<svg width="${pageWidth}pt" height="${pageHeight}pt" xmlns="http://www.w3.org/2000/svg"></svg>`,
                  );
                  continue;
                }
                const docPage = mupdf.Document.openDocument(
                  pdfBuffer,
                  mimeType,
                );
                try {
                  let svg = renderWithLayers(docPage, enabledLayers, i, mupdf);
                  if (disabledStyleIds?.length) {
                    svg = filterSvgByStyles(svg, disabledStyleIds);
                  }
                  svgs.push(svg);
                } finally {
                  docPage.destroy();
                }
              }

              const stitched = stitchSVGs(
                svgs,
                stitch
                  ? lineDirection === "row"
                    ? Math.ceil(pagesToRender.length / cols)
                    : cols
                  : 1,
                pageWidth,
                pageHeight,
                stitch ? marginPt : 0,
              );
              const data = new TextEncoder().encode(stitched);
              ctx.postMessage(
                { type: "EXPORT_RESULT", data, format: "svg", fileName },
                [data.buffer],
              );
            }
          } finally {
            doc.destroy();
          }
        }
        break;

      case "RENDER":
        {
          console.log("[Worker] Processing RENDER");
          const {
            enabledLayers,
            disabledStyleIds,
            cols,
            marginPt,
            renderIndividual,
            pageRange,
            gridDimensions,
          } = event.data;

          const docCount = mupdf.Document.openDocument(pdfBuffer, mimeType);
          const pageCount = docCount.countPages();
          docCount.destroy();

          const pagesToRender = getPageNumbers(pageRange || "", pageCount);

          let pageWidthPt = gridDimensions?.width || 0;
          let pageHeightPt = gridDimensions?.height || 0;

          if (pageWidthPt === 0 || pageHeightPt === 0) {
            for (const i of pagesToRender) {
              if (i === -1) continue;
              const docDim = mupdf.Document.openDocument(pdfBuffer, mimeType);
              try {
                const p = docDim.loadPage(i);
                try {
                  const b = p.getBounds();
                  pageWidthPt = Math.max(pageWidthPt, Math.abs(b[2] - b[0]));
                  pageHeightPt = Math.max(pageHeightPt, Math.abs(b[3] - b[1]));
                } finally {
                  p.destroy();
                }
              } finally {
                docDim.destroy();
              }
            }
          }
          pageWidthPt = Math.round(pageWidthPt);
          pageHeightPt = Math.round(pageHeightPt);

          const svgs: string[] = [];
          for (const i of pagesToRender) {
            if (i === -1) {
              svgs.push(
                `<svg width="${pageWidthPt}" height="${pageHeightPt}" xmlns="http://www.w3.org/2000/svg"></svg>`,
              );
              continue;
            }
            const docPage = mupdf.Document.openDocument(pdfBuffer, mimeType);
            try {
              let svg = renderWithLayers(docPage, enabledLayers, i, mupdf);
              if (disabledStyleIds?.length) {
                svg = filterSvgByStyles(svg, disabledStyleIds);
              }
              svgs.push(svg);
            } finally {
              docPage.destroy();
            }
          }
          if (renderIndividual) {
            ctx.postMessage({ type: "RESULT", svgs, renderIndividual: true });
          } else {
            const stitched = stitchSVGs(
              svgs,
              cols,
              pageWidthPt,
              pageHeightPt,
              marginPt,
            );
            ctx.postMessage({
              type: "RESULT",
              svg: stitched,
              renderIndividual: false,
            });
          }
        }
        break;
    }
    console.log(`[Worker] Task complete: ${type}`);
  } catch (err) {
    console.error(`[Worker] Error in task ${type}:`, err);
    ctx.postMessage({ type: "ERROR", message: (err as Error).message });
  }
};
