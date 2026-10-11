import { state } from "@/state";
import { updateFileMetadata, getFileById } from "@/lib/storage";
import { parseDistanceToPixels, offsetPath, type EditLine } from "@/lib/math/geometry";
import paper from "paper";

export let paperScope: paper.PaperScope | null = null;
export let activeTracePath: paper.Path | null = null;

export function setPaperScope(scope: paper.PaperScope) {
  paperScope = scope;
}

export function setActiveTracePath(path: paper.Path | null) {
  activeTracePath = path;
}

export function finishActiveTrace() {
  if (activeTracePath) {
    if (activeTracePath.segments.length < 2) {
      activeTracePath.remove();
    }
    activeTracePath = null;
    settings.currentTracePoints = [];
    pushHistory();
  }
}

export function cancelActiveTrace() {
  if (activeTracePath) {
    activeTracePath.remove();
    activeTracePath = null;
    settings.currentTracePoints = [];
    pushHistory();
  }
}

export function deleteLastTracePoint() {
  if (activeTracePath && activeTracePath.segments.length > 0) {
    activeTracePath.removeSegment(activeTracePath.segments.length - 1);
    settings.currentTracePoints.pop();
    if (activeTracePath.segments.length === 0) {
      activeTracePath.remove();
      activeTracePath = null;
    }
    pushHistory();
  }
}

export type GrainlineArrowMode = "none" | "start" | "end" | "both";

export function renderGrainlineContent(
  glGroup: paper.Group,
  startPt: paper.Point,
  endPt: paper.Point,
  arrows: GrainlineArrowMode,
  labelStr: string = "GRAINLINE"
) {
  if (!paperScope) return;
  glGroup.removeChildren();
  glGroup.data = {
    isGrainline: true,
    grainlineArrows: arrows,
    grainlineLabel: labelStr,
    startPt,
    endPt
  };

  const mainLine = new paperScope.Path.Line(startPt, endPt);
  mainLine.strokeColor = new paperScope.Color('black');
  mainLine.strokeWidth = 2;
  mainLine.strokeScaling = false;
  glGroup.addChild(mainLine);

  const dir = endPt.subtract(startPt).normalize();
  const angle = dir.angle;
  const arrowLen = 14;
  const arrowAngle = 25;

  const drawArrowAt = (pos: paper.Point, vector: paper.Point) => {
    const left = vector.rotate(180 - arrowAngle).multiply(arrowLen);
    const right = vector.rotate(180 + arrowAngle).multiply(arrowLen);
    const head = new paperScope.Path([pos.add(left), pos, pos.add(right)]);
    head.strokeColor = new paperScope.Color('black');
    head.strokeWidth = 2;
    head.strokeScaling = false;
    glGroup.addChild(head);
  };

  if (arrows === "end" || arrows === "both") {
    drawArrowAt(endPt, dir);
  }
  if (arrows === "start" || arrows === "both") {
    drawArrowAt(startPt, dir.multiply(-1));
  }

  const mid = startPt.add(endPt).divide(2);
  const label = new paperScope.PointText({
    point: mid.add(dir.rotate(90).multiply(-8)),
    content: labelStr,
    fillColor: new paperScope.Color('black'),
    fontSize: 14,
    fontFamily: 'sans-serif',
    justification: 'center'
  });
  label.rotate(angle, mid);
  glGroup.addChild(label);
}

export let activeGrainlineItem: paper.Group | null = null;

export function setActiveGrainlineItem(gl: paper.Group | null) {
  activeGrainlineItem = gl;
}

export let activeStampItem: paper.Item | null = null;

export function setActiveStampItem(item: paper.Item | null) {
  activeStampItem = item;
}

export function getSelectedStampItem(): paper.Item | null {
  if (activeStampItem && activeStampItem.data?.isStamp) {
    return activeStampItem;
  }
  if (paperScope) {
    for (const item of paperScope.project.selectedItems) {
      let curr: paper.Item | null = item;
      while (curr && !curr.data?.isStamp && curr.parent && curr.parent.className !== 'Layer') {
        curr = curr.parent;
      }
      if (curr && curr.data?.isStamp) {
        return curr;
      }
    }
  }
  return null;
}

