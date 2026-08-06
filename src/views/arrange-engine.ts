import { state } from "@/state";
import { getPDFThumbnail } from "@/lib/file-utils";

export type ArrangeMode = "move" | "lasso" | "grainline";

export interface PatternOverlay {
  id: string;
  name: string;
  fileData: Blob;
  transform: { x: number; y: number; r: number };
}

export interface CutPiece {
  id: string;
  sourceOverlayId: string;
  clipPathPoints: { x: number; y: number }[];
  transform: { x: number; y: number; r: number; scaleX: number; scaleY: number };
  grainline: { x1: number; y1: number; x2: number; y2: number } | null;
  inTray: boolean;
}

export interface ArrangeSettings {
  mode: ArrangeMode;
  selectedOverlayId: string | null;
  selectedPieceId: string | null;
  activeLassoPoints: { x: number; y: number }[];
  activeGrainlinePoints: { x: number; y: number }[];
  dragHandle: string | null;
  panX: number;
  panY: number;
  zoomScale: number;
  isPanning: boolean;
  textDragTarget: SVGElement | null;
  textDragStart: { x: number; y: number } | null;
  textInitialTransformX: number;
  textInitialTransformY: number;
  overlays: PatternOverlay[];
  cutPieces: CutPiece[];
  fabricDimensions: { width: number; length: number; unit: string };
}

export const settings: ArrangeSettings = {
  mode: "move",
  selectedOverlayId: null,
  selectedPieceId: null,
  activeLassoPoints: [],
  activeGrainlinePoints: [],
  dragHandle: null,
  panX: 0,
  panY: 0,
  zoomScale: 1,
  isPanning: false,
  textDragTarget: null,
  textDragStart: null,
  textInitialTransformX: 0,
  textInitialTransformY: 0,
  overlays: [],
  cutPieces: [],
  fabricDimensions: { width: 45, length: 100, unit: "in" }
};

export function finishLasso() {
  if (settings.activeLassoPoints.length < 3 || !settings.selectedOverlayId) {
    settings.activeLassoPoints = [];
    return;
  }
  
  const id = "piece_" + Date.now();
  const overlay = settings.overlays.find(o => o.id === settings.selectedOverlayId);
  
  if (overlay) {
    // Determine bounding box center of lasso points to set initial transform center
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    settings.activeLassoPoints.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    
    // The piece inherits the overlay's position plus the center offset of the bounding box
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    
    settings.cutPieces.push({
      id,
      sourceOverlayId: overlay.id,
      clipPathPoints: [...settings.activeLassoPoints],
      transform: { 
        x: overlay.transform.x, 
        y: overlay.transform.y, 
        r: overlay.transform.r, 
        scaleX: 1, 
        scaleY: 1 
      },
      grainline: null,
      inTray: true // Start in tray
    });
  }
  
  settings.activeLassoPoints = [];
  settings.mode = "move"; // Reset mode after cut
  state.triggerNotify();
}

export function arrangeToGrainline(pieceId: string) {
  const piece = settings.cutPieces.find(p => p.id === pieceId);
  if (!piece || !piece.grainline) return;
  
  // Calculate angle of the grainline
  const dx = piece.grainline.x2 - piece.grainline.x1;
  const dy = piece.grainline.y2 - piece.grainline.y1;
  const currentAngle = Math.atan2(dy, dx) * (180 / Math.PI);
  
  // We want the grainline to be vertical (angle 90 or -90)
  // Let's snap it so it points "up" (-90 deg)
  const targetAngle = -90;
  const diff = targetAngle - currentAngle;
  
  piece.transform.r = (piece.transform.r + diff) % 360;
  state.triggerNotify();
}

export async function addOverlay(file: File) {
  const overlay: PatternOverlay = {
    id: Date.now().toString(),
    name: file.name,
    fileData: file,
    transform: { x: 0, y: 0, r: 0 },
  };
  settings.overlays.push(overlay);
  state.triggerNotify();
}

export function removeOverlay(id: string) {
  settings.overlays = settings.overlays.filter(o => o.id !== id);
  if (settings.selectedOverlayId === id) {
    settings.selectedOverlayId = null;
  }
  state.triggerNotify();
}

export async function getOverlayImage(overlay: PatternOverlay): Promise<string> {
  // Try to render it
  if (overlay.fileData.type.includes("pdf")) {
    return await getPDFThumbnail(overlay.fileData as File);
  } else if (overlay.fileData.type.includes("svg")) {
    return await overlay.fileData.text();
  } else if (overlay.fileData.type.startsWith("image/")) {
    return URL.createObjectURL(overlay.fileData);
  }
  return "";
}
