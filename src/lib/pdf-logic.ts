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
    const seenNames = new Set<string>();

    for (let i = 0; i < layerCount; i++) {
      const name = doc.getLayerName?.(i) || `Layer ${i + 1}`;
      const visible = doc.isLayerVisible?.(i) ?? true;

      if (!seenNames.has(name)) {
        seenNames.add(name);
        layers.push({ id: i, name, visible });
      }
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
  const bounds = page.getBounds();

  try {
    const layerCount = doc.countLayers?.();
    if (layerCount && layerCount > 0) {
      const enabledNames = new Set<string>();
      enabledLayerIndices.forEach((idx) => {
        const name = doc.getLayerName?.(idx) || `Layer ${idx}`;
        enabledNames.add(name);
      });

      for (let i = 0; i < layerCount; i++) {
        const name = doc.getLayerName?.(i) || `Layer ${i}`;
        doc.setLayerVisible?.(i, enabledNames.has(name));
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
  const cellW = pageWidthPt - marginPt * 2;
  const cellH = pageHeightPt - marginPt * 2;
  const totalW = cellW * cols;
  const totalH = cellH * rows;

  const pieces = svgs.map((svg, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cellW;
    const y = row * cellH;
    const inner = stripSVGTags(svg);
    return `<svg x="${x}" y="${y}" width="${cellW}" height="${cellH}" viewBox="${marginPt} ${marginPt} ${cellW} ${cellH}" overflow="hidden" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">${pieces.join("\n")}</svg>`;
}
