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
  const extractStartTime = performance.now();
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
  const consolidated = Array.from(styleGroups.values()).map((group) => {
    // Ensure variants are an array for transfer
    return {
      ...group,
      variants: Array.from(group.variants),
    };
  });
  console.log(
    `[Worker:extractElementStyles] Processed SVG (${(svg.length / 1024).toFixed(1)}KB) in ${(performance.now() - extractStartTime).toFixed(2)}ms`,
  );
  return consolidated;
}

/** Injects data-style-group-id attributes into SVG elements for interactive highlighting. */
function injectStyleIds(svg: string): string {
  return svg.replace(/<(path|text)\s+([^>]*?)>/g, (match, type, attrs) => {
    let key = "";
    if (type === "path") {
      const stroke = attrs.match(/stroke="([^"]+)"/)?.[1];
      if (!stroke || stroke === "none") return match;
      const width = attrs.match(/stroke-width="([^"]+)"/)?.[1] || "1";
      const dash = attrs.match(/stroke-dasharray="([^"]+)"/)?.[1] || "none";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      const strokeOpacity = attrs.match(/stroke-opacity="([^"]+)"/)?.[1] || "1";
      const roundedWidth = Math.round(parseFloat(width) * 100) / 100;
      key = `path|${stroke}|${roundedWidth}|${dash}|${opacity}|${strokeOpacity}`;
    } else if (type === "text") {
      const fill = attrs.match(/fill="([^"]+)"/)?.[1];
      const fontFamily = attrs.match(/font-family="([^"]+)"/)?.[1] || "sans-serif";
      const rawSize = attrs.match(/font-size="([^"]+)"/)?.[1] || "12";
      const opacity = attrs.match(/opacity="([^"]+)"/)?.[1] || "1";
      const fontSize = Math.round(parseFloat(rawSize) * 10) / 10;
      const cleanFont = fontFamily.includes("+") ? fontFamily.split("+")[1] : fontFamily;
      key = `text|${fill || "currentColor"}|${cleanFont}|${fontSize}|${opacity}`;
    }

    if (key && !attrs.includes("data-style-group-id=")) {
      return `<${type} data-style-group-id="${key}" ${attrs}>`;
    }
    return match;
  });
}

