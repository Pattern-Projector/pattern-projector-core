/**
 * Converts SVG strings to a high-quality PDF using jsPDF and svg2pdf.js.
 * This ensures that CSS styles (like hidden lines) are correctly respected.
 */
export async function convertSvgsToPdf(
  svgs: string | string[], 
  width: number, 
  height: number, 
  fileName: string
): Promise<Uint8Array> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([
    import("jspdf"),
    import("svg2pdf.js"),
  ]);

  const svgArray = Array.isArray(svgs) ? svgs : [svgs];
  const doc = new jsPDF({
    orientation: width > height ? "l" : "p",
    unit: "pt",
    format: [width, height],
    compress: true
  });

  const parser = new DOMParser();

  for (let i = 0; i < svgArray.length; i++) {
    if (i > 0) doc.addPage([width, height], width > height ? "l" : "p");
    
    let svgStr = svgArray[i];
    // Sanitize any invalid stroke-widths that Paper.js might have exported
    svgStr = svgStr.replace(/stroke-width="([^"]+)"/g, (match, val) => {
      const parsed = parseFloat(val);
      if (isNaN(parsed)) {
        return 'stroke-width="0"'; // or 1, but 0 hides it if it was invalid
      }
      return match;
    });
    const svgDoc = parser.parseFromString(svgStr, "image/svg+xml");
    const element = svgDoc.documentElement;
    
    await svg2pdf(element, doc, {
      x: 0,
      y: 0,
      width,
      height
    });
  }
  return new Uint8Array(doc.output("arraybuffer"));
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportSvgContent(svgContent: string, format: "pdf" | "svg", fileName: string, loadAfterExport?: boolean) {
  console.log("PDF-EXPORT - exportSvgContent called:", { format, fileName, loadAfterExport, contentType: typeof svgContent, contentLen: svgContent?.length, isExactUndefinedString: svgContent === "undefined" });
  let blob: Blob;
  if (format === "svg") {
    blob = new Blob([svgContent], { type: "image/svg+xml" });
  } else {
    // Parse SVG to get dimensions
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgContent, "image/svg+xml");
    const svgEl = doc.querySelector("svg");
    let width = 1000;
    let height = 1000;
    
    if (svgEl) {
      const vb = svgEl.getAttribute("viewBox");
      if (vb) {
        const parts = vb.split(/[\s,]+/);
        if (parts.length === 4) {
          width = parseFloat(parts[2]);
          height = parseFloat(parts[3]);
        }
      } else {
        const w = svgEl.getAttribute("width");
        const h = svgEl.getAttribute("height");
        if (w && h) {
          width = parseFloat(w);
          height = parseFloat(h);
        }
      }
    }
    
    try {
      const pdfData = await convertSvgsToPdf(svgContent, width, height, fileName);
      blob = new Blob([pdfData as any], { type: "application/pdf" });
    } catch (err: any) {
      console.error("PDF Export failed:", err);
      return;
    }
  }

  const ext = format === "pdf" ? ".pdf" : ".svg";
  const fullFileName = fileName + ext;
  downloadBlob(blob, fullFileName);

  const file = new File([blob], fullFileName, { type: blob.type });

  if (loadAfterExport) {
    const { handleFileSelection } = await import("@/lib/file-utils");
    const { invalidateLoadViewCache } = await import("@/views/load");
    const { state } = await import("@/state");
    
    handleFileSelection(file, () => {
      invalidateLoadViewCache();
      state.triggerNotify();
    });
  } else {
    const { saveFileToIDB } = await import("@/lib/storage");
    const { invalidateLoadViewCache } = await import("@/views/load");
    saveFileToIDB(file).then(() => invalidateLoadViewCache());
  }
}
