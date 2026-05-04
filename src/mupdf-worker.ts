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
  // Ensure xmlns is present for the re-parser and inject CSS
  return svg.replace(/<svg([^>]*)>/, `<svg xmlns="http://www.w3.org/2000/svg"$1><style>${css}</style>`);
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
          let dimensions = { width: 595, height: 842 };
          if (pageCount > 0) {
            const page = doc.loadPage(0);
            try {
              const b = page.getBounds();
              dimensions = {
                width: Math.abs(b[2] - b[0]),
                height: Math.abs(b[3] - b[1]),
              };
            } finally {
              page.destroy();
            }
          }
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
          
          try {
            const pageCount = doc.countPages();
            const pagesToRender = getPageNumbers(pageRange || "", pageCount);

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

            if (exportFormat === "pdf") {
              console.log(`[Worker] Generating PDF... Canvas: ${totalWidth}x${totalHeight}`);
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

                        // PDF coordinates are bottom-left origin. 
                        // Convert top-down yOffset to bottom-up pdfY.
                        const pdfY = totalHeight - yOffset - pageHeight;
                        
                        // Reuse main doc instead of fresh openDocument for stability
                        try {
                          console.log(`[Worker] PDF Export: Processing page ${pageIdx + 1}/${pagesToRender.length} at grid [${col},${row}]`);
                          const hasDisabledStyles = disabledStyleIds && disabledStyleIds.length > 0;
                          
                          if (hasDisabledStyles) {
                            // Only use SVG round-trip if we need style filtering
                            let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                            svg = filterSvgByStyles(svg, disabledStyleIds);
                            const svgBuffer = encoder.encode(svg);
                            console.log(`[Worker] Filtered SVG size: ${svgBuffer.length} bytes`);
                            
                            const tempDoc = mupdf.Document.openDocument(svgBuffer, "svg");
                            try {
                              const tempPage = tempDoc.loadPage(0);
                              try {
                                const tBounds = tempPage.getBounds();
                                // Shift SVG content to target grid position
                                tempPage.run(device, [1, 0, 0, 1, xOffset - tBounds[0], pdfY - tBounds[1]]);
                              } finally { tempPage.destroy(); }
                            } finally { tempDoc.destroy(); }
                          } else {
                            // Direct render path for speed and quality
                            const page = doc.loadPage(pageIdx);
                            try {
                              const pBounds = page.getBounds();
                              page.run(device, [1, 0, 0, 1, xOffset - pBounds[0], pdfY - pBounds[1]]);
                            } finally { page.destroy(); }
                          }
                        } catch (pageErr) {
                          console.error(`[Worker] Error processing page ${pageIdx + 1}:`, pageErr);
                          // Continue to next page rather than crashing the whole export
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
                      try {
                        let svg = renderWithLayers(doc, enabledLayers, pageIdx, mupdf);
                        console.log(`[Worker] PDF Export: Processing individual page ${pageIdx + 1}`);
                        if (disabledStyleIds && disabledStyleIds.length > 0) {
                          svg = filterSvgByStyles(svg, disabledStyleIds);
                        }
                        const svgBuffer = encoder.encode(svg);
                        const tempDoc = mupdf.Document.openDocument(svgBuffer, "svg");
                        try {
                          const tempPage = tempDoc.loadPage(0);
                          try {
                            const tBounds = tempPage.getBounds();
                            const tW = Math.abs(tBounds[2] - tBounds[0]);
                            const tH = Math.abs(tBounds[3] - tBounds[1]);
                            
                            // Single page export: origin is just standard 0,0
                            const device = writer.beginPage([0, 0, tW, tH]);
                            try {
                              const pBounds = tempPage.getBounds();
                              tempPage.run(device, [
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
                            tempPage.destroy();
                          }
                        } finally {
                          tempDoc.destroy();
                        }
                      } catch (pageErr) {
                        console.error(`[Worker] Error processing page ${pageIdx + 1}:`, pageErr);
                      }
                    }
                  }
                } finally {
                  console.log(`[Worker] Finalizing PDF writer...`);
                  // writer.close() is MANDATORY before writer.destroy() to avoid leaks
                  try {
                    writer.close();
                  } catch (e) {
                    console.error("Failed to close PDF writer:", e);
                  }
                  if (writer) writer.destroy();
                }

                // buf.asUint8Array() is a WASM memory view — copy it before transfer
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
                  // Fresh doc for each page
                  buffer,
                  srcFormat,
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
              for (const i of pagesToRender) {
                if (i === -1) continue;
                const p = doc.loadPage(i);
                try {
                  const b = p.getBounds();
                  pageWidthPt = Math.max(pageWidthPt, Math.abs(b[2] - b[0]));
                  pageHeightPt = Math.max(pageHeightPt, Math.abs(b[3] - b[1]));
                } finally {
                  p.destroy();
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

              try {
                let svg = renderWithLayers(doc, enabledLayers, i, mupdf);
                if (disabledStyleIds?.length) {
                  svg = filterSvgByStyles(svg, disabledStyleIds);
                }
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
