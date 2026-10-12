import { state } from "@/state";
import { updateFileMetadata, getFileById, getAllRecentFiles } from "@/lib/storage";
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

// Light mode --primary-ink / --color-purple from src/style.css for white canvas pattern contrast
export const EDIT_ANNOTATION_COLOR = '#7e22ce';

export let traceNodeGroup: paper.Group | null = null;

export function updateTraceNodeMarkers() {
  if (traceNodeGroup) {
    traceNodeGroup.remove();
    traceNodeGroup = null;
  }
  if (!paperScope || !activeTracePath || activeTracePath.segments.length === 0) return;

  traceNodeGroup = new paperScope.Group();
  traceNodeGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;
  activeTracePath.segments.forEach((seg, index) => {
    const isFirst = index === 0;
    const r = (isFirst ? 2 : 1.5) / zoom;
    const circle = new paperScope!.Path.Circle({
      center: seg.point,
      radius: r,
      fillColor: isFirst ? new paperScope!.Color(EDIT_ANNOTATION_COLOR) : new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color(EDIT_ANNOTATION_COLOR),
      strokeWidth: 1 / zoom,
      strokeScaling: false,
    });
    circle.data = { isHelper: true };
    traceNodeGroup!.addChild(circle);
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(traceNodeGroup);
  }
  traceNodeGroup.bringToFront();
}

export function clearTraceNodeMarkers() {
  if (traceNodeGroup) {
    traceNodeGroup.remove();
    traceNodeGroup = null;
  }
}

export let pathHandlesGroup: paper.Group | null = null;
export let selectedPathForHandles: paper.Path | null = null;

export function clearPathHandles() {
  if (pathHandlesGroup) {
    pathHandlesGroup.remove();
    pathHandlesGroup = null;
  }
  selectedPathForHandles = null;
}

export function updatePathHandles(targetPath?: paper.Path | null) {
  clearPathHandles();
  if (!paperScope || !paperScope.project) return;

  let path = targetPath;
  if (!path) {
    const selected = paperScope.project.selectedItems.filter(
      item => item.className === 'Path' && item.name !== 'fabricBoundary' && !item.data?.isHelper
    );
    if (selected.length === 1) {
      path = selected[0] as paper.Path;
    }
  }

  if (!path || path.className !== 'Path' || path.segments.length === 0 || isLayerLocked(path.layer)) return;
  selectedPathForHandles = path;

  pathHandlesGroup = new paperScope.Group();
  pathHandlesGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;

  // 1. Control handles and dashed lines for curved segments
  path.curves.forEach((curve) => {
    const seg1 = curve.segment1;
    const seg2 = curve.segment2;

    if (!seg1.handleOut.isZero()) {
      const c1 = seg1.point.add(seg1.handleOut);
      const line1 = new paperScope!.Path.Line(seg1.point, c1);
      line1.strokeColor = new paperScope!.Color('#2563eb');
      line1.strokeWidth = 1 / zoom;
      line1.dashArray = [3 / zoom, 3 / zoom];
      line1.strokeScaling = false;
      line1.data = { isHelper: true };
      pathHandlesGroup!.addChild(line1);

      const h1Circle = new paperScope!.Path.Circle({
        center: c1,
        radius: 6 / zoom,
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color('#2563eb'),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      h1Circle.data = { isHandle: true, handleType: "control1", segment: seg1, curve, path };
      pathHandlesGroup!.addChild(h1Circle);
    }

    if (!seg2.handleIn.isZero()) {
      const c2 = seg2.point.add(seg2.handleIn);
      const line2 = new paperScope!.Path.Line(seg2.point, c2);
      line2.strokeColor = new paperScope!.Color('#2563eb');
      line2.strokeWidth = 1 / zoom;
      line2.dashArray = [3 / zoom, 3 / zoom];
      line2.strokeScaling = false;
      line2.data = { isHelper: true };
      pathHandlesGroup!.addChild(line2);

      const h2Circle = new paperScope!.Path.Circle({
        center: c2,
        radius: 6 / zoom,
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color('#2563eb'),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      h2Circle.data = { isHandle: true, handleType: "control2", segment: seg2, curve, path };
      pathHandlesGroup!.addChild(h2Circle);
    }
  });

  // 2. Vertex handles at segment points
  path.segments.forEach((seg) => {
    const vCircle = new paperScope!.Path.Circle({
      center: seg.point,
      radius: 6 / zoom,
      fillColor: new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color('#2563eb'),
      strokeWidth: 2 / zoom,
      strokeScaling: false,
    });
    vCircle.data = { isHandle: true, handleType: "vertex", segment: seg, path };
    pathHandlesGroup!.addChild(vCircle);
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(pathHandlesGroup);
  }
  pathHandlesGroup.bringToFront();
}

export function finishActiveTrace() {
  clearTraceNodeMarkers();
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
  clearTraceNodeMarkers();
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
      clearTraceNodeMarkers();
    } else {
      updateTraceNodeMarkers();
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
  mainLine.strokeColor = new paperScope.Color(EDIT_ANNOTATION_COLOR);
  mainLine.strokeWidth = 1;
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
    head.strokeColor = new paperScope.Color(EDIT_ANNOTATION_COLOR);
    head.strokeWidth = 1;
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
    fillColor: new paperScope.Color(EDIT_ANNOTATION_COLOR),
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

export function getActiveLayer(): paper.Layer | null {
  if (!paperScope || !paperScope.project) return null;
  if (settings.activeLayerName) {
    const match = paperScope.project.layers.find(l => l.name === settings.activeLayerName);
    if (match && match.name !== 'Background') return match;
  }
  const active = paperScope.project.activeLayer;
  if (active && active.name !== 'Background') return active;
  return paperScope.project.layers.find(l => l.name !== 'Background') || null;
}

export function isLayerLocked(layer: paper.Layer | null | undefined): boolean {
  if (!layer) return false;
  return !!layer.locked || (settings.lockedLayerNames?.includes(layer.name) ?? false);
}

export function setLayerLocked(layer: paper.Layer, locked: boolean) {
  pushHistory();
  layer.locked = locked;
  if (!settings.lockedLayerNames) {
    settings.lockedLayerNames = [];
  }
  if (locked) {
    if (!settings.lockedLayerNames.includes(layer.name)) {
      settings.lockedLayerNames.push(layer.name);
    }
    for (const item of layer.children) {
      item.selected = false;
    }
    clearPathHandles();
    if (activeGrainlineItem && activeGrainlineItem.layer === layer) {
      setActiveGrainlineItem(null);
    }
    if (activeStampItem && activeStampItem.layer === layer) {
      setActiveStampItem(null);
    }
    if (activeSeamAllowancePath && activeSeamAllowancePath.layer === layer) {
      setActiveSeamAllowancePath(null, -1);
    }
  } else {
    settings.lockedLayerNames = settings.lockedLayerNames.filter(n => n !== layer.name);
  }
  saveSettings();
}

export function getSelectedLayers(): paper.Layer[] {
  if (!paperScope || !paperScope.project) return [];
  const layers = paperScope.project.layers.filter(l => l.name !== 'Background' && !isLayerLocked(l));
  if (settings.selectedLayerNames && settings.selectedLayerNames.length > 0) {
    const matched = layers.filter(l => settings.selectedLayerNames!.includes(l.name));
    if (matched.length > 0) return matched;
  }
  const active = getActiveLayer();
  return (active && !isLayerLocked(active)) ? [active] : [];
}

function getItemsToTransform(): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];
  const targetLayers = getSelectedLayers();
  if (targetLayers.length === 0) return [];

  const selectedItems = paperScope.project.selectedItems.filter(
    (item) => targetLayers.includes(item.layer) && item.name !== 'fabricBoundary' && !item.data?.isHelper
  );

  if (selectedItems.length > 0) {
    const topItems = new Set<paper.Item>();
    for (const item of selectedItems) {
      let curr: paper.Item = item;
      while (curr.parent && !targetLayers.includes(curr.parent as paper.Layer) && curr.parent.className !== 'Layer' && curr.parent.className !== 'Project') {
        curr = curr.parent;
      }
      topItems.add(curr);
    }
    return Array.from(topItems);
  }

  const items: paper.Item[] = [];
  targetLayers.forEach((layer) => {
    layer.children.forEach((child) => {
      if (child.name !== 'fabricBoundary' && !child.data?.isHelper) {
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

export function mirrorGroupAlongLine(p1: paper.Point, p2: paper.Point, layer?: paper.Layer): boolean {
  if (!paperScope || !paperScope.project) return false;
  const targetLayer = layer || getActiveLayer();
  if (!targetLayer) return false;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) < 0.001) return false;

  pushHistory();

  // Remove existing seam allowances in targetLayer before mirroring
  const existingSAs = targetLayer.getItems({ match: (i: paper.Item) => !!i.data?.isSeamAllowance });
  existingSAs.forEach(sa => sa.remove());

  const initialItemsToMirror = targetLayer.children.filter(child => child.name !== 'fabricBoundary' && !child.data?.isHelper);
  if (initialItemsToMirror.length === 0) return false;

  const angleRad = Math.atan2(dy, dx);
  const angleDeg = (angleRad * 180) / Math.PI;

  const reflectItem = (item: paper.Item) => {
    item.translate(new paperScope!.Point(-p1.x, -p1.y));
    item.rotate(-angleDeg, new paperScope!.Point(0, 0));
    item.scale(1, -1, new paperScope!.Point(0, 0));
    item.rotate(angleDeg, new paperScope!.Point(0, 0));
    item.translate(new paperScope!.Point(p1.x, p1.y));
  };

  // Find candidate perimeter paths across targetLayer (including inside groups)
  const candidatePaths = targetLayer.getItems({
    match: (item: paper.Item) =>
      (item.className === 'Path' || item.className === 'CompoundPath') &&
      item.name !== 'fabricBoundary' &&
      !item.data?.isHelper &&
      !item.data?.isGrainline &&
      !item.data?.isNotch &&
      !item.data?.isCenterLine &&
      !item.data?.isMirrorLine &&
      !item.data?.isSeamAllowance
  }) as (paper.Path | paper.CompoundPath)[];

  // Auto-close open paths whose endpoints meet
  candidatePaths.forEach(p => {
    if (p instanceof paperScope!.Path && !p.closed && p.segments.length > 2) {
      if (p.firstSegment.point.getDistance(p.lastSegment.point) < 5) {
        p.closed = true;
      }
    }
  });

  const mirrorSeg = new paperScope.Path.Line(p1, p2);
  let unitedPiece: paper.Item | null = null;
  const handledPathIds = new Set<number>();

  candidatePaths.forEach(path => {
    const isClosed = path instanceof paperScope!.Path ? path.closed : true;
    const touchesMirror =
      path.intersects(mirrorSeg) ||
      mirrorSeg.getIntersections(path).length > 0 ||
      path.bounds.intersects(mirrorSeg.bounds.expand(2));

    const clone = path.clone();
    reflectItem(clone);

    let united: paper.Item | null = null;
    if (touchesMirror && isClosed) {
      try {
        united = path.unite(clone, { insert: false });
      } catch (e) {
        // fallback to separate clone
      }
    }

    const unitedArea = united ? Math.abs((united as any).area || 0) : 0;
    if (united && (united instanceof paperScope!.Path || united instanceof paperScope!.CompoundPath) && unitedArea > 0) {
      let finalPath: paper.Item = united;
      if (united instanceof paperScope!.CompoundPath && (united as paper.CompoundPath).children.length === 1) {
        finalPath = (united as paper.CompoundPath).children[0];
      }

      const parent = path.parent || targetLayer;
      parent.addChild(finalPath);
      finalPath.strokeColor = path.strokeColor || new paperScope!.Color('#000000');
      finalPath.strokeWidth = path.strokeWidth || 1;
      finalPath.fillColor = path.fillColor;
      finalPath.data = { ...(path.data || {}), isMirrored: true };
      delete finalPath.data.seamAllowancePathId;
      delete finalPath.data.segmentOverrides;

      path.remove();
      clone.remove();
      unitedPiece = finalPath;
      handledPathIds.add(finalPath.id);
    } else {
      const parent = path.parent || targetLayer;
      parent.addChild(clone);
      clone.strokeColor = path.strokeColor || new paperScope!.Color('#000000');
      clone.strokeWidth = path.strokeWidth || 1;
      clone.fillColor = path.fillColor;
      clone.data = { ...(path.data || {}), isMirrored: true };
      handledPathIds.add(clone.id);
      if (!unitedPiece) unitedPiece = path;
    }
    handledPathIds.add(path.id);
  });

  mirrorSeg.remove();

  // Mirror any initial top-level items that were not candidate paths (e.g. grainlines, notches)
  initialItemsToMirror.forEach(child => {
    if (!handledPathIds.has(child.id) && !child.data?.isCenterLine && !child.data?.isMirrorLine) {
      const clone = child.clone();
      targetLayer.addChild(clone);
      reflectItem(clone);
    }
  });

  // Keep the mirror / fold line in the center so the user can see where the centre is
  const centerLine = new paperScope.Path.Line(p1, p2);
  centerLine.strokeColor = new paperScope.Color(EDIT_ANNOTATION_COLOR);
  centerLine.strokeWidth = 1;
  centerLine.strokeScaling = false;
  centerLine.dashArray = [6, 4];
  centerLine.data = { isCenterLine: true, isMirrorLine: true, isHelper: false };
  targetLayer.addChild(centerLine);

  clearPathHandles();
  if (unitedPiece) {
    paperScope.project.deselectAll();
    unitedPiece.selected = true;
    if (unitedPiece instanceof paperScope.Path) {
      setActiveSeamAllowancePath(unitedPiece as paper.Path, -1);
    } else if (unitedPiece instanceof paperScope.CompoundPath && (unitedPiece as paper.CompoundPath).children.length > 0) {
      setActiveSeamAllowancePath((unitedPiece as paper.CompoundPath).children[0] as paper.Path, -1);
    }
  }
  updatePathHandles();
  saveSettings();
  return true;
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

export function getOrCreateGroupForPath(path: paper.Path): paper.Group {
  let target: paper.Item = path;
  if (target.parent && target.parent.className === "CompoundPath") {
    target = target.parent;
  }
  if (target.parent && target.parent.className === "Group" && target.parent.name !== "Background" && !target.parent.data?.isGrainline && !target.parent.data?.isStamp) {
    return target.parent as paper.Group;
  }
  const group = new paperScope!.Group();
  if (target.parent) {
    target.parent.addChild(group);
  }
  group.addChild(target);
  return group;
}

export function applySeamAllowanceToPath(targetPath: paper.Path | paper.CompoundPath, segmentOverrides?: Record<number, number>): paper.Path | null {
  if (!paperScope || !targetPath) return null;
  if (targetPath.data?.isCenterLine || targetPath.data?.isMirrorLine) return null;

  let actualPath: paper.Path;
  if (targetPath instanceof paperScope.CompoundPath) {
    if (targetPath.children.length === 0) return null;
    actualPath = targetPath.children[0] as paper.Path;
  } else {
    actualPath = targetPath as paper.Path;
  }

  if (actualPath.data?.isCenterLine || actualPath.data?.isMirrorLine) return null;

  if (actualPath.data?.isSeamAllowance && actualPath.data?.sourcePathId) {
    const src = paperScope.project.getItem({
      match: (i: paper.Item) => i.id === actualPath.data.sourcePathId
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

  saPath.strokeColor = new paperScope.Color(EDIT_ANNOTATION_COLOR);
  saPath.strokeWidth = 1;
  saPath.strokeScaling = false;
  saPath.data = { isSeamAllowance: true, sourcePathId: actualPath.id };

  const pathGroup = getOrCreateGroupForPath(actualPath);
  pathGroup.addChild(saPath);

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
      if (
        (item.className === 'Path' || item.className === 'CompoundPath') &&
        !item.data?.isGrainline &&
        !item.data?.isNotch &&
        !item.data?.isCenterLine &&
        !item.data?.isMirrorLine &&
        !item.data?.isHelper &&
        !item.data?.isSeamAllowance
      ) {
        if (item.className === 'CompoundPath' && (item as paper.CompoundPath).children.length > 0) {
          targetPath = (item as paper.CompoundPath).children[0] as paper.Path;
        } else if (item.className === 'Path') {
          targetPath = item as paper.Path;
        }
        break;
      }
    }
  }
  if (!targetPath) {
    const activeLayer = getActiveLayer();
    if (activeLayer) {
      const piece = activeLayer.getItems({
        match: (item: paper.Item) =>
          (item.className === 'Path' || item.className === 'CompoundPath') &&
          item.name !== 'fabricBoundary' &&
          !item.data?.isGrainline &&
          !item.data?.isNotch &&
          !item.data?.isCenterLine &&
          !item.data?.isMirrorLine &&
          !item.data?.isHelper &&
          !item.data?.isSeamAllowance
      })[0];
      if (piece) {
        targetPath = piece.className === 'CompoundPath' ? (piece as paper.CompoundPath).children[0] as paper.Path : piece as paper.Path;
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

export function deleteActiveSeamAllowance(): boolean {
  if (!paperScope || !activeSeamAllowancePath) return false;

  pushHistory();
  if (activeSeamAllowancePath.data?.seamAllowancePathId) {
    const existing = paperScope.project.getItem({
      match: (item: paper.Item) => item.id === activeSeamAllowancePath!.data.seamAllowancePathId
    });
    if (existing) existing.remove();
  }

  // Also remove by sourcePathId in case id changed
  const bySource = paperScope.project.getItems({
    match: (item: paper.Item) => item.data?.isSeamAllowance && item.data?.sourcePathId === activeSeamAllowancePath!.id
  });
  bySource.forEach(item => item.remove());

  delete activeSeamAllowancePath.data.seamAllowancePathId;
  delete activeSeamAllowancePath.data.segmentOverrides;

  activeSeamAllowancePath = null;
  selectedSeamSegmentIndex = -1;
  saveSettings();
  return true;
}

export function moveSelectionToGroup(targetGroupName: string): paper.Layer | null {
  if (!paperScope || !paperScope.project) return null;

  const selectedItems = paperScope.project.selectedItems.filter(
    (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
  );
  if (selectedItems.length === 0) return null;

  pushHistory();

  let targetLayer: paper.Layer | undefined;
  if (targetGroupName === "new") {
    const existingGroups = paperScope.project.layers.filter(l => l.name !== "Background");
    targetLayer = new paperScope.Layer();
    targetLayer.name = `Group ${existingGroups.length + 1}`;
  } else {
    targetLayer = paperScope.project.layers.find(l => l.name === targetGroupName && l.name !== "Background");
    if (!targetLayer) {
      targetLayer = new paperScope.Layer();
      targetLayer.name = targetGroupName;
    }
  }

  // Get top-level items among selection so we move whole hierarchies without breaking children
  const topItems = new Set<paper.Item>();
  for (const item of selectedItems) {
    let curr: paper.Item = item;
    while (curr.parent && curr.parent.className !== 'Layer' && curr.parent.className !== 'Project') {
      curr = curr.parent;
    }
    topItems.add(curr);
  }

  topItems.forEach(item => {
    targetLayer!.addChild(item);
  });

  targetLayer.activate();
  settings.activeLayerName = targetLayer.name;
  if (settings.selectedLayerNames && settings.selectedLayerNames.length > 0) {
    if (!settings.selectedLayerNames.includes(targetLayer.name)) {
      settings.selectedLayerNames.push(targetLayer.name);
    }
  }

  clearPathHandles();
  updatePathHandles();
  saveSettings();
  return targetLayer;
}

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
  selectedLayerNames?: string[];
  lockedLayerNames?: string[];

  activeTool: "select" | "trace" | "notch" | "grainline" | "text" | "stamp" | "seam_allowance" | "mirror" | "duplicate" | "alter";
  duplicateMode?: "duplicate" | "linked_mirror" | "unfold" | "mirror_line";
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
  selectedLayerNames: [],
  lockedLayerNames: [],
  
  activeTool: "select",
  duplicateMode: "duplicate",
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
  clearTraceNodeMarkers();
  clearPathHandles();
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
      for (const l of paperScope.project.layers) {
        l.locked = isLayerLocked(l);
      }
    }
    clearTraceNodeMarkers();
    clearPathHandles();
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
      for (const l of paperScope.project.layers) {
        l.locked = isLayerLocked(l);
      }
    }
    clearTraceNodeMarkers();
    clearPathHandles();
    saveSettings();
    return true;
  }
  return false;
}

export function deleteSelected() {
  if (!paperScope || !paperScope.project) return;
  const itemsToDelete = paperScope.project.selectedItems.filter(
    (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper && !isLayerLocked(item.layer)
  );
  if (itemsToDelete.length === 0) return;

  pushHistory();
  const topItems = new Set<paper.Item>();
  for (const item of itemsToDelete) {
    let curr: paper.Item = item;
    while (curr.parent && curr.parent.className !== 'Layer' && curr.parent.className !== 'Project') {
      curr = curr.parent;
    }
    topItems.add(curr);
  }

  topItems.forEach((item) => {
    item.remove();
  });

  clearPathHandles();
  clearSeamSegmentHighlight();
  setActiveGrainlineItem(null);
  setActiveStampItem(null);
  setActiveSeamAllowancePath(null, -1);
  saveSettings();
}

export function getSelectedOrActiveItems(): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];
  const selected = paperScope.project.selectedItems.filter(
    (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
  );
  if (selected.length > 0) {
    const topItems = new Set<paper.Item>();
    for (const item of selected) {
      let curr: paper.Item = item;
      while (curr.parent && curr.parent.className !== 'Layer' && curr.parent.className !== 'Project') {
        curr = curr.parent;
      }
      topItems.add(curr);
    }
    return Array.from(topItems);
  }

  // Fall back to items in active layer
  const activeLayer = getActiveLayer();
  if (activeLayer) {
    const layerItems = activeLayer.children.filter(
      (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
    );
    if (layerItems.length > 0) {
      return layerItems;
    }
  }

  // Fall back to any non-background layer in project
  for (const layer of paperScope.project.layers) {
    if (layer.name === 'Background') continue;
    const items = layer.children.filter(
      (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
    );
    if (items.length > 0) {
      return items;
    }
  }

  return [];
}

export let internalClipboard: string[] = [];

export function copySelection(): boolean {
  if (!paperScope || !paperScope.project) return false;
  const items = getSelectedOrActiveItems();
  if (items.length === 0) return false;

  internalClipboard = items.map(item => item.exportJSON({ asString: true }));
  return true;
}

export function pasteClipboard(): paper.Item[] {
  if (!paperScope || !paperScope.project || internalClipboard.length === 0) return [];

  pushHistory();
  const targetLayer = getActiveLayer() || paperScope.project.activeLayer;
  paperScope.project.deselectAll();

  const pastedItems: paper.Item[] = [];
  internalClipboard.forEach(jsonStr => {
    try {
      const item = paperScope!.project.importJSON(jsonStr);
      if (item) {
        targetLayer.addChild(item);
        item.translate(new paperScope!.Point(20, 20));
        item.selected = true;
        pastedItems.push(item);
      }
    } catch (e) {
      console.warn("Failed to paste item from clipboard:", e);
    }
  });

  clearPathHandles();
  updatePathHandles();
  saveSettings();
  return pastedItems;
}

export function duplicateSelection(item?: paper.Item): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];
  const items = item ? [item] : getSelectedOrActiveItems();
  if (items.length === 0) return [];

  pushHistory();
  paperScope.project.deselectAll();

  const duplicated: paper.Item[] = [];
  items.forEach(it => {
    const clone = it.clone();
    const parent = it.parent || getActiveLayer() || paperScope!.project.activeLayer;
    parent.addChild(clone);
    clone.translate(new paperScope!.Point(20, 20));
    clone.selected = true;
    duplicated.push(clone);
  });

  clearPathHandles();
  updatePathHandles();
  saveSettings();
  return duplicated;
}

export function createLinkedMirror(item?: paper.Item): paper.Item | null {
  if (!paperScope || !paperScope.project) return null;
  const targets = item ? [item] : getSelectedOrActiveItems();
  if (targets.length === 0) return null;

  const target = targets[0];
  pushHistory();

  const linkedGroupId = 'link_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);

  const clone = target.clone();
  const parent = target.parent || getActiveLayer() || paperScope.project.activeLayer;
  parent.addChild(clone);

  // Position clone flipped horizontally beside the target
  const offsetDistance = 20;
  const targetRight = target.bounds.right;
  const cloneWidth = target.bounds.width;
  clone.scale(-1, 1, clone.bounds.center);
  clone.position = new paperScope.Point(targetRight + offsetDistance + cloneWidth / 2, target.position.y);

  // Mark data on root items
  target.data = { ...(target.data || {}), linkedGroupId, linkedPartnerId: clone.id, isLinkedOriginal: true };
  clone.data = { ...(clone.data || {}), linkedGroupId, linkedPartnerId: target.id, isLinkedClone: true };

  // Also link any child paths so individual sub-paths sync directly
  const isPath = (i: paper.Item) => i.className === 'Path' || i.className === 'CompoundPath';
  const targetPaths = isPath(target) ? [target as paper.Path] : (target.getItems({ match: isPath }) as paper.Path[]);
  const clonePaths = isPath(clone) ? [clone as paper.Path] : (clone.getItems({ match: isPath }) as paper.Path[]);
  for (let i = 0; i < Math.min(targetPaths.length, clonePaths.length); i++) {
    const p1 = targetPaths[i];
    const p2 = clonePaths[i];
    p1.data = { ...(p1.data || {}), linkedGroupId, linkedPartnerId: p2.id, isLinkedOriginal: true };
    p2.data = { ...(p2.data || {}), linkedGroupId, linkedPartnerId: p1.id, isLinkedClone: true };
  }

  paperScope.project.deselectAll();
  clone.selected = true;

  clearPathHandles();
  updatePathHandles();
  saveSettings();
  return clone;
}

let isSyncingLinked = false;

export function syncLinkedPaths(sourcePath: paper.Path): boolean {
  if (isSyncingLinked || !paperScope || !sourcePath || !sourcePath.data?.linkedGroupId || !sourcePath.data?.linkedPartnerId) {
    return false;
  }

  const partner = paperScope.project.getItem({
    match: (i: paper.Item) => i.id === sourcePath.data.linkedPartnerId
  }) as paper.Path;

  if (!partner || (partner.className !== 'Path' && partner.className !== 'CompoundPath')) return false;

  isSyncingLinked = true;
  try {
    const partnerCenter = partner.bounds.center.clone();
    partner.segments = sourcePath.segments.map(seg => seg.clone());
    partner.closed = sourcePath.closed;
    partner.scale(-1, 1, partner.bounds.center);
    partner.position = partnerCenter;
    return true;
  } finally {
    isSyncingLinked = false;
  }
}

export async function saveSettings() {
  const fileName = state.currentFileName || (state.fileData as File)?.name;
  if (!fileName) return;
  if (paperScope && paperScope.project) {
    const prevHandlesPath = selectedPathForHandles;
    clearTraceNodeMarkers();
    clearPathHandles();
    clearSeamSegmentHighlight();
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer) settings.activeLayerName = activeLayer.name;
    if (prevHandlesPath && !prevHandlesPath.isDestroyed) {
      updatePathHandles(prevHandlesPath);
    }
  }

  // Ensure file is present in IndexedDB so metadata updates persist reliably
  const recents = await getAllRecentFiles();
  const exists = recents.some(f => f.name.trim() === fileName.trim() || f.id === fileName.trim());
  if (!exists && state.fileData) {
    const { saveFileToIDB } = await import("@/lib/storage");
    const fileObj = state.fileData instanceof File ? state.fileData : new File([state.fileData], fileName, { type: state.fileData.type || "image/svg+xml" });
    await saveFileToIDB(fileObj);
  }

  await updateFileMetadata(fileName, {
    editSettings: JSON.parse(JSON.stringify(settings))
  });
}

export async function loadSettings(fileName: string) {
  console.log("[loadSettings] Loading settings for file:", fileName);
  let file = await getFileById(fileName);
  if (!file) {
    const recents = await getAllRecentFiles();
    const match = recents.find(f => f.name.trim() === fileName.trim() || f.id === fileName);
    if (match) {
      file = await getFileById(match.id);
    }
  }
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
            p.strokeWidth = 1;
          }
          p.strokeScaling = false;
        }
      });
      console.log(`[loadSettings] Restored project. Total paths: ${pathCount}, Fixed strokes: ${fixedCount}`);

      if (settings.activeLayerName) {
         const layer = paperScope.project.layers.find(l => l.name === settings.activeLayerName);
         if (layer) layer.activate();
      }
      for (const l of paperScope.project.layers) {
        l.locked = isLayerLocked(l);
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

export function exportSVG(): string {
  if (!paperScope || !paperScope.project) return "";

  clearTraceNodeMarkers();
  clearPathHandles();
  clearSeamSegmentHighlight();

  // Find all helper items or fabric boundary to temporarily remove
  const excludedItems: { item: paper.Item; parent: paper.Item | null; index: number }[] = [];
  paperScope.project.getItems({ match: () => true }).forEach((item: paper.Item) => {
    if (item.name === 'fabricBoundary' || item.data?.isHelper) {
      excludedItems.push({
        item,
        parent: item.parent,
        index: item.parent ? item.parent.children.indexOf(item) : -1
      });
      item.remove();
    }
  });

  // Calculate tight content bounds of all real pattern items
  let bounds = new paperScope.Rectangle(0, 0, 0, 0);
  let hasVisibleContent = false;
  paperScope.project.layers.forEach((layer) => {
    if (layer.name !== "Background" && layer.visible && layer.children.length > 0) {
      if (!hasVisibleContent) {
        bounds = layer.bounds.clone();
        hasVisibleContent = true;
      } else {
        bounds = bounds.unite(layer.bounds);
      }
    }
  });

  if (!hasVisibleContent || bounds.width <= 0 || bounds.height <= 0) {
    bounds = new paperScope.Rectangle(0, 0, 800, 600);
  }

  // Export using Paper.js SVG exporter
  let svg = paperScope.project.exportSVG({ asString: true, bounds: 'content' }) as string;

  // Restore excluded items
  excludedItems.forEach(record => {
    if (record.parent) {
      if (record.index !== -1 && record.index <= record.parent.children.length) {
        record.parent.insertChild(record.index, record.item);
      } else {
        record.parent.addChild(record.item);
      }
    } else {
      paperScope!.project.activeLayer.addChild(record.item);
    }
  });

  if (!svg.includes('xmlns=')) {
    svg = svg.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Set real-world physical dimensions in pt (72 DPI) so Inkscape and vector editors interpret 1:1 scale
  const wPt = bounds.width * (72 / 96);
  const hPt = bounds.height * (72 / 96);

  if (svg.includes('width=')) {
    svg = svg.replace(/\bwidth="[^"]+"/, `width="${wPt}pt"`);
  } else {
    svg = svg.replace(/<svg/, `<svg width="${wPt}pt"`);
  }

  if (svg.includes('height=')) {
    svg = svg.replace(/\bheight="[^"]+"/, `height="${hPt}pt"`);
  } else {
    svg = svg.replace(/<svg/, `<svg height="${hPt}pt"`);
  }

  return svg;
}

export function prepareSvgForPaperImport(svgText: string): { svg: string; wPx: number | null; hPx: number | null; viewBoxStr: string | null } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  const svgEl = doc.documentElement;
  if (!svgEl) return { svg: svgText, wPx: null, hPx: null, viewBoxStr: null };

  const viewBoxStr = svgEl.getAttribute("viewBox");
  const widthStr = svgEl.getAttribute("width") || "";
  const heightStr = svgEl.getAttribute("height") || "";

  // 1. Remove all hidden elements via CSS in <style> tags
  const styleTags = Array.from(doc.querySelectorAll("style"));
  styleTags.forEach(styleTag => {
    const cssText = styleTag.textContent || "";
    const ruleRegex = /([^{}]+)\{([^}]+)\}/g;
    let match;
    while ((match = ruleRegex.exec(cssText)) !== null) {
      const selectors = match[1];
      const body = match[2];
      if (/display\s*:\s*none/i.test(body) || /visibility\s*:\s*hidden/i.test(body)) {
        selectors.split(",").forEach(sel => {
          const s = sel.trim();
          if (!s) return;
          try {
            doc.querySelectorAll(s).forEach(el => el.remove());
          } catch (e) {
            // ignore invalid selector syntax
          }
        });
      }
    }
  });

  // 2. Remove all elements with display="none" or visibility="hidden" or opacity="0" attribute
  Array.from(doc.querySelectorAll('[display="none"], [display="None"], [visibility="hidden"], [visibility="collapse"], [opacity="0"]'))
    .forEach(el => el.remove());

  // 3. Remove all elements with inline style containing display: none, visibility: hidden, or opacity: 0
  Array.from(doc.querySelectorAll('[style*="display"], [style*="visibility"], [style*="opacity"]')).forEach(el => {
    const s = el.getAttribute("style") || "";
    if (/display\s*:\s*none/i.test(s) || /visibility\s*:\s*hidden/i.test(s) || /opacity\s*:\s*0(;|$)/i.test(s)) {
      el.remove();
    }
  });

  // 4. Strip clipPath elements and [clip-path] attributes
  Array.from(doc.querySelectorAll("clipPath")).forEach(cp => cp.remove());
  Array.from(doc.querySelectorAll("[clip-path]")).forEach(el => el.removeAttribute("clip-path"));
  Array.from(doc.querySelectorAll("mask")).forEach(m => m.remove());
  Array.from(doc.querySelectorAll("[mask]")).forEach(el => el.removeAttribute("mask"));

  // 5. Remove rects with url pattern fills (they cause solid black boxes in Paper.js)
  Array.from(doc.querySelectorAll("rect[fill^='url('], path[fill^='url(']")).forEach(el => el.remove());

  // 6. Flatten tspans into text
  Array.from(doc.querySelectorAll("text")).forEach(textEl => {
    const tspans = Array.from(textEl.querySelectorAll("tspan"));
    if (tspans.length > 0) {
      const firstTspan = tspans.find(ts => ts.hasAttribute("x") || ts.hasAttribute("y"));
      if (firstTspan) {
        if (firstTspan.hasAttribute("x")) textEl.setAttribute("x", firstTspan.getAttribute("x")!);
        if (firstTspan.hasAttribute("y")) textEl.setAttribute("y", firstTspan.getAttribute("y")!);
      }
      const content = textEl.textContent;
      while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
      textEl.textContent = content;
    }
  });

  // 7. Remove defs to prevent phantom duplicated symbols/patterns
  Array.from(doc.querySelectorAll("defs")).forEach(d => d.remove());

  // 8. Convert nested <svg> elements into <g> groups with translation
  const nestedSvgs = Array.from(doc.querySelectorAll("svg svg, svg.pattern-page"));
  nestedSvgs.forEach((nestedSvg) => {
    const x = nestedSvg.getAttribute("data-x") || nestedSvg.getAttribute("x") || "0";
    const y = nestedSvg.getAttribute("data-y") || nestedSvg.getAttribute("y") || "0";
    
    const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    const numX = parseFloat(x);
    const numY = parseFloat(y);
    if ((numX && !isNaN(numX)) || (numY && !isNaN(numY))) {
      g.setAttribute("transform", `translate(${numX || 0}, ${numY || 0})`);
    }
    
    while (nestedSvg.firstChild) {
      g.appendChild(nestedSvg.firstChild);
    }
    nestedSvg.parentNode?.replaceChild(g, nestedSvg);
  });

  const serializer = new XMLSerializer();
  const processed = serializer.serializeToString(doc);

  const parseUnit = (str: string) => {
    const val = parseFloat(str);
    if (isNaN(val)) return null;
    if (str.includes("mm")) return (val / 25.4) * 96;
    if (str.includes("cm")) return (val / 2.54) * 96;
    if (str.includes("in")) return val * 96;
    if (str.includes("pt")) return (val / 72) * 96;
    if (str.includes("px")) return val;
    return val;
  };

  const wPx = parseUnit(widthStr);
  const hPx = parseUnit(heightStr);

  return { svg: processed, wPx, hPx, viewBoxStr };
}
