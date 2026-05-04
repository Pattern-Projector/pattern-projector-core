import { state } from "@/state";
import MupdfWorker from "@/mupdf-worker.ts?worker";
import { getPageNumbers } from "@/lib/pdf-logic";
import { ToolbarState } from "@/components/prep-toolbar";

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
  const { type, layers, pageCount, dimensions, styles } = event.data;
  if (cachedPrepData) {
    if (type === "METADATA") {
      Object.assign(cachedPrepData, { pageCount, dimensions });
      settings.pageWidth = dimensions?.width ?? settings.pageWidth;
      settings.pageHeight = dimensions?.height ?? settings.pageHeight;
      settings.pageCount = pageCount;
      if (settings.currentPageRange === "1-") settings.currentPageRange = `1-${pageCount}`;
    } else if (type === "LAYERS") {
      cachedPrepData.layers = layers;
    } else if (type === "STYLES") {
      cachedPrepData.lineStyles = styles;
      isFetchingStyles = false;
    }
  }
  if (externalHandler) externalHandler(event.data);
};

export function initEngine(onMessage: (data: any) => void) {
  externalHandler = onMessage;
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
  reader.onload = () => {
    const buf = reader.result as ArrayBuffer;
    cachedPrepData!.pdfBuffer = buf;
    if (state.currentFileName === file.name) currentPdfBuffer = buf;
    mainWorker.postMessage({ type: "GET_METADATA", pdfBuffer: buf, mimeType: file.type });
  };
  reader.readAsArrayBuffer(file);
}

export function fetchStyles(refresh: () => void) {
  if (isFetchingStyles || cachedPrepData?.lineStyles || !currentPdfBuffer || !cachedPrepData) return;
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