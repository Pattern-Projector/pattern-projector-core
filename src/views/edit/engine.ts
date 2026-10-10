
import { state } from "@/state";
import { updateFileMetadata, getAllRecentFiles, getFileById } from "@/lib/storage";

export interface EditNotch {
  t: number;
  type: 1 | 2 | 3;
}

export interface EditLine {
  x1: number; y1: number;
  x2: number; y2: number;
  cx1?: number; cy1?: number;
  cx2?: number; cy2?: number;
  notches?: EditNotch[];
  isGrainline?: boolean;
  grainlineArrows?: "start" | "end" | "both";
  grainlineLabel?: string;
  pathId?: string;
  isSeamAllowance?: boolean;
  points?: { x: number; y: number }[]; // For legacy compatibility with simple paths
}

export interface EditText {
  x: number; y: number;
  text: string;
  fontSize: number;
  rotation: number;
}

export interface EditStamp {
  x: number; y: number;
  icon: string;
  size: number;
  rotation: number;
  svgData?: string;
}

export interface EditFoldLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lineIndex?: number;
}

export interface PatternGroup {
  id: string;
  name: string;
  visible: boolean;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  clipSrc?: string;
  fileData?: File | null;
  foldLine?: EditFoldLine | null;
  lines: EditLine[];
  texts: EditText[];
  stamps: EditStamp[];
}

export interface EditSettings {
  // Canvas viewport
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;

  // Draw tools & pieces
  

  currentStampIcon: string;
  stampSize: number;
  stampRotation: number;
  importedSvgData: string;
  selectedStampIndex: number;
  selectedTextIndex: number;
  selectedNotchIndex: number;
  textRotation: number;

  activeTool: "select" | "trace" | "notch" | "grainline" | "text" | "stamp" | "seam_allowance";



  isAddingPoint?: boolean;
  isSelectingFoldLine?: boolean;
  notchType: 1 | 2 | 3;
  grainlineArrows: "start" | "end" | "both";
  currentText: string;
  textFontSize: number;
  currentTracePoints: any[];
  currentTraceHover?: any | null;
  currentTracePathId?: string;
  currentGrainlineStart?: any | null;
  currentGrainlineHover?: any | null;
  selectedLineIndex: number;
  selectedPathId?: string | null;
  selectedLineIndices?: number[];
  selectedPathIds?: string[];
  selectTarget?: "path" | "segment";
  selectTool?: "pointer" | "lasso" | "box";
  selectionPath?: {x: number, y: number}[];
  dragHandle: "start" | "end" | "control1" | "control2" | "line" | "path" | "vertex" | "text" | "stamp" | "piece" | null;
  dragVertexIndex?: number;
  seamAllowanceDistance: string;
  seamAllowanceUnit: "in" | "cm";
  previewSeamAllowancePathId?: string | null;
  previewSeamAllowanceDistances?: Record<number, number>;  // Layout mode
  fabricDimensions: { width: number; length: number; unit: "in" | "cm" };
  groups: PatternGroup[];
  activeGroupId: string;
}

export const defaultSettings: EditSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
 

  

currentStampIcon: "svg-buttonhole",
  stampSize: 32,
  stampRotation: 0,
  importedSvgData: "",
  selectedStampIndex: -1,
  selectedTextIndex: -1,
  selectedNotchIndex: -1,
  textRotation: 0,

  activeTool: "select",



  isAddingPoint: false,
  isSelectingFoldLine: false,
  notchType: 1,
  grainlineArrows: "both",
  currentText: "Label",
  textFontSize: 24,
  currentTracePoints: [],
  selectedLineIndex: -1,
  selectedLineIndices: [],
  selectedPathIds: [],
  selectTarget: "path",
  selectTool: "pointer",
  selectionPath: [],
  dragHandle: null,
  seamAllowanceDistance: "0.5",
  seamAllowanceUnit: "in",
  previewSeamAllowancePathId: null,
  previewSeamAllowanceDistances: {},


  fabricDimensions: { width: 45, length: 72, unit: "in" },
  groups: [],
  activeGroupId: "main",
};

export const settings: EditSettings = JSON.parse(JSON.stringify(defaultSettings));

const historyStack: string[] = [];
let historyIndex = -1;
const MAX_HISTORY = 30;

