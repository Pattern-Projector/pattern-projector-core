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

/** Extracts unique line and text styles, consolidating by rounded values but tracking raw strings for CSS targeting */
function extractElementStyles(svg: string): any[] {
  const styleGroups = new Map<string, any>();

  const getAttr = (tag: string, attr: string) => {
    const match = tag.match(new RegExp(`${attr}="([^"]+)"`));
    return match ? match[1] : null;
  };

  // Lines
  const pathRegex = /<path[^>]+>/g;
  let match;
  while ((match = pathRegex.exec(svg)) !== null) {
    const tag = match[0];
    const stroke = getAttr(tag, "stroke");
    const width = getAttr(tag, "stroke-width") || "1";
    const dash = getAttr(tag, "stroke-dasharray") || "none";

    if (!stroke || stroke === "none") continue;

    const roundedWidth = Math.round(parseFloat(width) * 100) / 100;
    const key = `path|${stroke}|${roundedWidth}|${dash}`;

    if (!styleGroups.has(key)) {
      styleGroups.set(key, {
        type: "path",
        stroke,
        width: roundedWidth,
        dash: dash,
        visible: true,
        variants: new Set(),
      });
    }

    // Build exact CSS selector for this variant
    let selector = `path[stroke="${stroke}"][stroke-width="${width}"]`;
    selector +=
      dash === "none"
        ? ":not([stroke-dasharray])"
        : `[stroke-dasharray="${dash}"]`;
    styleGroups.get(key).variants.add(selector);
  }

  // Text
  const textRegex = /<text[^>]+>/g;
  while ((match = textRegex.exec(svg)) !== null) {
    const tag = match[0];
    const fill = getAttr(tag, "fill");
    const fontFamily = getAttr(tag, "font-family") || "sans-serif";
    const rawSize = getAttr(tag, "font-size") || "1";
    const fontSize = Math.round(parseFloat(rawSize) * 10) / 10;

    // Clean up PDF font names (e.g. "ABCDEF+Inter-Bold" -> "Inter-Bold")
    const cleanFont = fontFamily.includes("+")
      ? fontFamily.split("+")[1]
      : fontFamily;

    const key = `text|${fill || "default"}|${cleanFont}|${fontSize}`;
    if (!styleGroups.has(key)) {
      styleGroups.set(key, {
        type: "text",
        fill: fill || "currentColor",
        fontFamily: cleanFont,
        fontSize,
        visible: true,
        variants: new Set(),
      });
    }

    // Build exact CSS selector using only attributes present in the tag
    let selector = "text";
    if (fill) selector += `[fill="${fill}"]`;
    else selector += ":not([fill])";
    selector += `[font-family="${fontFamily}"]`;
    selector += `[font-size="${rawSize}"]`;

    styleGroups.get(key).variants.add(selector);
  }

  return Array.from(styleGroups.values()).map((s) => ({
    ...s,
    id:
      (s.type === "path"
        ? `${s.type}|${s.stroke}|${s.width}|${s.dash}`
        : `${s.type}|${s.fill}|${s.fontFamily}|${s.fontSize}`) +
      `:::${Array.from(s.variants).join(";")}`,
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

        // Scan the pages specified in the range (up to 10) to capture relevant styles
        let lineStyles: any[] = [];
        const scanIndices = getPageNumbers(pageRange || "1-", pageCount).slice(
          0,
          10,
        );

        for (const i of scanIndices) {
          if (i === -1) continue;
          const page = doc.loadPage(i);
          try {
            const bounds = page.getBounds();
            const pageWidth = Math.abs(bounds[2] - bounds[0]);
            const pageHeight = Math.abs(bounds[3] - bounds[1]);
            const buf = new mupdf.Buffer();
            try {
              const writer = new mupdf.DocumentWriter(buf, "svg", "text=text");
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
              const pageStyles = extractElementStyles(buf.asString());
              lineStyles.push(...pageStyles);
            } finally {
              buf.destroy();
            }
          } finally {
            page.destroy();
          }
        }

        // Deduplicate styles collected across multiple pages
        const consolidatedStyles = new Map<string, any>();
        lineStyles.forEach((s) => {
          // The metadata key is before the ::: delimiter
          const key = s.id.split(":::")[0];
          if (!consolidatedStyles.has(key)) {
            consolidatedStyles.set(key, {
              ...s,
              variants: new Set(s.id.split(":::")[1].split(";")),
            });
          } else {
            const existing = consolidatedStyles.get(key);
            s.id
              .split(":::")[1]
              .split(";")
              .forEach((v: string) => existing.variants.add(v));
          }
        });

        lineStyles = Array.from(consolidatedStyles.values()).map((s) => ({
          ...s,
          id: `${s.id.split(":::")[0]}:::${Array.from(s.variants).join(";")}`,
        }));

        ctx.postMessage({ type: "LAYERS", layers, pageCount, lineStyles });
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
        disabledStyleIds,
      } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const pageCount = doc.countPages();
        const pagesToRender = getPageNumbers(pageRange || "", pageCount);

        // Determine the grid dimensions by finding the largest width and height across all selected pages
        let maxWidth = 0;
        let maxHeight = 0;

        for (const idx of pagesToRender) {
          if (idx === -1) continue;
          const p = doc.loadPage(idx);
          try {
            const b = p.getBounds();
            maxWidth = Math.max(maxWidth, Math.abs(b[2] - b[0]));
            maxHeight = Math.max(maxHeight, Math.abs(b[3] - b[1]));
          } finally {
            p.destroy();
          }
        }

        const pageWidth = Math.round(maxWidth);
        const pageHeight = Math.round(maxHeight);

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
            if (disabledStyleIds?.length) {
              svg = filterSvgByStyles(svg, disabledStyleIds);
            }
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
        disabledStyleIds,
        cols,
        marginPt,
        renderIndividual,
        pageRange,
      } = event.data;
      const doc = mupdf.Document.openDocument(pdfBuffer, mimeType);
      try {
        const pageCount = doc.countPages();
        const pagesToRender = getPageNumbers(pageRange || "", pageCount);

        // Find the largest page dimensions in the range to set as the grid standard
        let maxWidth = 0;
        let maxHeight = 0;

        for (const idx of pagesToRender) {
          if (idx === -1) continue;
          const p = doc.loadPage(idx);
          try {
            const b = p.getBounds();
            maxWidth = Math.max(maxWidth, Math.abs(b[2] - b[0]));
            maxHeight = Math.max(maxHeight, Math.abs(b[3] - b[1]));
          } finally {
            p.destroy();
          }
        }

        const pageWidthPt = Math.round(maxWidth);
        const pageHeightPt = Math.round(maxHeight);

        const svgs: string[] = [];
        for (const i of pagesToRender) {
          if (i === -1) {
            svgs.push(
              `<svg width="${pageWidthPt}" height="${pageHeightPt}" xmlns="http://www.w3.org/2000/svg"></svg>`,
            );
            continue;
          }
          let svg = renderWithLayers(doc, enabledLayers, i, mupdf);
          if (disabledStyleIds?.length) {
            svg = filterSvgByStyles(svg, disabledStyleIds);
          }
          svgs.push(svg);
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