export function rotateSelectedStamp(deg: number = 90) {
  const item = getSelectedStampItem();
  if (item) {
    pushHistory();
    item.rotate(deg, item.bounds.center);
    saveSettings();
  }
}

export function getWorkspaceCenter(): paper.Point {
  const w = settings.fabricDimensions.width;
  const l = settings.fabricDimensions.length;
  const wPx = settings.fabricDimensions.unit === "in" ? w * 96 : (w / 2.54) * 96;
  const lPx = settings.fabricDimensions.unit === "in" ? l * 96 : (l / 2.54) * 96;
  return new paperScope!.Point(wPx / 2, lPx / 2);
}

function getItemsToTransform(): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];
  const selectedItems = paperScope.project.selectedItems.filter(
    (item) => item.name !== 'fabricBoundary' && item.layer?.name !== 'Background'
  );

  if (selectedItems.length > 0) {
    const topItems = new Set<paper.Item>();
    for (const item of selectedItems) {
      let curr: paper.Item = item;
      while (curr.parent && curr.parent.className !== 'Layer' && curr.parent.className !== 'Project') {
        curr = curr.parent;
      }
      topItems.add(curr);
    }
    return Array.from(topItems);
  }

  const items: paper.Item[] = [];
  paperScope.project.layers.forEach((layer) => {
    if (layer.name === 'Background') return;
    layer.children.forEach((child) => {
      if (child.name !== 'fabricBoundary') {
        items.push(child);
      }
    });
  });
  return items;
}

export function flipHorizontal() {
  if (!paperScope || !paperScope.project) return;
  const items = getItemsToTransform();
  if (items.length === 0) return;
  pushHistory();
  const center = getWorkspaceCenter();
  items.forEach((item) => {
    item.scale(-1, 1, center);
  });
  saveSettings();
}

export function flipVertical() {
  if (!paperScope || !paperScope.project) return;
  const items = getItemsToTransform();
  if (items.length === 0) return;
  pushHistory();
  const center = getWorkspaceCenter();
  items.forEach((item) => {
    item.scale(1, -1, center);
  });
  saveSettings();
}

export function rotate90() {
  if (!paperScope || !paperScope.project) return;
  const items = getItemsToTransform();
  if (items.length === 0) return;
  pushHistory();
  const center = getWorkspaceCenter();
  items.forEach((item) => {
    item.rotate(90, center);
  });
  saveSettings();
}

export function getSelectedGrainlineInfo(): { length: number; angle: number; unit: string } | null {
  if (!activeGrainlineItem) return null;
  const startPt = activeGrainlineItem.data?.startPt as paper.Point;
  const endPt = activeGrainlineItem.data?.endPt as paper.Point;
  if (!startPt || !endPt) return null;

  const unit = settings.fabricDimensions.unit;
  const ppi = 96;
  const distPx = endPt.getDistance(startPt);
  const length = unit === "cm" ? (distPx / ppi) * 2.54 : distPx / ppi;
  const dir = endPt.subtract(startPt);
  let angle = Math.round(-dir.angle);
  if (angle === -180) angle = 180;
  if (Object.is(angle, -0)) angle = 0;
  return {
    length: Math.round(length * 100) / 100,
    angle,
    unit
  };
}

export function updateSelectedGrainlineLength(lengthVal: number) {
  if (!paperScope || !activeGrainlineItem) return;
  const unit = settings.fabricDimensions.unit;
  const ppi = 96;
  const lengthPx = unit === "cm" ? (lengthVal / 2.54) * ppi : lengthVal * ppi;
  if (lengthPx <= 0) return;

  const startPt = activeGrainlineItem.data.startPt as paper.Point;
  const endPt = activeGrainlineItem.data.endPt as paper.Point;
  if (!startPt || !endPt) return;

  const dir = endPt.subtract(startPt).normalize();
  const newEndPt = startPt.add(dir.multiply(lengthPx));

  pushHistory();
  renderGrainlineContent(
    activeGrainlineItem,
    startPt,
    newEndPt,
    activeGrainlineItem.data.grainlineArrows || "both",
    activeGrainlineItem.data.grainlineLabel || "GRAINLINE"
  );
  saveSettings();
}

