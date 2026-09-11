import { state } from "@/state";
import { CalibrateSettings } from "@/views/project-engine";
import { getPointInQuad } from "@/lib/canvas-utils";
import { mirrorPieceElements, rotatePieceElements, movePieceElements } from "./trace-math";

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
  grainlineLabel?: string;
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

export interface TraceFoldLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lineIndex?: number;
}

export interface TracePiece {
  id: string;
  name: string;
  visible: boolean;
  lines: TraceLine[];
  texts: TraceText[];
  stamps: TraceStamp[];
  foldLine?: TraceFoldLine | null;
}

export interface TraceSettings extends CalibrateSettings {
  setupWidth?: number;
  setupHeight?: number;
  pieces: TracePiece[];
  activePieceId: string | null;
  isSelectingFoldLine?: boolean;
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
  currentGrainlineStart?: Point | null;
  currentGrainlineHover?: Point | null;
  selectedLineIndex: number;
  selectedPathId?: string | null;
  selectedTextIndex: number;
  selectedStampIndex: number;
  dragHandle: "start" | "end" | "control1" | "control2" | "line" | "path" | "vertex" | "text" | "stamp" | "piece" | null;
  dragVertexIndex?: number;
  panX: number;
  panY: number;
  zoomScale: number;
  isPanning: boolean;
  rotation: number;
  isAddingPoint?: boolean;
}

const defaultPiece: TracePiece = {
  id: "piece_1",
  name: "Piece 1",
  visible: true,
  lines: [],
  texts: [],
  stamps: [],
};

