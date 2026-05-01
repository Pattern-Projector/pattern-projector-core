/// <reference lib="webworker" />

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

const ctx: Worker = self as any;

self.onmessage = async (event) => {
  const mupdf = await import("mupdf");
  const { type, pdfBuffer, mimeType: providedMimeType } = event.data;
  const mimeType =
    normalizeFormat(providedMimeType) || getMuPDFFormat(pdfBuffer);

  try {
    if (type === "GET_THUMBNAIL") {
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
      return;
    }

    if (type === "GET_LAYERS") {
      const { pageRange } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const layers = getLayers(doc);
        const pageCount = doc.countPages();

        // 1. Scan ALL pages for dimensions (Fast)
        const allIndices = getPageNumbers(pageRange || "1-", pageCount);
        let maxWidth = 0;
        let maxHeight = 0;

        for (let idx = 0; idx < allIndices.length; idx++) {
          const i = allIndices[idx];
          if (i === -1) continue;
          const page = doc.loadPage(i);
          try {
            const bounds = page.getBounds();
            const w = Math.abs(bounds[2] - bounds[0]);
            const h = Math.abs(bounds[3] - bounds[1]);
            maxWidth = Math.max(maxWidth, w);
            maxHeight = Math.max(maxHeight, h);
          } finally {
            page.destroy();
          }
        }

        ctx.postMessage({
          type: "LAYERS",
          layers,
          pageCount,
          lineStyles: [],
          dimensions: {
            width: Math.round(maxWidth),
            height: Math.round(maxHeight),
          },
        });
      } finally {
        doc.destroy();
      }
      return;
    }

    if (type === "EXPORT") {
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
                      yOffset = (numRows - 1 - row) * (pageHeight - marginPt);
                    }

                    const page = doc.loadPage(pageIdx);
                    try {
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
                      page.destroy();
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
                  const page = doc.loadPage(pageIdx);
                  try {
                    const pBounds = page.getBounds();
                    const pW = Math.abs(pBounds[2] - pBounds[0]);
                    const pH = Math.abs(pBounds[3] - pBounds[1]);
                    const device = writer.beginPage([0, 0, pW, pH]);
                    try {
                      page.run(device, [1, 0, 0, 1, -pBounds[0], -pBounds[1]]);
                    } finally {
                      writer.endPage();
                      if (device) (device as any).destroy();
                    }
                  } finally {
                    page.destroy();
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
              { type: "EXPORT_RESULT", data: outData, format: "pdf", fileName },
              [outData.buffer],
            );
          } finally {
            buf.destroy();
          }
        } else {
          // SVG export — renderWithLayers handles layer visibility internally
          const svgs: string[] = [];
          for (const i of pagesToRender) {
            if (i === -1) {
              svgs.push(
                `<svg width="${pageWidth}pt" height="${pageHeight}pt" xmlns="http://www.w3.org/2000/svg"></svg>`,
              );
              continue;
            }
            let svg = renderWithLayers(doc, enabledLayers, i, mupdf);
            svgs.push(svg);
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
      return;
    }

    if (type === "RENDER") {
      const {
        enabledLayers,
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
        const docDim = mupdf.Document.openDocument(pdfBuffer, mimeType);
        try {
          for (const i of pagesToRender) {
            if (i === -1) continue;
            const p = docDim.loadPage(i);
            try {
              const b = p.getBounds();
              pageWidthPt = Math.max(pageWidthPt, Math.abs(b[2] - b[0]));
              pageHeightPt = Math.max(pageHeightPt, Math.abs(b[3] - b[1]));
            } finally {
              p.destroy();
            }
          }
        } finally {
          docDim.destroy();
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
          svgs.push(renderWithLayers(docPage, enabledLayers, i, mupdf));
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
      return;
    }

    // Legacy: simple render with no layer control
    const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
    try {
      const pageCount = doc.countPages();
      const svgs: string[] = [];
      for (let i = 0; i < pageCount; i++) {
        svgs.push(renderWithLayers(doc, [], i, mupdf));
      }
      ctx.postMessage({ type: "RESULT", svgs });
    } finally {
      doc.destroy();
    }
  } catch (err) {
    ctx.postMessage({ type: "ERROR", message: (err as Error).message });
  }
};