export function updateSelectedGrainlineAngle(angleDeg: number) {
  if (!paperScope || !activeGrainlineItem) return;
  const startPt = activeGrainlineItem.data.startPt as paper.Point;
  const endPt = activeGrainlineItem.data.endPt as paper.Point;
  if (!startPt || !endPt) return;

  const dist = endPt.getDistance(startPt);
  const rad = (-angleDeg * Math.PI) / 180;
  const newEndPt = new paperScope.Point(
    startPt.x + dist * Math.cos(rad),
    startPt.y + dist * Math.sin(rad)
  );

  pushHistory();
  renderGrainlineContent(
    activeGrainlineItem,
    startPt,
    newEndPt,
    activeGrainlineItem.data.grainlineArrows || "both",
    activeGrainlineItem.data.grainlineLabel || "GRAINLINE"
  );
  saveSettings();
}

export function updateSelectedGrainlineArrows(arrows: GrainlineArrowMode) {
  if (!paperScope) return;
  let target = activeGrainlineItem && activeGrainlineItem.project ? activeGrainlineItem : null;
  if (!target) {
    const gls = paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline && (i.selected || (i.parent && i.parent.selected))
    }) as paper.Group[];
    target = gls.length > 0 ? gls[0] : (paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline
    })[0] as paper.Group);
  }

  if (target) {
    pushHistory();
    const startPt = target.data.startPt || (target.children[0] as paper.Path)?.firstSegment?.point;
    const endPt = target.data.endPt || (target.children[0] as paper.Path)?.lastSegment?.point;
    if (startPt && endPt) {
      renderGrainlineContent(target, startPt, endPt, arrows, target.data.grainlineLabel || "GRAINLINE");
    }
    saveSettings();
  }
}

export function updateSelectedGrainlineLabel(labelText: string) {
  if (!paperScope) return;
  let target = activeGrainlineItem && activeGrainlineItem.project ? activeGrainlineItem : null;
  if (!target) {
    const gls = paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline && (i.selected || (i.parent && i.parent.selected))
    }) as paper.Group[];
    target = gls.length > 0 ? gls[0] : (paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline
    })[0] as paper.Group);
  }

  if (target) {
    const startPt = target.data.startPt || (target.children[0] as paper.Path)?.firstSegment?.point;
    const endPt = target.data.endPt || (target.children[0] as paper.Path)?.lastSegment?.point;
    if (startPt && endPt) {
      renderGrainlineContent(target, startPt, endPt, target.data.grainlineArrows || "both", labelText);
    }
    saveSettings();
  }
}

export function alignGroupToGrainline(groupId?: string | null) {
  if (!paperScope) return;
  let glGroup = activeGrainlineItem && activeGrainlineItem.project ? activeGrainlineItem : null;
  if (!glGroup) {
    const gls = paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline && (i.selected || (i.parent && i.parent.selected))
    }) as paper.Group[];
    glGroup = gls.length > 0 ? gls[0] : (paperScope.project.getItems({
      match: (i: paper.Item) => !!i.data?.isGrainline
    })[0] as paper.Group);
  }

  if (!glGroup) return;

  const line = glGroup.children.find(c => c.className === 'Path') as paper.Path;
  const startPt = glGroup.data.startPt || line?.firstSegment?.point;
  const endPt = glGroup.data.endPt || line?.lastSegment?.point;
  if (!startPt || !endPt) return;

  const dir = endPt.subtract(startPt);
  const currentAngle = dir.angle;
  // Align to horizontal (0 degrees)
  const targetAngle = 0;
  let delta = targetAngle - currentAngle;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;

  pushHistory();
  const mid = startPt.add(endPt).divide(2);
  let targetPiece: paper.Item | null = null;

  // 1. If glGroup is already inside a pattern group
  let p = glGroup.parent;
  while (p && p.className !== 'Layer') {
    if (p.className === 'Group' && p !== glGroup) {
      targetPiece = p;
    }
    p = p.parent;
  }

  // 2. If glGroup is top-level, find the top-level pattern item containing the grainline
  if (!targetPiece) {
    const layerItems = paperScope.project.activeLayer.children.filter(
      c => c !== glGroup && c.name !== 'fabricBoundary'
    );
    for (const item of layerItems) {
      if (item.bounds.contains(mid) || item.bounds.contains(startPt)) {
        targetPiece = item;
        break;
      }
    }
    if (!targetPiece && layerItems.length > 0) {
      let closestDist = Infinity;
      for (const item of layerItems) {
        const d = item.bounds.center.getDistance(mid);
        if (d < closestDist) {
          closestDist = d;
          targetPiece = item;
        }
      }
    }
  }

  if (targetPiece) {
    targetPiece.rotate(delta, mid);
    glGroup.rotate(delta, mid);
    if (targetPiece.className === 'Group' && glGroup.parent !== targetPiece) {
      targetPiece.addChild(glGroup);
    }
  } else {
    paperScope.project.activeLayer.children.forEach(c => {
      if (c.name !== 'Background') c.rotate(delta, mid);
    });
  }

  glGroup.data.startPt = startPt.rotate(delta, mid);
  glGroup.data.endPt = endPt.rotate(delta, mid);
  saveSettings();
}