/** Initial state for the tracing engine */
export const settings: TraceSettings = {
  points: [],
  width: 24,
  height: 16,
  unit: "in",
  calibrationMode: "custom_grid",
  handleUnitsX: 2,
  handleUnitsY: 2,
  pieces: [defaultPiece],
  activePieceId: "piece_1",
  get lines(): TraceLine[] {
    return getActivePiece().lines;
  },
  set lines(val: TraceLine[]) {
    getActivePiece().lines = val;
  },
  get texts(): TraceText[] {
    return getActivePiece().texts;
  },
  set texts(val: TraceText[]) {
    getActivePiece().texts = val;
  },
  get stamps(): TraceStamp[] {
    return getActivePiece().stamps;
  },
  set stamps(val: TraceStamp[]) {
    getActivePiece().stamps = val;
  },
  activeTool: "select",
  notchType: 1,
  grainlineArrows: "end",
  currentText: "Label",
  textFontSize: 72,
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
  settings.setupWidth = canvasWidth;
  settings.setupHeight = canvasHeight;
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

export function ensureActivePiece(): TracePiece {
  if (!settings.pieces || !Array.isArray(settings.pieces) || settings.pieces.length === 0) {
    const piece: TracePiece = {
      id: "piece_" + Date.now(),
      name: "Piece 1",
      visible: true,
      lines: [],
      texts: [],
      stamps: [],
    };
    settings.pieces = [piece];
    settings.activePieceId = piece.id;
    return piece;
  }
  let active = settings.pieces.find((p) => p.id === settings.activePieceId);
  if (!active) {
    active = settings.pieces[0];
    settings.activePieceId = active.id;
  }
  return active;
}

export function getActivePiece(): TracePiece {
  return ensureActivePiece();
}

export function setActivePiece(pieceId: string) {
  if (settings.activePieceId !== pieceId) {
    settings.activePieceId = pieceId;
    settings.selectedLineIndex = -1;
    settings.selectedPathId = null;
    settings.selectedTextIndex = -1;
    settings.selectedStampIndex = -1;
    saveSettings();
  }
}

export function addPiece(name?: string): TracePiece {
  recordSnapshot();
  const nextNum = settings.pieces.length + 1;
  const piece: TracePiece = {
    id: "piece_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
    name: name || `Piece ${nextNum}`,
    visible: true,
    lines: [],
    texts: [],
    stamps: [],
  };
  settings.pieces.push(piece);
  settings.activePieceId = piece.id;
  settings.selectedLineIndex = -1;
  settings.selectedPathId = null;
  settings.selectedTextIndex = -1;
  settings.selectedStampIndex = -1;
  saveSettings();
  return piece;
}

export function movePathToPiece(
  pathIdOrNull: string | null | undefined,
  targetPieceId: string | "new",
  fallbackLineIndex: number = -1
): TracePiece | null {
  const activePiece = getActivePiece();
  if (!activePiece) return null;

  recordSnapshot();

  let linesToMove: TraceLine[] = [];
  let pathId = pathIdOrNull;

  if (pathId) {
    linesToMove = activePiece.lines.filter((l) => l.pathId === pathId);
    activePiece.lines = activePiece.lines.filter((l) => l.pathId !== pathId);
  } else if (fallbackLineIndex >= 0 && fallbackLineIndex < activePiece.lines.length) {
    linesToMove = activePiece.lines.splice(fallbackLineIndex, 1);
  } else if (settings.selectedLineIndex >= 0 && settings.selectedLineIndex < activePiece.lines.length) {
    const l = activePiece.lines[settings.selectedLineIndex];
    if (l.pathId) {
      pathId = l.pathId;
      linesToMove = activePiece.lines.filter((line) => line.pathId === pathId);
      activePiece.lines = activePiece.lines.filter((line) => line.pathId !== pathId);
    } else {
      linesToMove = activePiece.lines.splice(settings.selectedLineIndex, 1);
    }
  }

  if (linesToMove.length === 0) return null;

  let targetPiece: TracePiece | undefined;
  if (targetPieceId === "new") {
    const nextNum = settings.pieces.length + 1;
    targetPiece = {
      id: "piece_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
      name: `Piece ${nextNum}`,
      visible: true,
      lines: linesToMove,
      texts: [],
      stamps: [],
    };
    settings.pieces.push(targetPiece);
  } else {
    targetPiece = settings.pieces.find((p) => p.id === targetPieceId);
    if (targetPiece) {
      targetPiece.lines.push(...linesToMove);
    }
  }

  if (targetPiece) {
    settings.activePieceId = targetPiece.id;
    settings.selectedLineIndex = targetPiece.lines.length - 1;
    settings.selectedPathId = pathId || null;
    settings.selectedTextIndex = -1;
    settings.selectedStampIndex = -1;
  }

  saveSettings();
  return targetPiece || null;
}

export function removePiece(pieceId: string) {
  if (settings.pieces.length <= 1) {
    recordSnapshot();
    const p = settings.pieces[0];
    p.lines = [];
    p.texts = [];
    p.stamps = [];
    settings.selectedLineIndex = -1;
    settings.selectedPathId = null;
    settings.selectedTextIndex = -1;
    settings.selectedStampIndex = -1;
    saveSettings();
    return;
  }
  recordSnapshot();
  const idx = settings.pieces.findIndex((p) => p.id === pieceId);
  if (idx >= 0) {
    settings.pieces.splice(idx, 1);
    if (settings.activePieceId === pieceId) {
      const nextActive = settings.pieces[Math.min(idx, settings.pieces.length - 1)];
      settings.activePieceId = nextActive.id;
    }
  }
  settings.selectedLineIndex = -1;
  settings.selectedPathId = null;
  settings.selectedTextIndex = -1;
  settings.selectedStampIndex = -1;
  saveSettings();
}

export function duplicatePiece(pieceId: string, mirror: boolean = false): TracePiece | null {
  const original = settings.pieces.find((p) => p.id === pieceId);
  if (!original) return null;
  recordSnapshot();
  const newPiece: TracePiece = structuredClone(original);
  newPiece.id = "piece_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
  newPiece.name = `${original.name} (${mirror ? "Mirrored" : "Copy"})`;

  if (mirror) {
    mirrorPieceElements(newPiece, "horizontal");
  }
  settings.pieces.push(newPiece);
  settings.activePieceId = newPiece.id;
  settings.selectedLineIndex = -1;
  settings.selectedPathId = null;
  settings.selectedTextIndex = -1;
  settings.selectedStampIndex = -1;
  saveSettings();
  return newPiece;
}

export function mirrorPiece(pieceId: string, axis: "horizontal" | "vertical" = "horizontal") {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  recordSnapshot();
  mirrorPieceElements(piece, axis);
  saveSettings();
}

export function movePiece(pieceId: string, dx: number, dy: number) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  movePieceElements(piece, dx, dy);
  saveSettings();
}

export function getPieceFoldLine(piece: TracePiece): TraceFoldLine | null {
  if (!piece.foldLine) return null;
  if (
    piece.foldLine.lineIndex !== undefined &&
    piece.foldLine.lineIndex >= 0 &&
    piece.foldLine.lineIndex < piece.lines.length
  ) {
    const l = piece.lines[piece.foldLine.lineIndex];
    return { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, lineIndex: piece.foldLine.lineIndex };
  }
  return piece.foldLine;
}

export function setPieceFoldLine(pieceId: string, foldLine: TraceFoldLine | null) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  recordSnapshot();
  piece.foldLine = foldLine;
  saveSettings();
}