export function pushHistory() {
  const snapshot = JSON.stringify({
    groups: settings.groups,
    currentTracePoints: settings.currentTracePoints,
    currentTracePathId: settings.currentTracePathId,
    fabricDimensions: settings.fabricDimensions,
    activeGroupId: settings.activeGroupId,
  });

  if (historyIndex >= 0 && historyStack[historyIndex] === snapshot) return;

  historyStack.splice(historyIndex + 1);
  historyStack.push(snapshot);
  if (historyStack.length > MAX_HISTORY) {
    historyStack.shift();
  } else {
    historyIndex++;
  }
}

export function canUndo(): boolean {
  return historyIndex > 0;
}

export function canRedo(): boolean {
  return historyIndex < historyStack.length - 1;
}

export function undo(): boolean {
  if (!canUndo()) return false;
  historyIndex--;
  const snapshot = JSON.parse(historyStack[historyIndex]);
  Object.assign(settings, snapshot);
  saveSettings();
  return true;
}

export function redo(): boolean {
  if (!canRedo()) return false;
  historyIndex++;
  const snapshot = JSON.parse(historyStack[historyIndex]);
  Object.assign(settings, snapshot);
  saveSettings();
  return true;
}

let saveTimeout: any;
export function saveSettings() {
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    if (state.currentFileName) {
      updateFileMetadata(state.currentFileName, {
        editSettings: JSON.parse(JSON.stringify(settings)),
      });
    }
  }, 500);
}

export async function loadSettings(fileName: string): Promise<void> {
  const recents = await getAllRecentFiles();
  const match = recents.find((f) => f.name === fileName);
  if (match) {
    const full = await getFileById(match.id);
    if (full?.metadata) {
      if (full.metadata.editSettings) {
        Object.assign(settings, full.metadata.editSettings);
        
        // Sanitize corrupted data from previous bugs
        if (!isFinite(settings.zoom) || settings.zoom === null || settings.zoom === 0) settings.zoom = 1;
        if (!isFinite(settings.panX) || settings.panX === null) settings.panX = 0;
        if (!isFinite(settings.panY) || settings.panY === null) settings.panY = 0;
        
        if (Array.isArray(settings.groups)) {
          settings.groups.forEach(g => {
            if (g.x === undefined || g.x === null || !isFinite(g.x)) g.x = 0;
            if (g.y === undefined || g.y === null || !isFinite(g.y)) g.y = 0;
            
            if (Array.isArray(g.lines)) {
              g.lines = g.lines.filter(l => l.x1 !== null && l.y1 !== null && l.x2 !== null && l.y2 !== null);
              g.lines.forEach(l => {
                if (l.cx1 === null) delete (l as any).cx1;
                if (l.cy1 === null) delete (l as any).cy1;
                if (l.cx2 === null) delete (l as any).cx2;
                if (l.cy2 === null) delete (l as any).cy2;
              });
            }
            if (Array.isArray(g.texts)) {
              g.texts = g.texts.filter(t => t.x !== null && t.y !== null);
            }
            if (Array.isArray(g.stamps)) {
              g.stamps = g.stamps.filter(s => s.x !== null && s.y !== null);
            }
          });
        }
      }
    }
  }
  historyStack.length = 0;
  historyIndex = -1;
  pushHistory();
}


export async function addGroup(file: File) {
  const text = await file.text();
  settings.groups.push({
    lines: [], texts: [], stamps: [],
    id: "o_" + Date.now(),
    name: file.name,
    visible: true,
    x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
    clipSrc: text
  });
  pushHistory();
}
export function removeGroup(id: string) { settings.groups = settings.groups.filter(o => o.id !== id); pushHistory(); }
export function reorderGroup(from: number, to: number) { const [moved] = settings.groups.splice(from, 1); settings.groups.splice(to, 0, moved); pushHistory(); }
export function toggleGroupVisibility(id: string) { const o = settings.groups.find(x => x.id === id); if (o) o.visible = !o.visible; pushHistory(); }
export function addEmptyGroup(opts: any) { settings.groups.push({ lines: [], texts: [], stamps: [], id: "o_"+Date.now(), name: opts?.name || "New Group", visible: true, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }); pushHistory(); }
export async function getOverlayImage(overlay: any): Promise<string> { return overlay.clipSrc || ""; }