export let activeSeamAllowancePath: paper.Path | null = null;
export let selectedSeamSegmentIndex: number = -1;
let seamSegmentHighlightPath: paper.Path | null = null;

export function clearSeamSegmentHighlight() {
  if (seamSegmentHighlightPath) {
    seamSegmentHighlightPath.remove();
    seamSegmentHighlightPath = null;
  }
}

export function highlightSeamSegment(path: paper.Path | null, segIdx: number) {
  clearSeamSegmentHighlight();
  if (!paperScope || !path || segIdx < 0 || !path.curves[segIdx]) return;

  const curve = path.curves[segIdx];
  const p1 = curve.point1;
  const p2 = curve.point2;

  seamSegmentHighlightPath = new paperScope.Path();
  seamSegmentHighlightPath.name = "seamSegmentHighlight";
  seamSegmentHighlightPath.strokeColor = new paperScope.Color("#007aff");
  seamSegmentHighlightPath.strokeWidth = 5;
  seamSegmentHighlightPath.strokeScaling = false;
  seamSegmentHighlightPath.strokeCap = "round";
  seamSegmentHighlightPath.data = { isHelper: true };

  const seg1 = seamSegmentHighlightPath.add(p1);
  if (curve.handle1 && !curve.handle1.isZero()) {
    seg1.handleOut = curve.handle1;
  }
  const seg2 = seamSegmentHighlightPath.add(p2);
  if (curve.handle2 && !curve.handle2.isZero()) {
    seg2.handleIn = curve.handle2;
  }

  if (path.parent && path.parent.className === "Group") {
    path.parent.addChild(seamSegmentHighlightPath);
  } else {
    paperScope.project.activeLayer.addChild(seamSegmentHighlightPath);
  }
}

export function setActiveSeamAllowancePath(p: paper.Path | null, segIdx: number = -1) {
  activeSeamAllowancePath = p;
  selectedSeamSegmentIndex = segIdx;
  if (p && segIdx >= 0) {
    highlightSeamSegment(p, segIdx);
  } else {
    clearSeamSegmentHighlight();
  }
}

