import {
  filterSvgByStyles,
  applyStyleOverridesToSvg,
  extractElementStyles,
  processSvgContent
} from "./svg-processor";

export interface WorkerContext {
  postMessage: (msg: any, transfer?: Transferable[]) => void;
}

export function handleSvgMessage(ctx: WorkerContext, eventData: any) {
  const { type, pdfBuffer: buffer, svgString } = eventData;
  const text = svgString || new TextDecoder().decode(buffer);
  let width = 600, height = 800; // Default dimensions

  // Extract dimensions from SVG string
  const vbMatch = text.match(/viewBox\s*=\s*"\s*([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)[\s,]+([\d\.-]+)\s*"/i);
  const wMatch = text.match(/width\s*=\s*"\s*([\d\.-]+)(?:px|pt|cm|in|mm)?\s*"/i);
  const hMatch = text.match(/height\s*=\s*"\s*([\d\.-]+)(?:px|pt|cm|in|mm)?\s*"/i);

  if (vbMatch) {
    width = parseFloat(vbMatch[3]);
    height = parseFloat(vbMatch[4]);
  } else if (wMatch && hMatch) {
    width = parseFloat(wMatch[1]);
    height = parseFloat(hMatch[1]);
  }

  // Determine page index for ID namespacing
  const pageIdxStr = eventData.pageRange?.split("-")[0];
  const pageIdx = pageIdxStr ? (parseInt(pageIdxStr) - 1) : 0;
  
  // Process SVG to inline styles and inject style group IDs for toggling/highlighting
  const processedSvg = processSvgContent(text, Math.max(0, pageIdx));

  switch (type) {
    case "GET_SVG_METADATA":
    case "GET_METADATA": {
      console.log("[Worker] SVG Bypass: Handling type GET_METADATA for SVG");
      let metaSvg = processedSvg;
      if (eventData.disabledStyleIds?.length) {
        metaSvg = filterSvgByStyles(metaSvg, eventData.disabledStyleIds);
      }
      metaSvg = applyStyleOverridesToSvg(metaSvg, eventData.styleOverrides);
      ctx.postMessage({
        type: "METADATA",
        pageCount: 1,
        dimensions: { width, height },
        svgs: [metaSvg],
      });
      // Also send a RESULT for immediate display in Prep view
      ctx.postMessage({ type: "RESULT", svgs: [metaSvg], renderIndividual: true, mimeType: "image/svg+xml" });
      break;
    }

    case "GET_LAYERS":
      console.log("[Worker] SVG Bypass: Handling type GET_LAYERS for SVG");
      // SVGs don't have standardized layers like PDFs, so we provide a default layer
      ctx.postMessage({ type: "LAYERS", layers: [{ id: 0, name: "Default Layer", visible: true }] });
      break;

    case "GET_STYLES": {
      console.log("[Worker] SVG Bypass: Handling type GET_STYLES for SVG");
      const styles = extractElementStyles(processedSvg);
      ctx.postMessage({ type: "STYLES", styles });
      break;
    }

    case "GET_THUMBNAIL":
      console.log("[Worker] SVG Bypass: Handling type GET_THUMBNAIL for SVG");
      ctx.postMessage({ type: "THUMBNAIL", svg: processedSvg });
      break;

    case "RENDER": {
      console.log("[Worker] SVG Bypass: Handling type RENDER for SVG");
      let renderSvg = processedSvg;
      if (eventData.disabledStyleIds?.length) {
        renderSvg = filterSvgByStyles(renderSvg, eventData.disabledStyleIds);
      }
      renderSvg = applyStyleOverridesToSvg(renderSvg, eventData.styleOverrides);
      ctx.postMessage({ type: "RESULT", svgs: [renderSvg], renderIndividual: true, mimeType: "image/svg+xml" });
      break;
    }

    case "EXPORT": {
      console.log("[Worker] SVG Bypass: Handling type EXPORT for SVG");
      const { format: exportFormat, disabledStyleIds: dsIds } = eventData;
      let exportSvg = processedSvg;
      if (dsIds?.length) {
        exportSvg = filterSvgByStyles(exportSvg, dsIds);
      }
      exportSvg = applyStyleOverridesToSvg(exportSvg, eventData.styleOverrides);

      if (exportFormat === "pdf") {
        ctx.postMessage({ 
          type: "EXPORT_RESULT", 
          svg: exportSvg, 
          format: "pdf", 
          isSvgIntermediate: true, 
          fileName: eventData.fileName,
          dimensions: { width, height } 
        });
      } else {
        const data = new TextEncoder().encode(exportSvg);
        ctx.postMessage({ type: "EXPORT_RESULT", data, format: "svg", fileName: eventData.fileName }, [data.buffer]);
      }
      break;
    }
  }
}
