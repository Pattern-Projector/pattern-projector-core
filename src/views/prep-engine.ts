import { state } from "@/state";
import MupdfWorker from "@/mupdf-worker.ts?worker";
import { ToolbarState } from "@/views/prep-toolbar";
import { getAllRecentFiles, getFileById, updateFileMetadata } from "@/lib/storage";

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

export function stripSVGTags(svg: string): string {
  // Find the content between the first <svg> and the last </svg>
  const startMatch = svg.match(/<svg[^>]*>/);
  const endMatch = svg.lastIndexOf("</svg>");
  if (startMatch && endMatch !== -1) {
    return svg.substring(startMatch[0].length, endMatch);
  }
  return svg.replace(/<\/?svg[^>]*>/g, "");
}

export function stitchSVGs(
  svgs: string[],
  cols: number,
  pageWidthPt: number,
  pageHeightPt: number,
  marginPt: number,
  lineDirection: "column" | "row" = "column",
  verticalAlignment: "top" | "bottom" = "top",
  htmlMode: boolean = false
): string {
  const rows = Math.ceil(svgs.length / cols);
  const totalW = cols * pageWidthPt - (cols - 1) * marginPt;
  const totalH = rows * pageHeightPt - (rows - 1) * marginPt;
  const defs: string[] = [];
  const pieces: string[] = [];

  const namespaces = new Set<string>();
  // Default xlink namespace
  namespaces.add('xmlns:xlink="http://www.w3.org/1999/xlink"');

  for (let i = 0; i < svgs.length; i++) {
    const svg = svgs[i];
    const col = i % cols, row = Math.floor(i / cols);

    let finalRow = row;
    if (verticalAlignment === "bottom") {
      let count = 0;
      for (let r = 0; r < rows; r++) {
        const checkIdx = r * cols + col;
        if (checkIdx < svgs.length && svgs[checkIdx] && svgs[checkIdx].length > 150) {
          count++;
        }
      }
      const shift = rows - count;
      finalRow = row + shift;
    }

    const xTranslate = col * (pageWidthPt - marginPt), yTranslate = finalRow * (pageHeightPt - marginPt);
    const inner = stripSVGTags(svg);
    const safeId = Math.random().toString(36).slice(2, 7), clipId = `clip-${i}-${safeId}`;

    // Extract any custom namespace attributes (like xmlns:inkscape, xmlns:sodipodi, etc.)
    const startTagMatch = svg.match(/<svg([^>]*)>/i);
    if (startTagMatch) {
      const attrs = startTagMatch[1];
      const nsMatches = attrs.match(/xmlns:[a-zA-Z0-9_-]+=(?:"[^"]*"|'[^']*')/g);
      if (nsMatches) {
        nsMatches.forEach((ns) => namespaces.add(ns));
      }
    }

    pieces.push(`<svg class="pattern-page" data-x="${xTranslate}" data-y="${yTranslate}" data-w="${pageWidthPt}" data-h="${pageHeightPt}" x="${xTranslate}" y="${yTranslate}" width="${pageWidthPt}" height="${pageHeightPt}" viewBox="0 0 ${pageWidthPt} ${pageHeightPt}">${inner}</svg>`);
  }
  const nsString = Array.from(namespaces).join(" ");
  const widthAttr = htmlMode ? 'width="100%"' : `width="${totalW}pt"`;
  const heightAttr = htmlMode ? 'height="100%"' : `height="${totalH}pt"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${nsString} ${widthAttr} ${heightAttr} viewBox="0 0 ${totalW} ${totalH}"><defs>${defs.join("")}</defs>${pieces.join("")}</svg>`;
}

/** Parses range strings like "1-3,0,5" into 0-based indices. -1 represents a blank page. */
export function getPageNumbers(range: string, total: number, cols: number = 1): number[] {
  if (!range || range.trim() === "" || range === "1-") {
    return Array.from({ length: total }, (_, i) => i);
  }
  const result: number[] = [];
  const commaParts = range.split(",");
  for (const commaPart of commaParts) {
    // Split by > while preserving it as a token to support optional commas
    const parts = commaPart.split(/([>])/).map(p => p.trim()).filter(Boolean);
    
    for (const part of parts) {
      if (part === ">") {
        const fillCount = (cols - (result.length % cols)) % cols;
        for (let i = 0; i < fillCount; i++) result.push(-1);
      } else if (part.includes("-")) {
        const [startStr, endStr] = part.split("-");
        const start = parseInt(startStr) || 1, end = endStr === "" ? total : parseInt(endStr) || total;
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
  }
  return result;
}

const MAX_WORKERS = Math.min(navigator.hardwareConcurrency || 3, 4);
const workerPool: { w: Worker; busy: boolean }[] = [];
const taskQueue: {
  pdfBuffer: ArrayBuffer;
  mimeType: string;
  message: any;
  sessionId: number;
  resolve: (val: any) => void;
  reject: (err: any) => void;
}[] = [];

function getWorkerFromPool() {
  const available = workerPool.find((slot) => !slot.busy);
  if (available) { available.busy = true; return available; }
  if (workerPool.length < MAX_WORKERS) {
    const w = new MupdfWorker();
    const slot = { w, busy: true };
    workerPool.push(slot);
    return slot;
  }
  return null;
}

function processQueue() {
  if (taskQueue.length === 0) return;
  const slot = getWorkerFromPool();
  if (!slot) return;

  const { pdfBuffer, mimeType, message, sessionId, resolve, reject } = taskQueue.shift()!;
  slot.w.onmessage = (e) => {
    slot.busy = false;
    resolve(e.data);
    processQueue();
  };
  slot.w.onerror = (e) => {
    slot.busy = false;
    reject(e);
    processQueue();
  };

  const buf = pdfBuffer.slice(0);
  slot.w.postMessage({ ...message, pdfBuffer: buf, mimeType }, [buf]);
}

export async function runTask(pdfBuffer: ArrayBuffer, mimeType: string, message: any): Promise<any> {
  return new Promise((resolve, reject) => {
    taskQueue.push({ pdfBuffer, mimeType, message, sessionId: currentSessionId, resolve, reject });
    processQueue();
  });
}

export let currentSessionId = 0;
export interface PrepCache {
  fileName: string;
  pdfBuffer: ArrayBuffer | null;
  layers: any[] | null;
  pageCount: number;
  lineStyles: any[] | null;
  dimensions: { width: number; height: number } | null;
  svgs: string[] | null;
  viewTransform: { zoom: number; x: number; y: number } | null;
}

export let cachedPrepData: PrepCache | null = null;
export let isFetchingStyles = false;
export let currentPdfBuffer: ArrayBuffer | null = null;
export const currentPageSVGs: string[] = [];

// Initial default settings for the toolbar
export const settings: ToolbarState = {
  currentLineCount: 1,
  currentLineDirection: "column",
  currentVerticalAlignment: "top",
  currentHorizontalMargin: 0,
  currentVerticalMargin: 0,
  currentOverlap: 0,
  isDraggingOverlap: false,
  currentPageRange: "1-",
  exportFormat: "svg",
  showAdvancedStitch: false,
  pageWidth: 595,
  pageHeight: 842,
  pageCount: 1,
}; 
// Store initial settings to reset to
const initialSettings = { ...settings };


let mainWorker: Worker | null = null;
let externalHandler: ((data: any) => void) | null = null;
let workerInitialized = false;
let renderTimeout: number | null = null;

export function requestRender(
  runMime: string,
  disabledStyleIds: string[],
  onPlaceholders: (svgs: string[]) => void
) {
  if (renderTimeout) clearTimeout(renderTimeout);
  renderTimeout = window.setTimeout(async () => {
    if (!currentPdfBuffer || !cachedPrepData) return;
    
    const layers = cachedPrepData?.layers || [];
    const enabledLayers = layers.length > 0 
      ? layers.filter((l: any) => l.visible !== false).map((l: any) => l.id)
      : null;
      
    const getStyleOverrides = () => {
      const overrides: Record<string, { fontSize?: number, strokeWidth?: number }> = {};
      if (cachedPrepData?.lineStyles) {
        cachedPrepData.lineStyles.forEach((s: any) => {
          const styleGroupId = s.id.split(":::")[0].replace("#", "");
          if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
            overrides[styleGroupId] = {
              fontSize: s.fontSizeOverride,
              strokeWidth: s.strokeWidthOverride
            };
          }
        });
      }
      return overrides;
    };

    incrementSession();

    const pagesToRender = getPageNumbers(settings.currentPageRange, cachedPrepData.pageCount, settings.currentLineCount);
    const { pageWidth, pageHeight } = settings;
    const results = new Array(pagesToRender.length).fill("");
    let completedCount = 0;
    pagesToRender.forEach((idx, resultIdx) => {
      if (idx === -1) { results[resultIdx] = `<svg></svg>`; completedCount++; }
      else { results[resultIdx] = `<svg viewBox="0 0 ${pageWidth} ${pageHeight}"><rect width="100%" height="100%" fill="white"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#999" font-family="sans-serif">Loading...</text></svg>`; }
    });

    if (runMime !== "image/svg+xml") onPlaceholders([...results]);
    if (completedCount === pagesToRender.length) return;

    const taskId = currentSessionId;
    try {
      const data = await runTask(currentPdfBuffer!, runMime, {
        type: "RENDER", enabledLayers, disabledStyleIds, pageRange: settings.currentPageRange,
        renderIndividual: true, gridDimensions: cachedPrepData!.dimensions, pageCount: cachedPrepData!.pageCount, mimeType: runMime,
        styleOverrides: getStyleOverrides()
      });
      
      if (taskId !== currentSessionId) {
        const hasPlaceholders = currentPageSVGs.length === 0 || currentPageSVGs.some(svg => svg.includes("Loading..."));
        if (!hasPlaceholders) return;
      }
      
      if (externalHandler) externalHandler({ type: "RESULT", svgs: data.svgs });
    } catch (err) {
      console.error(`[Engine] Render failed for session ${taskId}:`, err);
    }
  }, 300);
}

/**
 * Background prefetch of large PDF libraries to ensure they are available offline
 * via the Service Worker cache without blocking initial pattern rendering.
 */
function prefetchPdfLibs() {
  const load = () => {
    // Triggering these imports will cause the Service Worker to fetch and cache the chunks
    import("jspdf").catch(() => {});
    import("svg2pdf.js").catch(() => {});
    import("paper").catch(() => {});
  };
  if ("requestIdleCallback" in window) {
    (window as any).requestIdleCallback(load);
  } else {
    setTimeout(load, 3000);
  }
}

export function initEngine(onMessage?: (data: any) => void) {
  if (onMessage) externalHandler = onMessage;
  if (!workerInitialized && typeof window !== "undefined") { // Only initialize worker once
    workerInitialized = true;
    mainWorker = new MupdfWorker();
    mainWorker.onmessage = (event) => {
      const { type, layers, pageCount, dimensions, styles: incomingStyles } = event.data;
      if (cachedPrepData) {
        if (type === "METADATA") {
          Object.assign(cachedPrepData, { pageCount, dimensions });
          settings.pageWidth = dimensions?.width ?? settings.pageWidth;
          settings.pageHeight = dimensions?.height ?? settings.pageHeight;
          settings.pageCount = pageCount;
          if (settings.currentPageRange === "1-") settings.currentPageRange = `1-${pageCount}`;
        } else if (type === "LAYERS") {
          if (cachedPrepData.layers && layers) {
            cachedPrepData.layers = layers.map((l: any) => {
              const existing = (cachedPrepData!.layers as any[]).find(ex => ex.id === l.id);
              return existing ? { ...l, visible: existing.visible } : l;
            });
          } else {
            cachedPrepData.layers = layers;
            debouncedPersist();
          }
        } else if (type === "STYLES") {
          const existing = cachedPrepData.lineStyles || [];
          const styleMap = new Map<string, any>();
          (incomingStyles || []).forEach((s: any) => {
            const baseId = s.id.includes(":::") ? s.id.split(":::")[0] : s.id;
            const variantArray = Array.isArray(s.variants) ? s.variants : Array.from(s.variants || []);
            const sortedVariants = [...new Set(variantArray)].sort();
            const finalId = `${baseId}:::${sortedVariants.join(";")}`;
            const match = existing.find((ex: any) => ex.id === finalId) || 
                          existing.find((ex: any) => ex.id.startsWith(baseId + ":::"));
            styleMap.set(finalId, {
              ...s,
              id: finalId,
              variants: sortedVariants,
              visible: match ? match.visible : (s.visible ?? true),
              fontSizeOverride: match ? match.fontSizeOverride : undefined,
              strokeWidthOverride: match ? match.strokeWidthOverride : undefined,
            });
          });
          cachedPrepData.lineStyles = Array.from(styleMap.values());
          isFetchingStyles = false;
          debouncedPersist();
        }
      }
      if (externalHandler) externalHandler(event.data); // Pass all messages to the external handler
    };
  }
  prefetchPdfLibs();
}

export async function persistState() {
  if (!state.currentFileName || !cachedPrepData) return;
  
  // Deep clone and ensure everything is serializable (no Sets)
  const metadata = {
    settings: JSON.parse(JSON.stringify(settings)),
    layers: cachedPrepData.layers ? cachedPrepData.layers.map(l => ({ ...l })) : undefined,
    lineStyles: cachedPrepData.lineStyles ? cachedPrepData.lineStyles.map(s => ({
      ...s,
      variants: Array.isArray(s.variants) ? s.variants : Array.from(s.variants || [])
    })) : undefined,
  };

  await updateFileMetadata(state.currentFileName, {
    settings: metadata.settings,
    layers: metadata.layers,
    lineStyles: metadata.lineStyles,
  });
}

let saveTimeout: number | null = null;
export function debouncedPersist() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = window.setTimeout(() => persistState(), 1000);
}

/**
 * Initializes cachedPrepData and currentPdfBuffer for a new PDF file.
 * Hydrates settings and line styles from IndexedDB if available.
 */
export function preRenderPDF(file: File) {
  // Always reset session when a new PDF is being pre-rendered
  resetSession(file.name);

  // If the file is already loaded and cached, no need to re-process
  if (cachedPrepData?.fileName === file.name && cachedPrepData.pdfBuffer) return;

  // Initialize cachedPrepData for the new file
  cachedPrepData = {
    fileName: file.name, pdfBuffer: null, layers: null,
    dimensions: null, lineStyles: null, pageCount: 0, svgs: null,
    viewTransform: null,
  };

  const reader = new FileReader();
  reader.onload = async () => {
    const buf = reader.result as ArrayBuffer;
    cachedPrepData!.pdfBuffer = buf; // Store buffer in cache
    if (state.currentFileName === file.name) currentPdfBuffer = buf;
    
    // Hydrate metadata from DB
    const recents = await getAllRecentFiles();
    const match = recents.find(f => f.name === file.name);
    if (match) {
      const fullFile = await getFileById(match.id);
      if (fullFile?.metadata) {
        if (fullFile.metadata.settings) {
          Object.assign(settings, fullFile.metadata.settings);
          
          // Sanitize numeric settings to ensure they are integers
          settings.currentHorizontalMargin = Math.round(settings.currentHorizontalMargin || 0);
          settings.currentVerticalMargin = Math.round(settings.currentVerticalMargin || 0);
          settings.currentOverlap = Math.round(settings.currentOverlap || 0);

          if (settings.pageCount) cachedPrepData!.pageCount = settings.pageCount;
          if (settings.pageWidth && settings.pageHeight) {
            cachedPrepData!.dimensions = { width: settings.pageWidth, height: settings.pageHeight };
          }
          // Ensure new sync state is initialized for old saved files
          if (settings.currentOverlap === undefined) {
            settings.currentOverlap = settings.currentHorizontalMargin;
          }
        }
        if (fullFile.metadata.layers) cachedPrepData!.layers = fullFile.metadata.layers;
        if (fullFile.metadata.lineStyles) {
           // Robustly deduplicate hydrated styles from storage to clean up legacy data
           const styleMap = new Map<string, any>();
            (fullFile.metadata.lineStyles || []).forEach((item: any) => {
              if (item.type !== "path" && item.type !== "text" && item.type !== "image" && item.type !== "clip-path") return;
             
             // Migrate legacy pipe separators (|) to double underscores (__)
             const migratedId = item.id.replace(/\|/g, "__");
             
             const baseId = migratedId.includes(":::") ? migratedId.split(":::")[0] : migratedId;
             const variants = Array.isArray(item.variants) ? item.variants : Array.from(item.variants || []);
             const sortedVariants = [...new Set(variants)].sort();
             const finalId = `${baseId}:::${sortedVariants.join(";")}`;
             
             if (!styleMap.has(finalId)) {
               styleMap.set(finalId, { ...item, id: finalId, variants: sortedVariants, visible: item.visible ?? true });
             }
           });
           cachedPrepData!.lineStyles = Array.from(styleMap.values());
           isFetchingStyles = false; // Don't re-fetch if we have them
        }
      }
    }

    // Force a UI refresh now that settings are hydrated, ensuring the toolbar inputs (like page range) are accurate.
    state.triggerNotify();

    if (file.type === "image/svg+xml") {
      const text = new TextDecoder().decode(buf);
      mainWorker?.postMessage({ type: "GET_SVG_METADATA", svgString: text, mimeType: file.type });
    } else {
      mainWorker?.postMessage({ type: "GET_METADATA", pdfBuffer: buf, mimeType: file.type });
    }
  };
  reader.readAsArrayBuffer(file);
}

/**
 * Resets all session-specific data in the Engine.
 * Called when a new file is loaded or when navigating away from a pattern.
 */
export function fetchStyles(refresh: () => void) {
  if (isFetchingStyles || !currentPdfBuffer || !cachedPrepData) return;
  if (cachedPrepData.lineStyles && cachedPrepData.lineStyles.length > 0) {
    if (externalHandler) externalHandler({ type: "STYLES", styles: cachedPrepData.lineStyles });
    return;
  }
  
  // If lineStyles are explicitly null, it means they haven't been fetched yet.
  // If they are an empty array, it means there are no styles.
  // Only fetch if they are null.
  if (cachedPrepData.lineStyles === null) {
    isFetchingStyles = true;
  }

  isFetchingStyles = true;
  const indices = getPageNumbers(settings.currentPageRange, cachedPrepData.pageCount);
  const pages = indices.filter((i) => i !== -1);
  
  // Sample up to 20 pages across the range to ensure we find styles from later pieces
  const step = Math.max(1, Math.floor(pages.length / 20));
  const sampled = pages.filter((_, i) => i % step === 0).slice(0, 20);

  mainWorker?.postMessage({
    type: "GET_STYLES", pdfBuffer: currentPdfBuffer,
    pageIndices: sampled,
  });
  refresh();
}

export function fetchLayers(refresh: () => void) {
  if (cachedPrepData?.layers || !currentPdfBuffer || !cachedPrepData) return;
  mainWorker?.postMessage({
    type: "GET_LAYERS",
    pdfBuffer: currentPdfBuffer,
  });
  refresh();
}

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
    
    const svgDoc = parser.parseFromString(svgArray[i], "image/svg+xml");
    const element = svgDoc.documentElement;
    
    try {
      await svg2pdf(element, doc, {
        x: 0,
        y: 0,
        width: width,
        height: height
      });
    } catch (err) {
      console.error(`[Engine] PDF conversion failed on page ${i + 1}. Content summary:`, svgArray[i].substring(0, 500));
      console.error("[Engine] Full SVG content logged below for debugging.");
      console.log(svgArray[i]);
      throw err;
    }
  }

  const pdfData = doc.output("arraybuffer");
  return new Uint8Array(pdfData);
}

