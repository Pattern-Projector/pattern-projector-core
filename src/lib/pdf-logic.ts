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
      // Always add, using index as ID. prep.ts will filter/deduplicate if needed.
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
  enabledLayerIndices: number[],
  pageIndex: number,
  mupdf: any,
): string {
  const page = doc.loadPage(pageIndex);
  try {
    const bounds = page.getBounds();
    const layerCount = doc.countLayers?.();
    if (layerCount && layerCount > 0) {
      for (let i = 0; i < layerCount; i++) {
        doc.setLayerVisible?.(i, enabledLayerIndices.includes(i));
      }
    }

    const buf = new mupdf.Buffer();
    try {
      const writer = new mupdf.DocumentWriter(buf, "svg", "");
      try {
        const device = writer.beginPage(bounds);
        try {
          page.run(device, [1, 0, 0, 1, 0, 0]);
        } finally {
          writer.endPage();
          // endPage MUST finish before close or destroy
        }
        writer.close();
        if (device) (device as any).destroy();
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
  // Pattern Projector logic: marginPt is the overlap "bleed" between pages.
  // Total dimensions for the stitched SVG, accounting for this overlap.
  const totalW = cols * pageWidthPt - (cols - 1) * marginPt;
  const totalH = rows * pageHeightPt - (rows - 1) * marginPt;

  const defs: string[] = [];
  const pieces: string[] = [];

  for (let i = 0; i < svgs.length; i++) {
    // Use a standard for loop
    const svg = svgs[i]; // Get SVG string for the current page
    const col = i % cols;
    const row = Math.floor(i / cols);

    // Calculate translation for each page's content
    const xTranslate = col * (pageWidthPt - marginPt);
    const yTranslate = row * (pageHeightPt - marginPt);
    const inner = stripSVGTags(svg);

    // Define a clipPath for each page to prevent content bleeding into adjacent cells.
    // The rect is relative to the <g> element's coordinate system (0,0).
    const clipId = `clip-${i}`;
    defs.push(
      `<clipPath id="${clipId}"><rect x="0" y="0" width="${pageWidthPt}" height="${pageHeightPt}"/></clipPath>`,
    );

    // Wrap in a translation group, then a clipping group to ensure isolation
    pieces.push(
      `<g transform="translate(${xTranslate}, ${yTranslate})"><g clip-path="url(#${clipId})">${inner}</g></g>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="${totalW}pt" height="${totalH}pt" viewBox="0 0 ${totalW} ${totalH}">
<defs>${defs.join("")}</defs>
${pieces.join("")}
</svg>`;
}
