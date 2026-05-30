import { state } from "@/state";

export interface Point { x: number; y: number; }

export interface TraceSettings {
  corners: Point[];
  realWidth: number;
  realHeight: number;
}

/** Initial state for the tracing engine */
export const settings: TraceSettings = {
  corners: [
    { x: 100, y: 100 },
    { x: 400, y: 100 },
    { x: 400, y: 400 },
    { x: 100, y: 400 }
  ],
  realWidth: 400,
  realHeight: 400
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
  const tw = settings.realWidth || 400;
  const th = settings.realHeight || 400;
  const scale = Math.min((canvasWidth * 0.8) / tw, (canvasHeight * 0.8) / th);
  const w = tw * scale;
  const h = th * scale;
  const ox = (canvasWidth - w) / 2, oy = (canvasHeight - h) / 2;
  settings.corners = [
    { x: ox, y: oy }, 
    { x: ox + w, y: oy }, 
    { x: ox + w, y: oy + h }, 
    { x: ox, y: oy + h }
  ];
}