export function getActiveGroup(): PatternGroup | undefined {
  return settings.groups.find(g => g.id === settings.activeGroupId) || settings.groups[0];
}

export function generatePathId(): string {
  return `path_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

export function getGroupFoldLine(group: PatternGroup): EditFoldLine | null {
  if (!group.foldLine) return null;
  if (
    group.foldLine.lineIndex !== undefined &&
    group.foldLine.lineIndex >= 0 &&
    group.foldLine.lineIndex < group.lines.length
  ) {
    const l = group.lines[group.foldLine.lineIndex];
    return { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, lineIndex: group.foldLine.lineIndex };
  }
  return group.foldLine;
}

export function setGroupFoldLine(groupId: string, foldLine: EditFoldLine | null) {
  const group = settings.groups.find((p) => p.id === groupId);
  if (!group) return;
  pushHistory();
  group.foldLine = foldLine;
  saveSettings();
}

export function moveSelectionToGroup(
  targetGroupId: string | "new"
): PatternGroup | null {
  const activeGroup = getActiveGroup();
  if (!activeGroup) return null;

  pushHistory();

  let linesToMove: EditLine[] = [];
  
  if (settings.selectedPathIds && settings.selectedPathIds.length > 0) {
    linesToMove = activeGroup.lines.filter((l) => l.pathId && settings.selectedPathIds!.includes(l.pathId));
    activeGroup.lines = activeGroup.lines.filter((l) => !l.pathId || !settings.selectedPathIds!.includes(l.pathId));
  } else if (settings.selectedPathId) {
    linesToMove = activeGroup.lines.filter((l) => l.pathId === settings.selectedPathId);
    activeGroup.lines = activeGroup.lines.filter((l) => l.pathId !== settings.selectedPathId);
  } else if (settings.selectedLineIndices && settings.selectedLineIndices.length > 0) {
    // Sort indices descending to avoid shifting issues when splicing
    const sortedIndices = [...settings.selectedLineIndices].sort((a, b) => b - a);
    for (const idx of sortedIndices) {
      if (idx >= 0 && idx < activeGroup.lines.length) {
        linesToMove.unshift(...activeGroup.lines.splice(idx, 1));
      }
    }
  } else if (settings.selectedLineIndex >= 0 && settings.selectedLineIndex < activeGroup.lines.length) {
    linesToMove = activeGroup.lines.splice(settings.selectedLineIndex, 1);
  }

  if (linesToMove.length === 0) return null;

  let targetGroup: PatternGroup | undefined;
  if (targetGroupId === "new") {
    const nextNum = settings.groups.length + 1;
    targetGroup = {
      id: "group_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
      name: `Group ${nextNum}`,
      visible: true,
      x: activeGroup.x, 
      y: activeGroup.y, 
      rotation: activeGroup.rotation, 
      scaleX: activeGroup.scaleX, 
      scaleY: activeGroup.scaleY,
      lines: linesToMove,
      texts: [],
      stamps: [],
    };
    settings.groups.push(targetGroup);
  } else {
    targetGroup = settings.groups.find((p) => p.id === targetGroupId);
    if (targetGroup) {
      targetGroup.lines.push(...linesToMove);
    }
  }

  if (targetGroup) {
    settings.activeGroupId = targetGroup.id;
    settings.selectedLineIndex = -1;
    settings.selectedLineIndices = [];
    settings.selectedPathId = null;
    settings.selectedPathIds = [];
    settings.selectedTextIndex = -1;
    settings.selectedStampIndex = -1;
  }

  saveSettings();
  return targetGroup || null;
}

export function alignGroupToGrainline(groupId: string, targetAngle: number = -90) {
  const group = settings.groups.find((p) => p.id === groupId);
  if (!group) return;
  const grainline = group.lines.find((l) => l.isGrainline);
  if (!grainline) return;
  pushHistory();
  const dx = grainline.x2 - grainline.x1;
  const dy = grainline.y2 - grainline.y1;
  const currentAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const diff = targetAngle - currentAngle;
  group.rotation = (group.rotation + diff) % 360;
  saveSettings();
}