/** Filters SVG content by hiding specific line styles via CSS */
function filterSvgByStyles(svg: string, disabledStyleIds: string[]): string {
  const validIds = (disabledStyleIds || []).filter((id) => id.includes(":::"));
  if (!validIds.length) return svg;

  let css = "";
  if (validIds.length > 0) { // Only generate CSS if there are styles to hide
    validIds.forEach((id) => {
      const selectorData = id.substring(id.indexOf(":::") + 3);
      selectorData.split(";").forEach((selector) => {
        // Use simpler CSS more compatible with MuPDF's basic SVG parser.
        // Match background by setting stroke/fill to white as requested.
        css += `${selector} { visibility: hidden; stroke: #ffffff; fill: #ffffff; }\n`;
      });
    });
  }

  return svg.replace(/<svg([^>]*)>/, (match, attrs) => {
    // Inject style block at the beginning of the SVG content
    const styleBlock = `<style type="text/css">${css}</style>`;
    const xmlns = attrs.includes("xmlns=") ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${xmlns}${attrs}>${styleBlock}`;
  });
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
let mupdf: any = null;

self.onmessage = async (event) => {
  if (!mupdf) {
    mupdf = await import("mupdf");
  }

  const { type, pdfBuffer: buffer, mimeType: providedMimeType } = event.data;
  const srcFormat = normalizeFormat(providedMimeType) || getMuPDFFormat(buffer);
  const taskStartTime = performance.now();

  try {
    switch (type) {
      case "GET_THUMBNAIL": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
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

      case "GET_METADATA": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const pageCount = doc.countPages();
          const dimensions = { width: 0, height: 0 };

          // Scan the first 10 pages to find the maximum bounds
          // This prevents gaps when a pattern has varied page sizes (e.g., intro pages)
          if (pageCount > 0) {
            for (let i = 0; i < Math.min(pageCount, 10); i++) {
              const page = doc.loadPage(i);
              try {
                const b = page.getBounds();
                dimensions.width = Math.max(dimensions.width, Math.abs(b[2] - b[0]));
                dimensions.height = Math.max(dimensions.height, Math.abs(b[3] - b[1]));
              } finally {
                page.destroy();
              }
            }
          }
          if (dimensions.width === 0) { dimensions.width = 595; dimensions.height = 842; }

          ctx.postMessage({
            type: "METADATA",
            pageCount,
            dimensions,
          });
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_LAYERS": {
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
        try {
          const layers = getLayers(doc);
          ctx.postMessage({ type: "LAYERS", layers });
        } finally {
          doc.destroy();
        }
        break;
      }

      case "GET_DIMENSIONS": {
        const { pageIndex } = event.data;
        const doc = mupdf.Document.openDocument(buffer, srcFormat);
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
          const { pageIndices } = event.data;
          const doc = mupdf.Document.openDocument(buffer, srcFormat);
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
                let writer: any = null; // Initialize writer to null
                try {
                  writer = new mupdf.DocumentWriter(buf, "svg", "text=text");
                  const device = writer.beginPage([0, 0, w, h]);
                  try {
                    page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
                  } finally {
                    writer.endPage();
                    if (device) (device as any).destroy();
                  }
                  writer.close(); // Correctly placed within the try block that manages 'writer'
                  allExtractedStyles.push(
                    ...extractElementStyles(buf.asString()),
                  );
                } finally {
                  buf.destroy();
                }
              } catch (e) {
                console.error(`[Worker:GET_STYLES] Error processing page ${idx}:`, e);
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
            cols, // This is currentLineCount from UI
            marginPt,
            pageRange,
            format: exportFormat,
            lineDirection,
            verticalAlignment,
            stitch,
            fileName,
            disabledStyleIds,
            gridDimensions, // Pass pre-calculated dimensions if available
          } = event.data;
          const encoder = new TextEncoder();
          const enabledLayers = event.data.enabledLayers;
          const doc = mupdf.Document.openDocument(buffer, srcFormat);
          const isFilteredPdf = exportFormat === "pdf" && disabledStyleIds?.length > 0;

          try {
            const pageCount = doc.countPages();
            const pagesToRender = (getPageNumbers(pageRange || "", pageCount) || []).filter(p => p !== undefined);
            
            if (pagesToRender.length === 0) throw new Error("No pages found in specified range");

            // Fallback to first page dimensions if gridDimensions are missing
            let pageWidth = gridDimensions?.width || 0;
            let pageHeight = gridDimensions?.height || 0;
            if (pageWidth === 0 || pageHeight === 0) {
              const firstPage = doc.loadPage(pagesToRender[0] === -1 ? 0 : pagesToRender[0]);
              const b = firstPage.getBounds();
              pageWidth = Math.abs(b[2] - b[0]);
              pageHeight = Math.abs(b[3] - b[1]);
              firstPage.destroy();
            }

            console.log(`[Worker] Starting ${exportFormat} export. Canvas: ${pageWidth}x${pageHeight}, Stitch: ${stitch}`);

              const numCols = lineDirection === "row" ? Math.ceil(pagesToRender.length / cols) : cols;
              const numRows = lineDirection === "row" ? cols : Math.ceil(pagesToRender.length / cols);
              const totalWidth = numCols * pageWidth - (numCols - 1) * marginPt;
              const totalHeight = numRows * pageHeight - (numRows - 1) * marginPt;

              if (exportFormat === "pdf" && !isFilteredPdf) {
                const buf = new mupdf.Buffer();
                let writer: any;
                try {
                  console.log(`[Worker] Initializing PDF writer for stitched export...`);
                  writer = new mupdf.DocumentWriter(buf, "pdf", "");
                  if (stitch) {
                    const device = writer.beginPage([0, 0, totalWidth, totalHeight]);
                    try {
                      for (let idx = 0; idx < pagesToRender.length; idx++) {
                        const pageIdx = pagesToRender[idx];
                        if (pageIdx === -1) continue;

                        const col = lineDirection === "row" ? Math.floor(idx / numRows) : idx % numCols;
                        const row = lineDirection === "row" ? idx % numRows : Math.floor(idx / numCols);
                        const xOffset = col * (pageWidth - marginPt);
                        let yOffset = row * (pageHeight - marginPt);
                        if (verticalAlignment === "bottom") {
                          yOffset = (numRows - 1 - row) * (pageHeight - marginPt);
                        }

                        const hasDisabledStyles = disabledStyleIds && disabledStyleIds.length > 0;
                        let sourcePage: any = null;
                        let tempDoc: any = null;
                        let matrix: number[] = [1, 0, 0, 1, 0, 0];

                        if (hasDisabledStyles) {
                          try {
                            let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                            svg = filterSvgByStyles(svg, disabledStyleIds);
                            tempDoc = mupdf.Document.openDocument(encoder.encode(svg), "svg");
                            sourcePage = tempDoc.loadPage(0);
                            const b = sourcePage.getBounds();
                            // Map SVG (top-left) to PDF (bottom-left)
                            matrix = [1, 0, 0, -1, xOffset - b[0], totalHeight - yOffset + b[1]];
                          } catch (svgErr) {
                            console.warn(`[Worker] SVG round-trip failed for page ${pageIdx + 1}, falling back to original:`, svgErr);
                            sourcePage = doc.loadPage(pageIdx);
                            const b = sourcePage.getBounds();
                            const pdfY = totalHeight - yOffset - pageHeight;
                            matrix = [1, 0, 0, 1, xOffset - b[0], pdfY - b[1]];
                          }
                        } else {
                          sourcePage = doc.loadPage(pageIdx);
                          const b = sourcePage.getBounds();
                          const pdfY = totalHeight - yOffset - pageHeight;
                          matrix = [1, 0, 0, 1, xOffset - b[0], pdfY - b[1]];
                        }

                        try {
                          sourcePage.run(device, matrix);
                        } finally {
                          sourcePage.destroy();
                          if (tempDoc) tempDoc.destroy();
                        }
                      }
                    } finally {
                      writer.endPage();
                      if (device) (device as any).destroy();
                    }
                  } else {
                    // Multi-page PDF Export
                    for (const pageIdx of pagesToRender) {
                      if (pageIdx === -1) continue;
                      const hasDisabledStyles = disabledStyleIds && disabledStyleIds.length > 0;
                      let sourcePage: any;
                      let tempDoc: any;
                      let matrix: number[];
                      let pW, pH;

                      if (hasDisabledStyles) {
                        let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                        svg = filterSvgByStyles(svg, disabledStyleIds);
                        tempDoc = mupdf.Document.openDocument(encoder.encode(svg), "svg");
                        sourcePage = tempDoc.loadPage(0);
                        const b = sourcePage.getBounds();
                        pW = Math.abs(b[2] - b[0]);
                        pH = Math.abs(b[3] - b[1]);
                        matrix = [1, 0, 0, -1, -b[0], pH + b[1]];
                      } else {
                        sourcePage = doc.loadPage(pageIdx);
                        const b = sourcePage.getBounds();
                        pW = Math.abs(b[2] - b[0]);
                        pH = Math.abs(b[3] - b[1]);
                        matrix = [1, 0, 0, 1, -b[0], -b[1]];
                      }

                      const device = writer.beginPage([0, 0, pW, pH]);
                      try {
                        sourcePage.run(device, matrix);
                      } finally {
                        writer.endPage();
                        if (device) (device as any).destroy();
                        sourcePage.destroy();
                        if (tempDoc) tempDoc.destroy();
                      }
                    }
                  }
                  try {
                    writer.close();
                  } catch (closeErr) {
                    console.error("[Worker] Error finalizing PDF writer:", closeErr);
                  }
                  const outData = new Uint8Array(buf.asUint8Array());
                  ctx.postMessage(
                    {
                      type: "EXPORT_RESULT",
                      data: outData,
                      pageCount: pagesToRender.length,
                      format: "pdf",
                      fileName,
                    },
                    [outData.buffer],
                  );
                } finally {
                  if (writer) (writer as any).destroy();
                  buf.destroy();
                }
              } else {
              // SVG or Filtered PDF Export
              const svgs: string[] = [];
              for (const i of pagesToRender) {
                if (i === -1) {
                  svgs.push(
                    `<svg width="${pageWidth}pt" height="${pageHeight}pt" xmlns="http://www.w3.org/2000/svg"></svg>`,
                  );
                  continue;
                }
                const docPage = mupdf.Document.openDocument(
                  // Fresh doc for each page
                  buffer,
                  srcFormat,
                );
                try {
                  let svg = renderWithLayers(docPage, enabledLayers, i, mupdf);
                  if (disabledStyleIds?.length) {
                    svg = filterSvgByStyles(svg, disabledStyleIds);
                  }
                  svg = injectStyleIds(svg);
                  svgs.push(svg);
                } finally {
                  docPage.destroy();
                }
              }

              if (isFilteredPdf && !stitch) {
                // For multi-page filtered PDF, return individual SVGs
                ctx.postMessage({ 
                  type: "EXPORT_RESULT", 
                  svgs, 
                  format: "pdf", 
                  isSvgIntermediate: true, 
                  fileName,
                  dimensions: { width: pageWidth, height: pageHeight }
                });
                return;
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

              if (isFilteredPdf) {
                ctx.postMessage({ 
                  type: "EXPORT_RESULT", 
                  svg: stitched, 
                  format: "pdf", 
                  isSvgIntermediate: true, 
                  fileName,
                  dimensions: { width: totalWidth, height: totalHeight }
                });
              } else {
                const data = new TextEncoder().encode(stitched);
                ctx.postMessage(
                  { type: "EXPORT_RESULT", data, format: "svg", fileName },
                  [data.buffer],
                );
              }
            }
          } finally {
            doc.destroy();
          }
        }
        break;

      case "RENDER":
        {
          const {
            enabledLayers,
            disabledStyleIds,
            cols,
            marginPt,
            renderIndividual,
            pageRange,
            gridDimensions,
            pageCount: providedPageCount,
          } = event.data;

          const doc = mupdf.Document.openDocument(buffer, srcFormat);
          try {
            const pageCount = providedPageCount || doc.countPages();
            const pagesToRender = getPageNumbers(pageRange || "", pageCount);

            let pageWidthPt = gridDimensions?.width || 0;
            let pageHeightPt = gridDimensions?.height || 0;

            if (pageWidthPt === 0 || pageHeightPt === 0) {
              let calculatedWidth = 0;
              let calculatedHeight = 0;
              for (const i of pagesToRender) {
                if (i === -1) continue;
                const p = doc.loadPage(i);
                try {
                  const b = p.getBounds();
                  calculatedWidth = Math.max(calculatedWidth, Math.abs(b[2] - b[0]));
                  calculatedHeight = Math.max(calculatedHeight, Math.abs(b[3] - b[1]));
                } finally {
                  p.destroy();
                }
              }
              pageWidthPt = Math.max(1, calculatedWidth);
              pageHeightPt = Math.max(1, calculatedHeight);
            }

            const svgs: string[] = [];
            for (const i of pagesToRender) {
              if (i === -1) {
                svgs.push(
                  `<svg width="${pageWidthPt}" height="${pageHeightPt}" xmlns="http://www.w3.org/2000/svg"></svg>`,
                );
                continue;
              }

              try {
                let svg = renderWithLayers(doc, enabledLayers, i, mupdf);
                if (disabledStyleIds?.length) {
                  svg = filterSvgByStyles(svg, disabledStyleIds);
                }
                svg = injectStyleIds(svg);
                svgs.push(svg);
              } finally {
                // Reusing doc per task is safe as worker is pooled/cleared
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
          } finally {
            doc.destroy();
          }
        }
        break;
    }
    if (type !== "RENDER") {
      console.log(`[Worker] Task ${type} complete in ${(performance.now() - taskStartTime).toFixed(2)}ms`);
    }
  } catch (err) {
    console.error(`[Worker] Error in task ${type || "unknown"}:`, err);
    ctx.postMessage({ type: "ERROR", message: (err as Error).message });
  }
};
