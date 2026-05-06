export interface Layer {
  id: number;
  name: string;
  visible: boolean;
}

export function getLayers(doc: any): Layer[] {
  try {
    const layerCount = doc.countLayers?.();
    if (!layerCount || layerCount <= 0) return [];
    const layers: Layer[] = [];
    for (let i = 0; i < layerCount; i++) {
      const name = doc.getLayerName?.(i) || `Layer ${i + 1}`;
      const visible = doc.isLayerVisible?.(i) ?? true;
      layers.push({ id: i, name, visible });
    }
    return layers;
  } catch (err) {
    console.error("Failed to extract layers:", err);
    return [];
  }
}

export function renderWithLayers(
  doc: any,
  enabledLayerIndices: number[] | null,
  pageIndex: number,
  mupdf: any,
): string {
  const page = doc.loadPage(pageIndex);
  try {
    const bounds = page.getBounds();
    const pageWidth = Math.max(1, bounds[2] - bounds[0]); // Ensure minimum 1pt
    const pageHeight = Math.max(1, bounds[3] - bounds[1]); // Ensure minimum 1pt

    const layerCount = doc.countLayers?.();
    if (enabledLayerIndices !== null && layerCount && layerCount > 0) {
      for (let i = 0; i < layerCount; i++) {
        doc.setLayerVisible?.(i, enabledLayerIndices.includes(i));
      }
    }

    const buf = new mupdf.Buffer();
    try {
      const writer = new mupdf.DocumentWriter(buf, "svg", "");
      try {
        const device = writer.beginPage([0, 0, pageWidth, pageHeight]);
        try {
          // Shift content by its internal offset so it renders at (0,0)
          page.run(device, [1, 0, 0, 1, -bounds[0], -bounds[1]]);
        } finally {
          try {
            writer.endPage();
            if (device) (device as any).destroy();
          } catch (e) {
            console.error("Error finalizing SVG page:", e);
          }
        }
        writer.close();
      } finally {
        (writer as any).destroy();
      }
      return buf.asString();
    } finally {
      buf.destroy();
    }
  } finally {
    page.destroy();
  }
}

export function stripSVGTags(svg: string): string {
  return svg.replace(/<\/?svg[^>]*>/g, "");
}

export function stitchSVGs(
  svgs: string[],
  cols: number,
  pageWidthPt: number,
  pageHeightPt: number,
  marginPt: number,
): string {
  const rows = Math.ceil(svgs.length / cols);
  const totalW = cols * pageWidthPt - (cols - 1) * marginPt;
  const totalH = rows * pageHeightPt - (rows - 1) * marginPt;

  const defs: string[] = [];
  const pieces: string[] = [];

  for (let i = 0; i < svgs.length; i++) {
    const svg = svgs[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const xTranslate = col * (pageWidthPt - marginPt);
    const yTranslate = row * (pageHeightPt - marginPt);
    const inner = stripSVGTags(svg);

    // Ensure unique IDs to prevent browser cache/masking issues when stitching
    const safeId = Math.random().toString(36).slice(2, 7);
    const clipId = `clip-${i}-${safeId}`;
    const maskId = `mask-${i}-${safeId}`;

    defs.push(
      `<clipPath id="${clipId}"><rect x="0" y="0" width="${pageWidthPt}" height="${pageHeightPt}"/></clipPath>`,
    );
    pieces.push(
      `<g transform="translate(${xTranslate}, ${yTranslate})"><g clip-path="url(#${clipId})">${inner}</g></g>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="${totalW}pt" height="${totalH}pt" viewBox="0 0 ${totalW} ${totalH}">
<defs>${defs.join("")}</defs>
${pieces.join("")}
  </svg>`;
}

/** Parses range strings like "1-3,0,5" into 0-based indices. -1 represents a blank page. */
export function getPageNumbers(range: string, total: number): number[] {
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