export function triggerExport(
  enabledLayers: number[] | null,
  disabledStyleIds: string[],
  format?: "pdf" | "svg",
  stitch: boolean = true,
  fileName?: string
) {
  if (!currentPdfBuffer) return;

  const styleOverrides: Record<string, { fontSize?: number; strokeWidth?: number }> = {};
  if (cachedPrepData?.lineStyles) {
    cachedPrepData.lineStyles.forEach((s: any) => {
      if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
        styleOverrides[s.id.split(":::")[0].replace("#", "")] = {
          fontSize: s.fontSizeOverride,
          strokeWidth: s.strokeWidthOverride,
        };
      }
    });
  }

  const bufferCopy = currentPdfBuffer.slice(0);
  mainWorker?.postMessage({
    type: "EXPORT", pdfBuffer: bufferCopy, format: format || settings.exportFormat,
    enabledLayers, disabledStyleIds, cols: settings.currentLineCount,
    marginPt: settings.currentHorizontalMargin, pageRange: settings.currentPageRange,
    lineDirection: settings.currentLineDirection, verticalAlignment: settings.currentVerticalAlignment,
    stitch, fileName: fileName || state.currentFileName.replace(/\.[^/.]+$/, ""),
    gridDimensions: cachedPrepData?.dimensions,
    styleOverrides,
  }, [bufferCopy]);
}

/**
 * Clears all current pattern data and resets settings to default.
 * @param newFileName The name of the new file being loaded, or empty if clearing completely.
 */
export function resetSession(fileName: string) {
  incrementSession();
  currentPageSVGs.length = 0;
  cachedPrepData = null; // Clear cached data for the old pattern
  currentPdfBuffer = null; // Clear the PDF buffer
  Object.assign(settings, initialSettings); // Reset settings to initial defaults
  settings.currentPageRange = "1-"; // Ensure default page range
}

/**
 * Increments the session ID to invalidate all currently pending worker tasks
 * and clears the task queue, but leaves cached buffers and data intact.
 */
export function incrementSession() {
  currentSessionId++;
  taskQueue.length = 0;
}

export function updateCurrentSVGs(svgs: string[]) {
  currentPageSVGs.length = 0;
  currentPageSVGs.push(...svgs);
}

export function setPdfBuffer(buf: ArrayBuffer) { currentPdfBuffer = buf; }
export function postToWorker(msg: any) { mainWorker?.postMessage(msg); }
export function setCachedPrepData(data: PrepCache | null) { cachedPrepData = data; }
export function setWorkerMessageHandler(handler: ((data: any) => void) | null) { externalHandler = handler; }