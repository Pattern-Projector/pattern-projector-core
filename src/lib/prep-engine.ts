import { state } from "@/state";
import MupdfWorker from "@/mupdf-worker.ts?worker";
import { getPageNumbers } from "@/lib/pdf-logic";
import { ToolbarState } from "@/components/prep-toolbar";
import { getAllRecentFiles, getFileById, updateFileMetadata } from "@/lib/storage";

const MAX_WORKERS = Math.min(navigator.hardwareConcurrency || 3, 4);
const workerPool: { w: Worker; busy: boolean }[] = [];
const taskQueue: {
  pdfBuffer: ArrayBuffer;
  mimeType: string;
  message: any;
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

  const { pdfBuffer, mimeType, message, resolve, reject } = taskQueue.shift()!;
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
    taskQueue.push({ pdfBuffer, mimeType, message, resolve, reject });
    processQueue();
  });
}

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
export const pageCache = new Map<number, string>();
export let lastRenderKey = "";
export const currentPageSVGs: string[] = [];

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

const mainWorker = new MupdfWorker();
let externalHandler: ((data: any) => void) | null = null;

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
      // Merge visibility if layers were hydrated from IDB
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
      // Consolidate incoming styles and merge with existing visibility state
      const existing = cachedPrepData.lineStyles || [];
      const styleMap = new Map<string, any>();

      (incomingStyles || []).forEach((s: any) => {
        const baseId = s.id.includes(":::") ? s.id.split(":::")[0] : s.id;
        const variantArray = Array.isArray(s.variants) ? s.variants : Array.from(s.variants || []);
        const sortedVariants = [...new Set(variantArray)].sort();
        const finalId = `${baseId}:::${sortedVariants.join(";")}`;

        // Preserving visibility preference if it exists
        const match = existing.find((ex: any) => ex.id === finalId) || 
                      existing.find((ex: any) => ex.id.startsWith(baseId + ":::"));

        styleMap.set(finalId, {
          ...s,
          id: finalId,
          variants: sortedVariants,
          visible: match ? match.visible : (s.visible ?? true)
        });
      });

      cachedPrepData.lineStyles = Array.from(styleMap.values());
      isFetchingStyles = false;
      debouncedPersist();
    }
  }
  if (externalHandler) externalHandler(event.data);
};

/**
 * Background prefetch of large PDF libraries to ensure they are available offline
 * via the Service Worker cache without blocking initial pattern rendering.
 */
function prefetchPdfLibs() {
  const load = () => {
    // Triggering these imports will cause the Service Worker to fetch and cache the chunks
    import("jspdf").catch(() => {});
    import("svg2pdf.js").catch(() => {});
  };
  if ("requestIdleCallback" in window) {
    (window as any).requestIdleCallback(load);
  } else {
    setTimeout(load, 3000);
  }
}

export function initEngine(onMessage: (data: any) => void) {
  externalHandler = onMessage;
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

  console.log("[Engine] Persisting state to IDB", metadata);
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

export function preRenderPDF(file: File) {
  if (cachedPrepData?.fileName === file.name) return;
  settings.currentPageRange = "1-";
  settings.currentLineCount = 1;
  settings.pageCount = 1;
  cachedPrepData = {
    fileName: file.name, pdfBuffer: null, layers: null,
    dimensions: null, lineStyles: null, pageCount: 0, svgs: null,
    viewTransform: null,
  };

  const reader = new FileReader();
  reader.onload = async () => {
    const buf = reader.result as ArrayBuffer;
    cachedPrepData!.pdfBuffer = buf;
    if (state.currentFileName === file.name) currentPdfBuffer = buf;
    
    // Hydrate metadata from DB
    const recents = await getAllRecentFiles();
    const match = recents.find(f => f.name === file.name);
    if (match) {
      const fullFile = await getFileById(match.id);
      console.log("[Engine] Hydrating from IDB metadata:", fullFile?.metadata);
      if (fullFile?.metadata) {
        if (fullFile.metadata.settings) {
          Object.assign(settings, fullFile.metadata.settings);
          // Ensure new sync state is initialized for old saved files
          if (settings.currentOverlap === undefined) {
            settings.currentOverlap = settings.currentHorizontalMargin;
          }
        }
        if (fullFile.metadata.layers) cachedPrepData!.layers = fullFile.metadata.layers;
        if (fullFile.metadata.lineStyles) {
           // Robustly deduplicate hydrated styles from storage to clean up legacy data
           const styleMap = new Map<string, any>();
           (fullFile.metadata.lineStyles || []).forEach((s: any) => {
             if (s.type !== "path") return; // Filter out legacy text styles
             const baseId = s.id.includes(":::") ? s.id.split(":::")[0] : s.id;
             const variants = Array.isArray(s.variants) ? s.variants : Array.from(s.variants || []);
             const sortedVariants = [...new Set(variants)].sort();
             const finalId = `${baseId}:::${sortedVariants.join(";")}`;
             
             if (!styleMap.has(finalId)) {
               styleMap.set(finalId, { ...s, id: finalId, variants: sortedVariants, visible: s.visible ?? true });
             }
           });
           cachedPrepData!.lineStyles = Array.from(styleMap.values());
           isFetchingStyles = false; // Don't re-fetch if we have them
        }
      }
    }

    mainWorker.postMessage({ type: "GET_METADATA", pdfBuffer: buf, mimeType: file.type });
  };
  reader.readAsArrayBuffer(file);
}

export function fetchStyles(refresh: () => void) {
  if (isFetchingStyles || !currentPdfBuffer || !cachedPrepData) return;
  if (cachedPrepData.lineStyles && cachedPrepData.lineStyles.length > 0) {
    if (externalHandler) externalHandler({ type: "STYLES", styles: cachedPrepData.lineStyles });
    return;
  }
  isFetchingStyles = true;
  const indices = getPageNumbers(settings.currentPageRange, cachedPrepData.pageCount);
  mainWorker.postMessage({
    type: "GET_STYLES", pdfBuffer: currentPdfBuffer,
    pageIndices: indices.filter((i) => i !== -1).slice(0, 5),
  });
  refresh();
}

export function fetchLayers(refresh: () => void) {
  if (cachedPrepData?.layers || !currentPdfBuffer || !cachedPrepData) return;
  mainWorker.postMessage({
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
    
    await svg2pdf(element, doc, {
      x: 0,
      y: 0,
      width: width,
      height: height
    });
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
  const bufferCopy = currentPdfBuffer.slice(0);
  mainWorker.postMessage({
    type: "EXPORT", pdfBuffer: bufferCopy, format: format || settings.exportFormat,
    enabledLayers, disabledStyleIds, cols: settings.currentLineCount,
    marginPt: settings.currentHorizontalMargin, pageRange: settings.currentPageRange,
    lineDirection: settings.currentLineDirection, verticalAlignment: settings.currentVerticalAlignment,
    stitch, fileName: fileName || state.currentFileName.replace(/\.[^/.]+$/, ""),
    gridDimensions: cachedPrepData?.dimensions,
  }, [bufferCopy]);
}

export function resetSession(fileName: string) {
  pageCache.clear();
  lastRenderKey = "";
  currentPageSVGs.length = 0;
}

export function updateCurrentSVGs(svgs: string[]) {
  currentPageSVGs.length = 0;
  currentPageSVGs.push(...svgs);
}

export function updateCacheKey(key: string) { if (key !== lastRenderKey) { pageCache.clear(); lastRenderKey = key; } }
export function setPdfBuffer(buf: ArrayBuffer) { currentPdfBuffer = buf; }
export function postToWorker(msg: any) { mainWorker.postMessage(msg); }