export function applySeamAllowanceToPath(targetPath: paper.Path, segmentOverrides?: Record<number, number>): paper.Path | null {
  if (!paperScope || !targetPath) return null;

  let actualPath = targetPath;
  if (targetPath.data?.isSeamAllowance && targetPath.data?.sourcePathId) {
    const src = paperScope.project.getItem({
      match: (i: paper.Item) => i.id === targetPath.data.sourcePathId
    });
    if (src && src.className === 'Path') {
      actualPath = src as paper.Path;
    }
  }

  // Preserve or merge existing segment overrides if not explicitly passed
  const existingOverrides: Record<number, number> = segmentOverrides || actualPath.data?.segmentOverrides || {};

  // Remove existing seam allowance if present
  const existingSAs = paperScope.project.getItems({
    match: (i: paper.Item) => !!i.data?.isSeamAllowance && i.data?.sourcePathId === actualPath.id
  });
  existingSAs.forEach(sa => sa.remove());

  let distStr = (settings.seamAllowanceDistance || "0.5").trim();
  if (!/[a-zA-Z]$/.test(distStr)) {
    distStr += (settings.seamAllowanceUnit || "in");
  }
  const defaultDistPx = parseDistanceToPixels(distStr, settings);

  let isClosed = actualPath.closed;
  if (!isClosed && actualPath.segments.length > 2) {
    if (actualPath.firstSegment.point.getDistance(actualPath.lastSegment.point) < 2) {
      isClosed = true;
    }
  }

  const editLines: EditLine[] = [];
  for (const c of actualPath.curves) {
    if (c.length < 1e-3) continue;

    const p1 = actualPath.localToGlobal(c.point1);
    const p2 = actualPath.localToGlobal(c.point2);
    const l: EditLine = {
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y
    };

    const hasHandle1 = c.handle1 && !c.handle1.isZero() && c.handle1.length > 0.5;
    const hasHandle2 = c.handle2 && !c.handle2.isZero() && c.handle2.length > 0.5;
    if (hasHandle1 || hasHandle2) {
      const h1 = actualPath.localToGlobal(c.point1.add(c.handle1));
      const h2 = actualPath.localToGlobal(c.point2.add(c.handle2));
      l.cx1 = h1.x;
      l.cy1 = h1.y;
      l.cx2 = h2.x;
      l.cy2 = h2.y;
    }
    editLines.push(l);
  }

  if (editLines.length === 0) return null;

  // Build per-segment distance array
  const distancesPx: number[] = editLines.map((_, i) => {
    if (existingOverrides[i] !== undefined) {
      const segVal = existingOverrides[i];
      let sStr = String(segVal).trim();
      if (!/[a-zA-Z]$/.test(sStr)) {
        sStr += (settings.seamAllowanceUnit || "in");
      }
      return parseDistanceToPixels(sStr, settings);
    }
    return defaultDistPx;
  });

  const newEditLines = offsetPath(editLines, distancesPx, isClosed);
  if (!newEditLines || newEditLines.length === 0) return null;

  let targetParent: paper.Item = actualPath.parent || paperScope.project.activeLayer;
  if (targetParent.className === 'CompoundPath' && targetParent.parent) {
    targetParent = targetParent.parent;
  }

  const localPt = (gx: number, gy: number) =>
    targetParent.globalToLocal ? targetParent.globalToLocal(new paperScope!.Point(gx, gy)) : new paperScope!.Point(gx, gy);

  const saPath = new paperScope.Path();
  for (let i = 0; i < newEditLines.length; i++) {
    const l = newEditLines[i];
    const p1 = localPt(l.x1, l.y1);
    const p2 = localPt(l.x2, l.y2);
    if (i === 0) {
      saPath.add(p1);
    }

    const isLast = i === newEditLines.length - 1;
    if (isLast && isClosed) {
      if (l.cx1 !== undefined && l.cx2 !== undefined) {
        const c1 = localPt(l.cx1, l.cy1);
        const c2 = localPt(l.cx2, l.cy2);
        saPath.lastSegment.handleOut = c1.subtract(p1);
        saPath.segments[0].handleIn = c2.subtract(saPath.segments[0].point);
      }
      saPath.closed = true;
    } else {
      if (l.cx1 !== undefined && l.cx2 !== undefined) {
        const c1 = localPt(l.cx1, l.cy1);
        const c2 = localPt(l.cx2, l.cy2);
        saPath.lastSegment.handleOut = c1.subtract(p1);
        const nextSeg = saPath.add(p2);
        nextSeg.handleIn = c2.subtract(p2);
      } else {
        saPath.add(p2);
      }
    }
  }

  if (!isClosed) {
    saPath.closed = false;
  }

  saPath.strokeColor = new paperScope.Color('black');
  saPath.strokeWidth = 2;
  saPath.strokeScaling = false;
  saPath.dashArray = [8, 4];
  saPath.data = { isSeamAllowance: true, sourcePathId: actualPath.id };

  if (targetParent && targetParent !== saPath) {
    targetParent.addChild(saPath);
  }

  actualPath.data = {
    ...(actualPath.data || {}),
    seamAllowancePathId: saPath.id,
    segmentOverrides: existingOverrides
  };

  activeSeamAllowancePath = actualPath;
  return saPath;
}

