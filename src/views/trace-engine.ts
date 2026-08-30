import { state } from "@/state";
import { type Point } from "@/lib/math";
import { CalibrateSettings } from "@/views/project-engine";
import { getPointInQuad } from "@/lib/canvas-utils";

export interface Point { x: number; y: number; }

export interface TraceNotch {
  t: number;
  type: 1 | 2 | 3;
}

export interface TraceLine {
  x1: number; y1: number;
  x2: number; y2: number;
  cx1?: number; cy1?: number;
  cx2?: number; cy2?: number;
  notches?: TraceNotch[];
  isGrainline?: boolean;
  grainlineArrows?: "start" | "end" | "both";
  pathId?: string;
}

export interface TraceText {
  x: number; y: number;
  text: string;
  fontSize: number;
  rotation: number;
}

export interface TraceStamp {
  x: number; y: number;
  icon: string; // Material symbol name or "svg-buttonhole" or "svg-custom"
  size: number;
  rotation: number;
  svgData?: string;
}

export interface TraceSettings extends CalibrateSettings {
  lines: TraceLine[];
  texts: TraceText[];
  stamps: TraceStamp[];
  activeTool: "select" | "trace" | "notch" | "grainline" | "text" | "stamp" | "seam_allowance";
  notchType: 1 | 2 | 3;
  grainlineArrows: "start" | "end" | "both";
  currentText: string;
  textFontSize: number;
  textRotation: number;
  currentStampIcon: string;
  stampSize: number;
  stampRotation: number;
  seamAllowanceDistance: string;
  seamAllowanceUnit: "in" | "cm";
  importedSvgData: string;
  currentTracePoints: Point[];
  currentTracePathId?: string;
  selectedLineIndex: number;
  selectedPathId?: string | null;
  selectedTextIndex: number;
  selectedStampIndex: number;
  dragHandle: "start" | "end" | "control1" | "control2" | "line" | "path" | "vertex" | "text" | "stamp" | null;
  dragVertexIndex?: number;
  panX: number;
  panY: number;
  zoomScale: number;
  isPanning: boolean;
  rotation: number;
  isAddingPoint?: boolean;
}

/** Initial state for the tracing engine */
export const settings: TraceSettings = {
  points: [],
  width: 24,
  height: 16,
  unit: "in",
  calibrationMode: "custom_grid",
  handleUnitsX: 2,
  handleUnitsY: 2,
  lines: [],
  texts: [],
  stamps: [],
  activeTool: "select",
  notchType: 1,
  grainlineArrows: "end",
  currentText: "Label",
  textFontSize: 24,
  textRotation: 0,
  currentStampIcon: "favorite",
  stampSize: 24,
  stampRotation: 0,
  seamAllowanceDistance: "0.5",
  seamAllowanceUnit: "in",
  importedSvgData: "",
  currentTracePoints: [],
  selectedLineIndex: -1,
  selectedTextIndex: -1,
  selectedStampIndex: -1,
  dragHandle: null,
  panX: 0,
  panY: 0,
  zoomScale: 1,
  isPanning: false,
  rotation: 0,
};

let cachedImageUrl = "";
let cachedFileData: any = null;

export function getImageUrl(): string {
  if (!state.fileData) {
    if (cachedImageUrl && cachedImageUrl.startsWith("blob:")) URL.revokeObjectURL(cachedImageUrl);
    cachedImageUrl = "";
    cachedFileData = null;
    return "";
  }
  if (state.fileData === cachedFileData) return cachedImageUrl;

  if (cachedImageUrl && cachedImageUrl.startsWith("blob:")) {
    URL.revokeObjectURL(cachedImageUrl);
  }
  cachedFileData = state.fileData;

  if (state.fileData instanceof File || state.fileData instanceof Blob) {
    if (state.fileData.type.startsWith("image/")) {
      cachedImageUrl = URL.createObjectURL(state.fileData);
      return cachedImageUrl;
    }
  } else if ((state.fileData as any) instanceof ArrayBuffer || (state.fileData as any) instanceof Uint8Array) {
    const fileName = state.currentFileName.toLowerCase();
    const isImage = /\.(jpg|jpeg|png|webp)$/i.test(fileName);
    if (isImage) {
      const blob = new Blob([state.fileData]);
      cachedImageUrl = URL.createObjectURL(blob);
      return cachedImageUrl;
    }
  }

  // Fallback for PDFs or non-blob data using the generated thumbnail
  if (state.thumbnail) {
    if (state.thumbnail.startsWith("data:image/")) {
      cachedImageUrl = state.thumbnail;
    } else {
      cachedImageUrl = `data:image/svg+xml;utf8,${encodeURIComponent(state.thumbnail)}`;
    }
    return cachedImageUrl;
  }

  return "";
}

