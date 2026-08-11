import { state } from "@/state";
import { CalibrateSettings } from "@/views/project-engine";
import { getPointInQuad } from "@/lib/canvas-utils";

export interface Point { x: number; y: number; }

export interface TraceLine {
  x1: number; y1: number;
  x2: number; y2: number;
  cx?: number; cy?: number; // Quadratic bezier control point
}

export interface TraceSettings extends CalibrateSettings {
  lines: TraceLine[];
  isTracing: boolean;
  currentTracePoints: Point[];
  selectedLineIndex: number;
  dragHandle: "start" | "end" | "control" | null;
  panX: number;
  panY: number;
  zoomScale: number;
  isPanning: boolean;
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
  isTracing: false,
  currentTracePoints: [],
  selectedLineIndex: -1,
  dragHandle: null,
  panX: 0,
  panY: 0,
  zoomScale: 1,
  isPanning: false,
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
  }

  // Fallback for PDFs or non-blob data using the generated thumbnail
  if (state.thumbnail) {
    cachedImageUrl = `data:image/svg+xml;utf8,${encodeURIComponent(state.thumbnail)}`;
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
    settings.points.push(getPointInQuad(settings.points, settings.handleUnitsX / tw, settings.handleUnitsY / th));
  }
}