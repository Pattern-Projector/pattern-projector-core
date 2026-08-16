import { state } from "@/state";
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
  selectedLineIndex: number;
  selectedTextIndex: number;
  selectedStampIndex: number;
  dragHandle: "start" | "end" | "control1" | "control2" | "line" | "text" | "stamp" | null;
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
    settings.points.push(getPointInQuad(settings.points, settings.handleUnitsX / tw, settings.handleUnitsY / th));
  }
}