export function updateSelectedSeamAllowanceSegment(distanceVal: number | string) {
  if (!activeSeamAllowancePath) return;
  const num = typeof distanceVal === "string" ? parseFloat(distanceVal) : distanceVal;
  if (isNaN(num)) return;

  pushHistory();
  const overrides = { ...(activeSeamAllowancePath.data?.segmentOverrides || {}) };
  if (selectedSeamSegmentIndex >= 0) {
    overrides[selectedSeamSegmentIndex] = num;
  } else {
    // If no segment selected, update all segments
    for (let i = 0; i < activeSeamAllowancePath.curves.length; i++) {
      delete overrides[i];
    }
  }
  const currentSeg = selectedSeamSegmentIndex;
  applySeamAllowanceToPath(activeSeamAllowancePath, overrides);
  if (currentSeg >= 0) {
    highlightSeamSegment(activeSeamAllowancePath, currentSeg);
  }
  saveSettings();
}

export function applySeamAllowanceToSelection(): boolean {
  if (!paperScope) return false;
  let targetPath: paper.Path | null = activeSeamAllowancePath;
  if (!targetPath) {
    for (const item of paperScope.project.selectedItems) {
      if (item.className === 'Path' && !item.data?.isGrainline && !item.data?.isNotch) {
        targetPath = item as paper.Path;
        break;
      }
    }
  }
  if (targetPath) {
    pushHistory();
    applySeamAllowanceToPath(targetPath);
    saveSettings();
    return true;
  }
  return false;
}

export function moveSelectionToGroup(groupId: string) {}

export interface EditNotch { t: number; type: 1 | 2 | 3; }
export interface EditLine {
  x1: number; y1: number; x2: number; y2: number;
  cx1?: number; cy1?: number; cx2?: number; cy2?: number;
  notches?: EditNotch[]; isGrainline?: boolean; grainlineArrows?: "start" | "end" | "both";
  grainlineLabel?: string; pathId?: string; isSeamAllowance?: boolean; points?: { x: number; y: number }[];
}
export interface EditText { x: number; y: number; text: string; fontSize: number; rotation: number; }
export interface EditStamp { x: number; y: number; icon: string; size: number; rotation: number; svgData?: string; }
export interface EditFoldLine { x1: number; y1: number; x2: number; y2: number; lineIndex?: number; }
export interface PatternGroup {
  id: string; name: string; visible: boolean; x: number; y: number; rotation: number; scaleX: number; scaleY: number;
  clipSrc?: string; fileData?: File | null; foldLine?: EditFoldLine | null;
  lines: EditLine[]; texts: EditText[]; stamps: EditStamp[];
}

export interface EditSettings {
  zoom: number;
  panX: number;
  panY: number;

  paperJSON?: string;
  activeLayerName?: string;

  activeTool: "select" | "trace" | "notch" | "grainline" | "text" | "stamp" | "seam_allowance";
  selectTarget?: "path" | "segment";
  selectTool?: "pointer" | "lasso" | "box";

  // legacy props for toolbar.ts
  groups: PatternGroup[];
  activeGroupId: string | null;
  selectedLineIndex: number;
  selectedTextIndex: number;
  selectedStampIndex: number;
  selectedNotchIndex: number;
  selectedPathId?: string | null;
  selectedPathIds?: string[];
  selectedLineIndices?: number[];
  isAddingPoint: boolean;
  currentTracePoints: { x: number; y: number }[];
  importedSvgData?: string | null;
  clipboard?: any;
  previewSeamAllowancePathId?: string | null;
  previewSeamAllowanceDistances?: Record<number, number>;
  isSelectingFoldLine?: boolean;
  currentTracePathId?: string;

  currentStampIcon: string;
  stampSize: number;
  stampRotation: number;
  notchType: 1 | 2 | 3;
  grainlineArrows: GrainlineArrowMode;
  currentText: string;
  textFontSize: number;
  textRotation: number;

  seamAllowanceDistance: string;
  seamAllowanceUnit: "in" | "cm";

  fabricDimensions: { width: number; length: number; unit: "in" | "cm" };
}

export const defaultSettings: EditSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  
  activeTool: "select",
  selectTarget: "path",
  selectTool: "pointer",

  groups: [],
  activeGroupId: null,
  selectedLineIndex: -1,
  selectedTextIndex: -1,
  selectedStampIndex: -1,
  selectedNotchIndex: -1,
  isAddingPoint: false,
  currentTracePoints: [],

  currentStampIcon: "svg-buttonhole",
  stampSize: 32,
  stampRotation: 0,
  notchType: 1,
  grainlineArrows: "both",
  currentText: "Label",
  textFontSize: 24,
  textRotation: 0,

  seamAllowanceDistance: "0.5",
  seamAllowanceUnit: "in",

  fabricDimensions: { width: 45, length: 72, unit: "in" },
};