export function resetCorners(canvasWidth: number, canvasHeight: number) {
  const tw = settings.width || 400;
  const th = settings.height || 400;
  const scale = Math.min((canvasWidth * 0.8) / tw, (canvasHeight * 0.8) / th);
  const w = tw * scale;
  const h = th * scale;
  const ox = (canvasWidth - w) / 2, oy = (canvasHeight - h) / 2;
  settings.points = [
    { x: ox, y: oy }, 
    { x: ox + w, y: oy }, 
    { x: ox + w, y: oy + h }, 
    { x: ox, y: oy + h },
  ];
  if (settings.calibrationMode !== "custom_grid") {
    settings.points.push(getPointInQuad(settings.points, settings.handleUnitsX / tw, (th - settings.handleUnitsY) / th));
  }
}

export function generatePathId(): string {
  return `path_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

export interface TraceHistorySnapshot {
  lines: TraceLine[];
  texts: TraceText[];
  stamps: TraceStamp[];
  points: Point[];
  width: number;
  height: number;
  unit: "in" | "cm";
  rotation: number;
}

export const undoStack: TraceHistorySnapshot[] = [];
export const redoStack: TraceHistorySnapshot[] = [];
export const MAX_HISTORY = 50;

export function getSnapshot(): TraceHistorySnapshot {
  return structuredClone({
    lines: settings.lines,
    texts: settings.texts,
    stamps: settings.stamps,
    points: settings.points,
    width: settings.width,
    height: settings.height,
    unit: settings.unit,
    rotation: settings.rotation,
  });
}

export function applySnapshot(snapshot: TraceHistorySnapshot) {
  settings.lines = structuredClone(snapshot.lines);
  settings.texts = structuredClone(snapshot.texts);
  settings.stamps = structuredClone(snapshot.stamps);
  settings.points = structuredClone(snapshot.points);
  settings.width = snapshot.width;
  settings.height = snapshot.height;
  settings.unit = snapshot.unit;
  settings.rotation = snapshot.rotation;

  // Clear selections to avoid invalid index access
  settings.selectedLineIndex = -1;
  settings.selectedPathId = null;
  settings.selectedTextIndex = -1;
  settings.selectedStampIndex = -1;
  settings.dragHandle = null;
  settings.dragVertexIndex = undefined;
}

export function recordSnapshot(snapshot?: TraceHistorySnapshot) {
  const snap = snapshot ? structuredClone(snapshot) : getSnapshot();
  undoStack.push(snap);
  if (undoStack.length > MAX_HISTORY) {
    undoStack.shift();
  }
  redoStack.length = 0;
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

export function canRedo(): boolean {
  return redoStack.length > 0;
}

export function undo(): boolean {
  if (undoStack.length === 0) return false;
  const current = getSnapshot();
  redoStack.push(current);
  const prev = undoStack.pop()!;
  applySnapshot(prev);
  saveSettings();
  return true;
}

export function redo(): boolean {
  if (redoStack.length === 0) return false;
  const current = getSnapshot();
  undoStack.push(current);
  const next = redoStack.pop()!;
  applySnapshot(next);
  saveSettings();
  return true;
}

export function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
}

export async function loadPatternSettings(fileName: string) {
  clearHistory();
  // Reset all settings to defaults first to prevent leaking state from previous files
  settings.points = [];
  settings.width = 24;
  settings.height = 16;
  settings.unit = "in";
  settings.calibrationMode = "custom_grid";
  settings.handleUnitsX = 2;
  settings.handleUnitsY = 2;
  settings.lines = [];
  settings.texts = [];
  settings.stamps = [];
  settings.currentTracePoints = [];
  settings.currentTracePathId = undefined;
  settings.activeTool = "select";
  settings.selectedLineIndex = -1;
  settings.selectedPathId = null;
  settings.selectedTextIndex = -1;
  settings.selectedStampIndex = -1;
  settings.dragHandle = null;
  settings.dragVertexIndex = undefined;
  settings.isPanning = false;
  settings.panX = 0;
  settings.panY = 0;
  settings.zoomScale = 1;
  settings.rotation = 0;
  settings.seamAllowanceDistance = "0.5";
  settings.seamAllowanceUnit = "in";

  const { getAllRecentFiles } = await import("@/lib/storage");
  const files = await getAllRecentFiles();
  const file = files.find(f => f.name === fileName);
  if (file && file.metadata && (file.metadata as any).traceSettings) {
    const ts = (file.metadata as any).traceSettings;
    settings.lines = ts.lines ?? [];
    settings.texts = ts.texts ?? [];
    settings.stamps = ts.stamps ?? [];
    settings.currentTracePoints = ts.currentTracePoints ?? [];
    
    // Also load the calibration state if present
    if (ts.width !== undefined) settings.width = ts.width;
    if (ts.height !== undefined) settings.height = ts.height;
    if (ts.points !== undefined) settings.points = ts.points;
    if (ts.unit !== undefined) settings.unit = ts.unit;
    if (ts.calibrationMode !== undefined) settings.calibrationMode = ts.calibrationMode;
    if (ts.handleUnitsX !== undefined) settings.handleUnitsX = ts.handleUnitsX;
    if (ts.handleUnitsY !== undefined) settings.handleUnitsY = ts.handleUnitsY;
    if (ts.panX !== undefined) settings.panX = ts.panX;
    if (ts.panY !== undefined) settings.panY = ts.panY;
    if (ts.zoomScale !== undefined) settings.zoomScale = ts.zoomScale;
    if (ts.rotation !== undefined) settings.rotation = ts.rotation;
    if (ts.seamAllowanceDistance !== undefined) settings.seamAllowanceDistance = ts.seamAllowanceDistance;
    if (ts.seamAllowanceUnit !== undefined) settings.seamAllowanceUnit = ts.seamAllowanceUnit;
    
    // Reset transient states
    settings.activeTool = "select";
    settings.selectedLineIndex = -1;
    settings.selectedPathId = null;
    settings.selectedTextIndex = -1;
    settings.selectedStampIndex = -1;
    settings.dragHandle = null;
    settings.dragVertexIndex = undefined;
    settings.isPanning = false;
  }
}

let saveTimeout: any;
export function saveSettings() {
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    if (state.currentFileName) {
      import("@/lib/storage").then(({ updateFileMetadata }) => {
        updateFileMetadata(state.currentFileName, {
          traceSettings: {
            lines: settings.lines,
            texts: settings.texts,
            stamps: settings.stamps,
            currentTracePoints: settings.currentTracePoints,
            width: settings.width,
            height: settings.height,
            points: settings.points,
            unit: settings.unit,
            calibrationMode: settings.calibrationMode,
            handleUnitsX: settings.handleUnitsX,
            handleUnitsY: settings.handleUnitsY,
            panX: settings.panX,
            panY: settings.panY,
            zoomScale: settings.zoomScale,
            rotation: settings.rotation,
            seamAllowanceDistance: settings.seamAllowanceDistance,
            seamAllowanceUnit: settings.seamAllowanceUnit,
          }
        });
      });
    }
  }, 500);
}