export function togglePieceUnfold(pieceId: string) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  if (piece.foldLine) {
    recordSnapshot();
    piece.foldLine = null;
    saveSettings();
  } else {
    settings.activePieceId = pieceId;
    settings.isSelectingFoldLine = true;
    saveSettings();
  }
}

export function rotatePiece(pieceId: string, degrees: number = 90) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  recordSnapshot();
  rotatePieceElements(piece, degrees);
  saveSettings();
}

export function alignPieceToGrainline(pieceId: string, targetAngle: number = -90) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (!piece) return;
  const grainline = piece.lines.find((l) => l.isGrainline);
  if (!grainline) return;
  recordSnapshot();
  const dx = grainline.x2 - grainline.x1;
  const dy = grainline.y2 - grainline.y1;
  const currentAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const diff = targetAngle - currentAngle;
  rotatePieceElements(piece, diff);
  saveSettings();
}

export function reorderPiece(fromIndex: number, toIndex: number) {
  if (fromIndex === toIndex) return;
  if (fromIndex < 0 || fromIndex >= settings.pieces.length) return;
  if (toIndex < 0 || toIndex >= settings.pieces.length) return;
  recordSnapshot();
  const [moved] = settings.pieces.splice(fromIndex, 1);
  settings.pieces.splice(toIndex, 0, moved);
  saveSettings();
}

export function togglePieceVisibility(pieceId: string) {
  const piece = settings.pieces.find((p) => p.id === pieceId);
  if (piece) {
    recordSnapshot();
    piece.visible = !piece.visible;
    saveSettings();
  }
}

export interface TraceHistorySnapshot {
  pieces: TracePiece[];
  activePieceId: string | null;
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
    pieces: settings.pieces,
    activePieceId: settings.activePieceId,
    points: settings.points,
    width: settings.width,
    height: settings.height,
    unit: settings.unit,
    rotation: settings.rotation,
  });
}

export function applySnapshot(snapshot: TraceHistorySnapshot) {
  if ((snapshot as any).pieces) {
    settings.pieces = structuredClone((snapshot as any).pieces);
    settings.activePieceId = (snapshot as any).activePieceId || (settings.pieces[0]?.id ?? null);
  } else if ((snapshot as any).lines) {
    // Legacy snapshot migration
    settings.pieces = [
      {
        id: "piece_1",
        name: "Piece 1",
        visible: true,
        lines: structuredClone((snapshot as any).lines || []),
        texts: structuredClone((snapshot as any).texts || []),
        stamps: structuredClone((snapshot as any).stamps || []),
      },
    ];
    settings.activePieceId = "piece_1";
  }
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
  settings.pieces = [
    {
      id: "piece_1",
      name: "Piece 1",
      visible: true,
      lines: [],
      texts: [],
      stamps: [],
    },
  ];
  settings.activePieceId = "piece_1";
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
  settings.textFontSize = 72;

  const { getAllRecentFiles } = await import("@/lib/storage");
  const files = await getAllRecentFiles();
  const file = files.find((f) => f.name === fileName);
  if (file && file.metadata && (file.metadata as any).traceSettings) {
    const ts = (file.metadata as any).traceSettings;
    if (ts.pieces && Array.isArray(ts.pieces) && ts.pieces.length > 0) {
      settings.pieces = ts.pieces;
      settings.activePieceId = ts.activePieceId || settings.pieces[0].id;
    } else {
      settings.pieces = [
        {
          id: "piece_1",
          name: "Piece 1",
          visible: true,
          lines: ts.lines ?? [],
          texts: ts.texts ?? [],
          stamps: ts.stamps ?? [],
        },
      ];
      settings.activePieceId = "piece_1";
    }
    settings.currentTracePoints = ts.currentTracePoints ?? [];

    // Also load the calibration state if present
    if (ts.width !== undefined) settings.width = ts.width;
    if (ts.height !== undefined) settings.height = ts.height;
    if (ts.points !== undefined) settings.points = ts.points;
    if (ts.setupWidth !== undefined) settings.setupWidth = ts.setupWidth;
    if (ts.setupHeight !== undefined) settings.setupHeight = ts.setupHeight;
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
            pieces: settings.pieces,
            activePieceId: settings.activePieceId,
            lines: settings.lines,
            texts: settings.texts,
            stamps: settings.stamps,
            currentTracePoints: settings.currentTracePoints,
            width: settings.width,
            height: settings.height,
            points: settings.points,
            setupWidth: settings.setupWidth,
            setupHeight: settings.setupHeight,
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
          },
        });
      });
    }
  }, 500);
}