export const settings: EditSettings = JSON.parse(JSON.stringify(defaultSettings));

let historyStack: string[] = [];
let historyIndex = -1;

export function pushHistory() {
  clearSeamSegmentHighlight();
  if (paperScope && paperScope.project) {
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer) settings.activeLayerName = activeLayer.name;
  }
  
  const stateStr = JSON.stringify(settings);
  if (historyIndex >= 0 && historyStack[historyIndex] === stateStr) return;
  historyStack = historyStack.slice(0, historyIndex + 1);
  historyStack.push(stateStr);
  if (historyStack.length > 50) historyStack.shift();
  historyIndex = historyStack.length - 1;
  saveSettings();
}

export function undo(): boolean {
  if (historyIndex > 0) {
    historyIndex--;
    const snapshot = JSON.parse(historyStack[historyIndex]);
    Object.assign(settings, snapshot);
    if (settings.paperJSON && paperScope) {
      paperScope.project.clear();
      paperScope.project.importJSON(settings.paperJSON);
    }
    saveSettings();
    return true;
  }
  return false;
}

export function canUndo(): boolean {
  return historyIndex > 0;
}

export function canRedo(): boolean {
  return historyIndex < historyStack.length - 1;
}

export function redo(): boolean {
  if (historyIndex < historyStack.length - 1) {
    historyIndex++;
    const snapshot = JSON.parse(historyStack[historyIndex]);
    Object.assign(settings, snapshot);
    if (settings.paperJSON && paperScope) {
      paperScope.project.clear();
      paperScope.project.importJSON(settings.paperJSON);
    }
    saveSettings();
    return true;
  }
  return false;
}

export function saveSettings() {
  if (!state.currentFileName) return;
  if (paperScope && paperScope.project) {
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer) settings.activeLayerName = activeLayer.name;
  }
  updateFileMetadata(state.currentFileName, {
    editSettings: JSON.parse(JSON.stringify(settings))
  });
}

export async function loadSettings(fileName: string) {
  console.log("[loadSettings] Loading settings for file:", fileName);
  const file = await getFileById(fileName);
  if (file && file.metadata && file.metadata.editSettings) {
    const editSettings = file.metadata.editSettings;
    const parsed = typeof editSettings === "string" ? JSON.parse(editSettings) : editSettings;
    Object.assign(settings, JSON.parse(JSON.stringify(defaultSettings)));
    Object.assign(settings, parsed);
    if (paperScope && settings.paperJSON) {
      console.log("[loadSettings] Found paperJSON. Clearing project and importing length:", settings.paperJSON.length);
      paperScope.project.clear();
      paperScope.project.importJSON(settings.paperJSON);
      
      // Retroactively fix missing strokes from older saves
      let pathCount = 0;
      let fixedCount = 0;
      paperScope.project.getItems({ match: (i: paper.Item) => true }).forEach((p: paper.Item) => {
        if (p.name !== 'fabricBoundary' && (p.className === 'Path' || p.className === 'CompoundPath' || p.className === 'Shape')) {
          pathCount++;
          if (!p.strokeColor && !p.fillColor) {
            p.strokeColor = new paperScope!.Color('black');
            fixedCount++;
          }
          if (p.strokeColor) {
            p.strokeWidth = 3;
          }
          p.strokeScaling = false;
        }
      });
      console.log(`[loadSettings] Restored project. Total paths: ${pathCount}, Fixed strokes: ${fixedCount}`);

      if (settings.activeLayerName) {
         const layer = paperScope.project.layers.find(l => l.name === settings.activeLayerName);
         if (layer) layer.activate();
      }
    } else {
      console.warn("[loadSettings] Missing paperScope or paperJSON in settings.");
    }
  } else {
    console.log("[loadSettings] No saved editSettings found, using defaults.");
    Object.assign(settings, JSON.parse(JSON.stringify(defaultSettings)));
    if (paperScope) paperScope.project.clear();
  }
  historyStack = [JSON.stringify(settings)];
  historyIndex = 0;
}
