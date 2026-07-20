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
    const pageWidth = Math.max(1, bounds[2] - bounds[0]);
    const pageHeight = Math.max(1, bounds[3] - bounds[1]);

    const layerCount = doc.countLayers?.();
    if (enabledLayerIndices != null && layerCount && layerCount > 0) {
      for (let i = 0; i < layerCount; i++) {
        doc.setLayerVisible?.(i, enabledLayerIndices.includes(i));
      }
    }

    const buf = new mupdf.Buffer();
    try {
      const writer = new mupdf.DocumentWriter(buf, "svg", "text=text");
      try {
        const device = writer.beginPage([0, 0, pageWidth, pageHeight]);
        try {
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
