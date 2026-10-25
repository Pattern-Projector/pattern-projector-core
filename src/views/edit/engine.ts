import { state } from "@/state";
import { t } from "@/lib/i18n";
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
export let layoutSelectionGroup: paper.Group | null = null;

export function clearLayoutSelectionBoxes() {
  if (layoutSelectionGroup) {
    layoutSelectionGroup.remove();
    layoutSelectionGroup = null;
  }
}

export function getSelectedTextItem(): paper.PointText | null {
  if (!paperScope || !paperScope.project) return null;
  for (const item of paperScope.project.selectedItems) {
    if (item.className === 'PointText' && !item.data?.isHelper) {
      return item as paper.PointText;
    }
  }
  return null;
}

export function updateLayoutSelectionBoxes() {
  clearLayoutSelectionBoxes();
  if (!paperScope || !paperScope.project || (settings.activeTool !== "layout" && settings.activeTool !== "select" && settings.activeTool !== "stamp" && settings.activeTool !== "text")) return;

  layoutSelectionGroup = new paperScope.Group();
  layoutSelectionGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;
  const selectedStamp = getSelectedStampItem();
  const selectedText = getSelectedTextItem();

  if (selectedStamp || selectedText) {
    const item = (selectedStamp || selectedText)!;
    const itemBounds = item.bounds;
    const fs = typeof (item as any).fontSize === "number" ? (item as any).fontSize : 20;
    const bounds = (itemBounds && itemBounds.width > 0 && itemBounds.height > 0)
      ? itemBounds
      : new paperScope.Rectangle(item.bounds.center.x - 25, item.bounds.center.y - fs / 2, 50, fs);
    if (bounds) {
      const strokeCol = '#2563eb';
      const expandedBounds = bounds.expand(Math.max(6 / zoom, 3));
      const box = new paperScope.Path.Rectangle(expandedBounds);
      box.strokeColor = new paperScope.Color(strokeCol);
      box.strokeWidth = 1.5 / zoom;
      box.dashArray = [5 / zoom, 4 / zoom];
      box.strokeScaling = false;
      box.data = { isHelper: true };
      layoutSelectionGroup.addChild(box);

      const stemLength = 24 / zoom;
      const handleRadius = 6 / zoom;
      const topCenter = new paperScope.Point(bounds.center.x, expandedBounds.top);
      const rotateHandlePos = new paperScope.Point(bounds.center.x, expandedBounds.top - stemLength);

      const stemLine = new paperScope.Path.Line(topCenter, rotateHandlePos);
      stemLine.strokeColor = new paperScope.Color(strokeCol);
      stemLine.strokeWidth = 1.5 / zoom;
      stemLine.strokeScaling = false;
      stemLine.data = { isHelper: true };
      layoutSelectionGroup.addChild(stemLine);

      const rotateHandle = new paperScope.Path.Circle({
        center: rotateHandlePos,
        radius: handleRadius,
        fillColor: new paperScope.Color('#ffffff'),
        strokeColor: new paperScope.Color(strokeCol),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      rotateHandle.data = {
        isRotateHandle: true,
        targetItem: item,
        center: bounds.center,
        isHelper: true,
      };
      layoutSelectionGroup.addChild(rotateHandle);

      const cornerRadius = 4 / zoom;
      const corners = [expandedBounds.topLeft, expandedBounds.topRight, expandedBounds.bottomLeft, expandedBounds.bottomRight];
      corners.forEach((cornerPt, idx) => {
        const cornerBox = new paperScope!.Path.Rectangle({
          center: cornerPt,
          size: new paperScope!.Size(cornerRadius * 2, cornerRadius * 2),
          fillColor: new paperScope!.Color('#ffffff'),
          strokeColor: new paperScope!.Color(strokeCol),
          strokeWidth: 1.5 / zoom,
          strokeScaling: false,
        });
        cornerBox.data = {
          isScaleHandle: true,
          cornerIndex: idx,
          targetItem: item,
          center: bounds.center,
          isHelper: true,
        };
        layoutSelectionGroup!.addChild(cornerBox);
      });

      const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
      if (topLayer) {
        topLayer.addChild(layoutSelectionGroup);
      }
      layoutSelectionGroup.bringToFront();
      return;
    }
  }

  const targetLayers = getSelectedLayers();
  if (targetLayers.length === 0) return;

  const unit = settings.fabricDimensions.unit || "in";
  const ppi = unit === "in" ? 96 : 96 / 2.54;
  const fabricW = settings.fabricDimensions.width * ppi;
  const fabricH = settings.fabricDimensions.length * ppi;
  const fabricBounds = new paperScope.Rectangle(0, 0, fabricW, fabricH);

  targetLayers.forEach(layer => {
    const bounds = getLayerContentBounds(layer);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;

    const hasFabric = fabricW > 0 && fabricH > 0;
    const isOutOfBounds =
      hasFabric &&
      (bounds.left < -1 ||
      bounds.top < -1 ||
      bounds.right > fabricBounds.right + 1 ||
      bounds.bottom > fabricBounds.bottom + 1);

    const strokeCol = isOutOfBounds ? '#ef4444' : '#2563eb';
    const box = new paperScope!.Path.Rectangle(bounds);
    box.strokeColor = new paperScope!.Color(strokeCol);
    box.strokeWidth = 1.5;
    box.dashArray = [5, 4];
    box.strokeScaling = false;
    box.data = { isHelper: true };
    layoutSelectionGroup!.addChild(box);

    const stemLength = 26 / zoom;
    const handleRadius = 6 / zoom;
    const topCenter = new paperScope!.Point(bounds.center.x, bounds.top);
    const rotateHandlePos = new paperScope!.Point(bounds.center.x, bounds.top - stemLength);

    const stemLine = new paperScope!.Path.Line(topCenter, rotateHandlePos);
    stemLine.strokeColor = new paperScope!.Color(strokeCol);
    stemLine.strokeWidth = 1.5 / zoom;
    stemLine.strokeScaling = false;
    stemLine.data = { isHelper: true };
    layoutSelectionGroup!.addChild(stemLine);

    const rotateHandle = new paperScope!.Path.Circle({
      center: rotateHandlePos,
      radius: handleRadius,
      fillColor: new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color(strokeCol),
      strokeWidth: 2 / zoom,
      strokeScaling: false,
    });
    rotateHandle.data = {
      isRotateHandle: true,
      layer,
      center: bounds.center,
      isHelper: true,
    };
    layoutSelectionGroup!.addChild(rotateHandle);

    const cornerRadius = 3 / zoom;
    const corners = [bounds.topLeft, bounds.topRight, bounds.bottomLeft, bounds.bottomRight];
    corners.forEach(cornerPt => {
      const cornerBox = new paperScope!.Path.Rectangle({
        center: cornerPt,
        size: new paperScope!.Size(cornerRadius * 2, cornerRadius * 2),
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color(strokeCol),
        strokeWidth: 1.5 / zoom,
        strokeScaling: false,
      });
      cornerBox.data = { isHelper: true };
      layoutSelectionGroup!.addChild(cornerBox);
    });
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(layoutSelectionGroup);
  }
  layoutSelectionGroup.bringToFront();
}

export function clearPathHandles() {
  if (pathHandlesGroup) {
    pathHandlesGroup.remove();
    pathHandlesGroup = null;
  }
  selectedPathForHandles = null;
}

export function updatePathHandles(targetPath?: paper.Path | null) {
  clearPathHandles();
  if (!paperScope || !paperScope.project || settings.activeTool !== "node") return;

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

export function attachArrowsToPath(path: paper.Path, arrowMode: "end" | "both") {
  if (!paperScope || path.segments.length < 2) return;
  const parent = path.parent;
  const group = new paperScope.Group();
  if (parent) {
    parent.addChild(group);
  }
  group.addChild(path);
  group.data = { isArrowGroup: true, arrowMode };

  const arrowLen = 14;
  const arrowAngle = 25;
  const drawHead = (pos: paper.Point, vector: paper.Point) => {
    const dir = vector.normalize();
    const left = dir.rotate(180 - arrowAngle).multiply(arrowLen);
    const right = dir.rotate(180 + arrowAngle).multiply(arrowLen);
    const head = new paperScope!.Path([pos.add(left), pos, pos.add(right)]);
    head.strokeColor = path.strokeColor || new paperScope!.Color(EDIT_ANNOTATION_COLOR);
    head.strokeWidth = path.strokeWidth || 1;
    head.strokeScaling = false;
    group.addChild(head);
  };

  const lastPt = path.lastSegment.point;
  const secondLastPt = path.segments[path.segments.length - 2].point;
  drawHead(lastPt, lastPt.subtract(secondLastPt));

  if (arrowMode === "both") {
    const startPt = path.firstSegment.point;
    const secondPt = path.segments[1].point;
    drawHead(startPt, startPt.subtract(secondPt));
  }
}

export function finishActiveTrace() {
  clearTraceNodeMarkers();
  if (activeTracePath) {
    if (activeTracePath.segments.length < 2) {
      activeTracePath.remove();
    } else {
      if (settings.traceIsGrainline) {
        const startPt = activeTracePath.firstSegment.point.clone();
        const endPt = activeTracePath.lastSegment.point.clone();
        const mid = startPt.add(endPt).divide(2);
        const hit = paperScope!.project.hitTest(mid, { fill: true, stroke: true, tolerance: 30 });
        let targetGroup: paper.Item | null = null;
        if (hit && hit.item) {
          let curr = hit.item;
          while (curr.parent && curr.parent.className === 'Group' && curr.parent.name !== 'Background') {
            targetGroup = curr.parent;
            curr = curr.parent;
          }
        }
        const glGroup = new paperScope!.Group();
        const arrowMode: GrainlineArrowMode = settings.traceArrowMode === "none" ? "both" : (settings.traceArrowMode === "end" ? "end" : "both");
        const grainlineLabel = t("Core.grainline") || "GRAINLINE";
        renderGrainlineContent(glGroup, startPt, endPt, arrowMode, grainlineLabel);
        if (targetGroup && targetGroup !== glGroup) {
          targetGroup.addChild(glGroup);
        }
        activeTracePath.remove();
        activeGrainlineItem = glGroup;
        paperScope!.project.deselectAll();
        glGroup.selected = true;
      } else if (settings.traceArrowMode !== "none") {
        attachArrowsToPath(activeTracePath, settings.traceArrowMode);
      }
    }
    activeTracePath = null;
    settings.currentTracePoints = [];
    pushHistory();
  }
}

export function setTraceArrowMode(mode: "none" | "end" | "both") {
  settings.traceArrowMode = mode;
  if (activeGrainlineItem && activeGrainlineItem.project) {
    const arrowMode: GrainlineArrowMode = mode === "none" ? "none" : (mode === "end" ? "end" : "both");
    updateSelectedGrainlineArrows(arrowMode);
  }
  saveSettings();
}

export function setTraceIsGrainline(isGl: boolean) {
  settings.traceIsGrainline = isGl;
  saveSettings();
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

export let guidelinesGroup: paper.Group | null = null;
export let liveGuidelineGroup: paper.Group | null = null;

export function clearGuidelinesOverlay() {
  if (guidelinesGroup) {
    guidelinesGroup.remove();
    guidelinesGroup = null;
  }
  clearLiveGuidelinePreview();
}

export function clearLiveGuidelinePreview() {
  if (liveGuidelineGroup) {
    liveGuidelineGroup.remove();
    liveGuidelineGroup = null;
  }
}

export function renderLiveGuidelinePreview(startPt: paper.Point, endPt: paper.Point) {
  clearLiveGuidelinePreview();
  if (!paperScope || !paperScope.project) return;
  liveGuidelineGroup = new paperScope.Group();
  liveGuidelineGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;
  const line = new paperScope.Path.Line(startPt, endPt);
  line.strokeColor = new paperScope.Color('#2563eb');
  line.strokeWidth = 2 / zoom;
  line.dashArray = [5 / zoom, 4 / zoom];
  line.strokeScaling = false;
  line.data = { isHelper: true };
  liveGuidelineGroup.addChild(line);

  const unit = settings.fabricDimensions.unit || "in";
  const ppi = unit === "in" ? 96 : 96 / 2.54;
  const dist = (startPt.getDistance(endPt) / ppi).toFixed(2);
  const dir = endPt.subtract(startPt);
  let a = (Math.atan2(-dir.y, dir.x) * 180) / Math.PI;
  if (a < 0) a += 360;
  if (a === 360) a = 0;
  const angle = Math.round(a);

  const mid = startPt.add(endPt).divide(2);
  const text = new paperScope.PointText({
    point: mid.add(new paperScope.Point(0, -12 / zoom)),
    content: `${dist}${unit} ${angle}°`,
    fillColor: new paperScope.Color('#2563eb'),
    fontSize: 12 / zoom,
    fontFamily: 'sans-serif',
    justification: 'center'
  });
  text.data = { isHelper: true };
  liveGuidelineGroup.addChild(text);

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) topLayer.addChild(liveGuidelineGroup);
  liveGuidelineGroup.bringToFront();
}

export function updateGuidelinesOverlay() {
  if (!paperScope || !paperScope.project) return;
  if (guidelinesGroup) {
    guidelinesGroup.remove();
    guidelinesGroup = null;
  }
  if (settings.activeTool !== "guideline" && settings.guidelines.length === 0) return;

  guidelinesGroup = new paperScope.Group();
  guidelinesGroup.data = { isHelper: true };
  const zoom = paperScope.view.zoom || settings.zoom || 1;

  settings.guidelines.forEach((gl, idx) => {
    const isSelected = idx === settings.selectedGuidelineIndex && settings.activeTool === "guideline";
    const p0 = new paperScope!.Point(gl.points[0].x, gl.points[0].y);
    const p1 = new paperScope!.Point(gl.points[1].x, gl.points[1].y);
    if (p0.getDistance(p1) === 0) return;

    const strokeCol = isSelected ? '#2563eb' : EDIT_ANNOTATION_COLOR;
    const ppi = gl.unit === "in" ? 96 : 96 / 2.54;
    const dist = (p0.getDistance(p1) / ppi).toFixed(2);
    gl.distance = dist;

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    let a = (Math.atan2(-dy, dx) * 180) / Math.PI;
    if (a < 0) a += 360;
    if (a === 360) a = 0;
    const angle = Math.round(a);

    // Hit-target line
    const hitLine = new paperScope!.Path.Line(p0, p1);
    hitLine.strokeColor = new paperScope!.Color(0, 0, 0, 0.001);
    hitLine.strokeWidth = 28 / zoom;
    hitLine.data = { isGuidelineLine: true, lineIndex: idx, isHelper: true };
    guidelinesGroup!.addChild(hitLine);

    // Visible guideline
    const mainLine = new paperScope!.Path.Line(p0, p1);
    mainLine.strokeColor = new paperScope!.Color(strokeCol);
    mainLine.strokeWidth = 2 / zoom;
    mainLine.dashArray = [6 / zoom, 4 / zoom];
    mainLine.strokeScaling = false;
    mainLine.data = { isHelper: true };
    guidelinesGroup!.addChild(mainLine);

    const dir = p1.subtract(p0).normalize();
    const arrowLen = 14 / zoom;
    const arrowAngle = 25;
    const arrowPt = gl.arrowEndIndex === 1 ? p1 : p0;
    const arrowDir = gl.arrowEndIndex === 1 ? dir : dir.multiply(-1);

    const left = arrowDir.rotate(180 - arrowAngle).multiply(arrowLen);
    const right = arrowDir.rotate(180 + arrowAngle).multiply(arrowLen);
    const head = new paperScope!.Path([arrowPt.add(left), arrowPt, arrowPt.add(right)]);
    head.strokeColor = new paperScope!.Color(strokeCol);
    head.strokeWidth = 2 / zoom;
    head.strokeScaling = false;
    head.data = { isHelper: true };
    guidelinesGroup!.addChild(head);

    // Handles at both ends (when active tool is guideline)
    if (settings.activeTool === "guideline") {
      [p0, p1].forEach((pt, hIdx) => {
        const handle = new paperScope!.Path.Circle({
          center: pt,
          radius: (isSelected ? 7 : 5) / zoom,
          fillColor: new paperScope!.Color('#ffffff'),
          strokeColor: new paperScope!.Color(strokeCol),
          strokeWidth: 2 / zoom,
          strokeScaling: false,
        });
        handle.data = { isGuidelineHandle: true, lineIndex: idx, handleIndex: hIdx, isHelper: true };
        guidelinesGroup!.addChild(handle);
      });
    }

    // Label with distance & angle
    const mid = p0.add(p1).divide(2);
    const normal = dir.rotate(-90);
    const labelPos = mid.add(normal.multiply(14 / zoom));
    const label = new paperScope!.PointText({
      point: labelPos,
      content: `${dist}${gl.unit} ${angle}°`,
      fillColor: new paperScope!.Color(strokeCol),
      fontSize: 12 / zoom,
      fontFamily: 'sans-serif',
      justification: 'center'
    });
    label.data = { isHelper: true };
    guidelinesGroup!.addChild(label);
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) topLayer.addChild(guidelinesGroup);
  guidelinesGroup.bringToFront();
}

export function addGuideline(startPt: paper.Point, endPt: paper.Point, unit: "in" | "cm" = "in") {
  pushHistory();
  const ppi = unit === "in" ? 96 : 96 / 2.54;
  const dist = (startPt.getDistance(endPt) / ppi).toFixed(2);
  settings.guidelines.push({
    points: [
      { x: startPt.x, y: startPt.y },
      { x: endPt.x, y: endPt.y }
    ],
    distance: dist,
    unit,
    arrowEndIndex: 1
  });
  settings.selectedGuidelineIndex = settings.guidelines.length - 1;
  saveSettings();
  updateGuidelinesOverlay();
}

export function deleteSelectedGuideline() {
  if (settings.selectedGuidelineIndex >= 0 && settings.selectedGuidelineIndex < settings.guidelines.length) {
    pushHistory();
    settings.guidelines.splice(settings.selectedGuidelineIndex, 1);
    settings.selectedGuidelineIndex = -1;
    saveSettings();
    updateGuidelinesOverlay();
  }
}

export function updateSelectedGuidelineDistance(val: number | string) {
  const idx = settings.selectedGuidelineIndex;
  if (idx < 0 || idx >= settings.guidelines.length || !paperScope) return;
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (isNaN(num) || num <= 0) return;
  const gl = settings.guidelines[idx];
  const p0 = new paperScope.Point(gl.points[0].x, gl.points[0].y);
  const p1 = new paperScope.Point(gl.points[1].x, gl.points[1].y);
  const dir = p1.subtract(p0).normalize();
  const ppi = gl.unit === "in" ? 96 : 96 / 2.54;
  const newP1 = p0.add(dir.multiply(num * ppi));
  gl.points[1] = { x: newP1.x, y: newP1.y };
  gl.distance = num.toString();
  saveSettings();
  updateGuidelinesOverlay();
}

export function updateSelectedGuidelineAngle(angleDeg: number) {
  const idx = settings.selectedGuidelineIndex;
  if (idx < 0 || idx >= settings.guidelines.length || !paperScope) return;
  const gl = settings.guidelines[idx];
  const p0 = new paperScope.Point(gl.points[0].x, gl.points[0].y);
  const p1 = new paperScope.Point(gl.points[1].x, gl.points[1].y);
  const len = p0.getDistance(p1);
  const rad = (-angleDeg * Math.PI) / 180;
  const newP1 = p0.add(new paperScope.Point(Math.cos(rad) * len, Math.sin(rad) * len));
  gl.points[1] = { x: newP1.x, y: newP1.y };
  saveSettings();
  updateGuidelinesOverlay();
}

export function flipSelectedGuidelineArrow() {
  const idx = settings.selectedGuidelineIndex;
  if (idx < 0 || idx >= settings.guidelines.length) return;
  settings.guidelines[idx].arrowEndIndex = settings.guidelines[idx].arrowEndIndex === 1 ? 0 : 1;
  saveSettings();
}

export let activeRectangleItem: paper.Path | null = null;

export function setActiveRectangleItem(item: paper.Path | null) {
  activeRectangleItem = item;
}

export function getSelectedRectangleItem(): paper.Path | null {
  if (activeRectangleItem && !activeRectangleItem.parent) {
    activeRectangleItem = null;
  }
  if (activeRectangleItem && activeRectangleItem.selected) {
    return activeRectangleItem;
  }
  if (paperScope?.project) {
    const selected = paperScope.project.selectedItems.find(
      (i) => (i.className === 'Path' || i.className === 'Shape') && i.data?.isRectangle && !i.data?.isHelper
    );
    if (selected) {
      activeRectangleItem = selected as paper.Path;
      return activeRectangleItem;
    }
  }
  return null;
}

export let liveRectanglePreview: paper.Path.Rectangle | null = null;

export function renderLiveRectanglePreview(start: paper.Point, current: paper.Point) {
  clearLiveRectanglePreview();
  if (!paperScope || !paperScope.project) return;
  const from = new paperScope.Point(Math.min(start.x, current.x), Math.min(start.y, current.y));
  const to = new paperScope.Point(Math.max(start.x, current.x), Math.max(start.y, current.y));
  liveRectanglePreview = new paperScope.Path.Rectangle(from, to);
  liveRectanglePreview.strokeColor = new paperScope.Color(EDIT_ANNOTATION_COLOR);
  liveRectanglePreview.strokeWidth = 1;
  liveRectanglePreview.dashArray = [4, 4];
  liveRectanglePreview.strokeScaling = false;
  liveRectanglePreview.data = { isHelper: true };
}

export function clearLiveRectanglePreview() {
  if (liveRectanglePreview) {
    liveRectanglePreview.remove();
    liveRectanglePreview = null;
  }
}

export function createRectangle(
  width?: number,
  height?: number,
  unit?: "in" | "cm",
  pos?: paper.Point
): paper.Path | null {
  if (!paperScope || !paperScope.project) return null;

  pushHistory();
  const u = unit || settings.rectangleUnit || "in";
  const ppi = u === "in" ? 96 : 96 / 2.54;
  const w = width !== undefined ? width : parseFloat(settings.rectangleWidth) || 4;
  const h = height !== undefined ? height : parseFloat(settings.rectangleHeight) || 4;
  const wPx = Math.max(1, w * ppi);
  const hPx = Math.max(1, h * ppi);

  const center = pos || getWorkspaceCenter();
  const from = new paperScope.Point(center.x - wPx / 2, center.y - hPx / 2);
  const to = new paperScope.Point(center.x + wPx / 2, center.y + hPx / 2);

  const rect = new paperScope.Path.Rectangle(from, to);
  rect.strokeColor = new paperScope.Color(0, 0, 0);
  rect.strokeWidth = 1;
  rect.strokeScaling = false;
  rect.data = { isRectangle: true };
  rect.name = "Rectangle";

  const activeLayer = getActiveLayer();
  if (activeLayer) {
    activeLayer.addChild(rect);
  }

  paperScope.project.deselectAll();
  rect.selected = true;
  setActiveRectangleItem(rect);

  settings.rectangleWidth = w.toFixed(2);
  settings.rectangleHeight = h.toFixed(2);
  settings.rectangleUnit = u;
  saveSettings();
  return rect;
}

export function updateSelectedRectangleDimensions(widthVal?: number | string, heightVal?: number | string): paper.Path | null {
  if (widthVal !== undefined) {
    settings.rectangleWidth = typeof widthVal === "number" ? widthVal.toFixed(2) : widthVal;
  }
  if (heightVal !== undefined) {
    settings.rectangleHeight = typeof heightVal === "number" ? heightVal.toFixed(2) : heightVal;
  }

  const rect = getSelectedRectangleItem();
  if (rect && paperScope) {
    pushHistory();
    const u = settings.rectangleUnit || "in";
    const ppi = u === "in" ? 96 : 96 / 2.54;
    const w = Math.max(0.01, parseFloat(settings.rectangleWidth) || 0.01);
    const h = Math.max(0.01, parseFloat(settings.rectangleHeight) || 0.01);
    const wPx = w * ppi;
    const hPx = h * ppi;

    const topLeft = rect.bounds.topLeft;
    rect.removeSegments();
    rect.add(topLeft);
    rect.add(new paperScope.Point(topLeft.x + wPx, topLeft.y));
    rect.add(new paperScope.Point(topLeft.x + wPx, topLeft.y + hPx));
    rect.add(new paperScope.Point(topLeft.x, topLeft.y + hPx));
    rect.closed = true;

    updateLayoutSelectionBoxes();
    saveSettings();
    return rect;
  } else {
    return createRectangle();
  }
}

export function toggleRectangleUnit() {
  const oldUnit = settings.rectangleUnit || "in";
  const newUnit = oldUnit === "in" ? "cm" : "in";
  settings.rectangleUnit = newUnit;

  const rect = getSelectedRectangleItem();
  if (rect) {
    const ppi = newUnit === "in" ? 96 : 96 / 2.54;
    settings.rectangleWidth = (rect.bounds.width / ppi).toFixed(2);
    settings.rectangleHeight = (rect.bounds.height / ppi).toFixed(2);
  } else {
    const factor = newUnit === "cm" ? 2.54 : 1 / 2.54;
    const w = parseFloat(settings.rectangleWidth) || 4;
    const h = parseFloat(settings.rectangleHeight) || 4;
    settings.rectangleWidth = (w * factor).toFixed(2);
    settings.rectangleHeight = (h * factor).toFixed(2);
  }
  saveSettings();
}

export function deleteSelectedRectangle(): boolean {
  const rect = getSelectedRectangleItem();
  if (!rect) return false;
  pushHistory();
  rect.remove();
  activeRectangleItem = null;
  saveSettings();
  return true;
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
  if (activeStampItem && activeStampItem.data?.isStamp && activeStampItem.selected && activeStampItem.project === paperScope?.project) {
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
  if (w > 0 && l > 0) {
    const wPx = settings.fabricDimensions.unit === "in" ? w * 96 : (w / 2.54) * 96;
    const lPx = settings.fabricDimensions.unit === "in" ? l * 96 : (l / 2.54) * 96;
    return new paperScope!.Point(wPx / 2, lPx / 2);
  }
  if (paperScope && paperScope.project) {
    const active = getActiveLayer();
    const activeBounds = active ? getLayerContentBounds(active) : null;
    if (activeBounds && activeBounds.width > 0 && activeBounds.height > 0) {
      return activeBounds.center;
    }
  }
  return new paperScope!.Point(0, 0);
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
  return false;
}

export function isLayerVisible(layer: paper.Layer | null | undefined): boolean {
  if (!layer) return false;
  if (layer.visible === false) return false;
  if (settings.hiddenLayerNames?.includes(layer.name)) return false;
  return true;
}

export function setLayerVisible(layer: paper.Layer, visible: boolean) {
  pushHistory();
  layer.visible = visible;
  if (!settings.hiddenLayerNames) {
    settings.hiddenLayerNames = [];
  }
  if (!visible) {
    if (!settings.hiddenLayerNames.includes(layer.name)) {
      settings.hiddenLayerNames.push(layer.name);
    }
    for (const item of layer.children) {
      item.selected = false;
    }
    clearPathHandles();
  } else {
    settings.hiddenLayerNames = settings.hiddenLayerNames.filter(n => n !== layer.name);
  }
  saveSettings();
}

export function getSelectedLayers(): paper.Layer[] {
  if (!paperScope || !paperScope.project) return [];
  const active = getActiveLayer();
  return (active && isLayerVisible(active)) ? [active] : [];
}

function getItemsToTransform(): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];
  const targetLayers = getSelectedLayers();
  if (targetLayers.length === 0) return [];

  const selectedItems = paperScope.project.selectedItems.filter(
    (item) => targetLayers.includes(item.layer) && item.name !== 'fabricBoundary' && !item.data?.isHelper
  );

  if (selectedItems.length > 0) {
    const selectedSet = new Set(selectedItems);
    const topItems = new Set<paper.Item>();
    for (const item of selectedItems) {
      let top: paper.Item = item;
      let curr: paper.Item | null = item.parent;
      while (curr && !targetLayers.includes(curr as paper.Layer) && curr.className !== 'Layer' && curr.className !== 'Project') {
        if (selectedSet.has(curr)) {
          top = curr;
        }
        curr = curr.parent;
      }
      topItems.add(top);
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

function syncGrainlineDataInItem(rootItem: paper.Item) {
  if (!paperScope) return;
  const check = (i: paper.Item) => {
    if (i.data?.isGrainline && i instanceof paperScope!.Group) {
      const line = i.children.find(c => c.className === 'Path') as paper.Path;
      if (line && line.segments.length >= 2) {
        i.data.startPt = line.firstSegment.point.clone();
        i.data.endPt = line.lastSegment.point.clone();
      }
    }
  };
  check(rootItem);
  rootItem.getItems({ match: (i: paper.Item) => !!i.data?.isGrainline }).forEach(check);
}

export function flipHorizontal() {
  if (!paperScope || !paperScope.project) return;
  const items = getItemsToTransform();
  if (items.length === 0) return;
  pushHistory();
  const center = getWorkspaceCenter();
  items.forEach((item) => {
    item.scale(-1, 1, center);
    syncGrainlineDataInItem(item);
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
    syncGrainlineDataInItem(item);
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
    syncGrainlineDataInItem(item);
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

export interface LayerGrainInfo {
  glGroup: paper.Group | null;
  arrows: GrainlineArrowMode;
  oneWayVector: paper.Point | null;
  axisAngle: number | null;
}

export function getLayerGrainInfo(layer: paper.Layer): LayerGrainInfo {
  if (!paperScope) return { glGroup: null, arrows: "both", oneWayVector: null, axisAngle: null };

  const gls = layer.getItems({
    match: (i: paper.Item) => !!i.data?.isGrainline
  }) as paper.Group[];

  const singleArrowItems = layer.getItems({
    match: (i: paper.Item) => i.data?.grainlineArrows === "start" || i.data?.grainlineArrows === "end"
  }) as paper.Group[];

  if (gls.length === 0 && singleArrowItems.length === 0) {
    return { glGroup: null, arrows: "both", oneWayVector: null, axisAngle: null };
  }

  const primaryGl = gls.find(g => g.data?.grainlineArrows === "start" || g.data?.grainlineArrows === "end") || gls[0] || singleArrowItems[0];
  const line = primaryGl.children.find(c => c.className === 'Path') as paper.Path;
  const startPt: paper.Point | undefined = (line && line.segments.length >= 2) ? line.firstSegment.point : primaryGl.data?.startPt;
  const endPt: paper.Point | undefined = (line && line.segments.length >= 2) ? line.lastSegment.point : primaryGl.data?.endPt;

  if (!startPt || !endPt) {
    return { glGroup: primaryGl, arrows: "both", oneWayVector: null, axisAngle: null };
  }

  // Keep stored startPt/endPt fresh
  primaryGl.data.startPt = startPt.clone();
  primaryGl.data.endPt = endPt.clone();

  const arrows: GrainlineArrowMode = primaryGl.data?.grainlineArrows || "both";
  const dir = endPt.subtract(startPt);

  // Check if any item in the layer has a single arrow ("start" or "end")
  let oneWayVector: paper.Point | null = null;
  const oneWayItem = singleArrowItems[0] || ((arrows === "start" || arrows === "end") ? primaryGl : null);
  if (oneWayItem) {
    const owLine = oneWayItem.children.find(c => c.className === 'Path') as paper.Path;
    const sPt: paper.Point | undefined = (owLine && owLine.segments.length >= 2) ? owLine.firstSegment.point : oneWayItem.data?.startPt;
    const ePt: paper.Point | undefined = (owLine && owLine.segments.length >= 2) ? owLine.lastSegment.point : oneWayItem.data?.endPt;
    if (sPt && ePt) {
      oneWayVector = oneWayItem.data?.grainlineArrows === "start" ? sPt.subtract(ePt) : ePt.subtract(sPt);
    }
  }

  return {
    glGroup: primaryGl,
    arrows: oneWayVector ? (oneWayItem?.data?.grainlineArrows || arrows) : arrows,
    oneWayVector,
    axisAngle: dir.angle
  };
}

export function rotateLayerItems(layer: paper.Layer, angleDeg: number, pivot?: paper.Point) {
  if (!paperScope || Math.abs(angleDeg) < 1e-4) return;
  const realChildren = layer.children.filter(c => c.name !== 'fabricBoundary' && !c.data?.isHelper);
  if (realChildren.length === 0) return;

  let center = pivot;
  if (!center) {
    let bounds = realChildren[0].bounds.clone();
    for (let i = 1; i < realChildren.length; i++) {
      bounds = bounds.unite(realChildren[i].bounds);
    }
    center = bounds.center;
  }

  realChildren.forEach(child => {
    child.rotate(angleDeg, center!);
    syncGrainlineDataInItem(child);
  });
}

export function translateLayerItems(layer: paper.Layer, delta: paper.Point) {
  if (!paperScope || (Math.abs(delta.x) < 1e-4 && Math.abs(delta.y) < 1e-4)) return;
  const realChildren = layer.children.filter(c => c.name !== 'fabricBoundary' && !c.data?.isHelper);
  realChildren.forEach(child => {
    child.translate(delta);
    syncGrainlineDataInItem(child);
  });
}

export function getLayerContentBounds(layer: paper.Layer): paper.Rectangle | null {
  if (!paperScope || layer.visible === false) return null;
  const realChildren = layer.children.filter(c => c.name !== 'fabricBoundary' && !c.data?.isHelper && c.visible !== false);
  if (realChildren.length === 0) return null;
  let bounds = realChildren[0].bounds.clone();
  for (let i = 1; i < realChildren.length; i++) {
    bounds = bounds.unite(realChildren[i].bounds);
  }
  return bounds;
}

/**
 * Rotates a layer so its grainline is parallel to the fabric lengthwise grain.
 * - Cross-grain = "width" (horizontal): lengthwise grain is vertical (+90 deg, top-to-bottom).
 * - Cross-grain = "length" (vertical): lengthwise grain is horizontal (0 deg, or +90 deg top-to-bottom for single-arrow nap).
 * - Single-arrow grainlines ALWAYS point top-to-bottom (+90 deg in Paper.js where +Y is down).
 */
export function snapLayerToGrain(layer: paper.Layer): { hasOneWayArrow: boolean } {
  const info = getLayerGrainInfo(layer);
  if (info.axisAngle === null) return { hasOneWayArrow: false };

  const crossAxis = settings.fabricDimensions.crossGrainAxis || "width";
  // Lengthwise grain angle: if cross-grain is width (horizontal), lengthwise grain is vertical (90 deg, top-to-bottom).
  // If cross-grain is length (vertical), lengthwise grain is horizontal (0 deg).
  // However, if a piece has a single arrow, the user specified: "if the grainline only has one arrow, it needs to go from top to bottom. same with any others with only one arrow."
  if (info.oneWayVector) {
    const currentArrowAngle = info.oneWayVector.angle;
    const targetAngle = 90; // Top-to-bottom (+Y)
    let delta = targetAngle - currentArrowAngle;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    rotateLayerItems(layer, delta);
    return { hasOneWayArrow: true };
  }

  const targetAxisAngle = crossAxis === "width" ? 90 : 0;
  let delta = targetAxisAngle - info.axisAngle;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;

  // For two-headed or arrowless grainlines, snap to the nearest parallel direction (0 or 180 difference)
  if (!settings.fabricDimensions.directional) {
    if (delta > 90) delta -= 180;
    if (delta < -90) delta += 180;
  }

  rotateLayerItems(layer, delta);
  return { hasOneWayArrow: false };
}

export function snapSelectedPiecesToGrain() {
  if (!paperScope || !paperScope.project) return;
  const targetLayers = getSelectedLayers();
  if (targetLayers.length === 0) return;
  pushHistory();
  targetLayers.forEach(layer => snapLayerToGrain(layer));
  saveSettings();
}

export interface AutofitResult {
  placedCount: number;
  unplacedNames: string[];
  usedWidthPx: number;
  usedLengthPx: number;
}

export function autofitPieces(): AutofitResult {
  if (!paperScope || !paperScope.project) {
    return { placedCount: 0, unplacedNames: [], usedWidthPx: 0, usedLengthPx: 0 };
  }

  const layers = paperScope.project.layers.filter(
    l => l.name !== 'Background' &&
    isLayerVisible(l) &&
    !isLayerLocked(l) &&
    l.children.some(c => c.name !== 'fabricBoundary' && !c.data?.isHelper && c.visible !== false)
  );

  if (layers.length === 0 || settings.fabricDimensions.width <= 0 || settings.fabricDimensions.length <= 0) {
    return { placedCount: 0, unplacedNames: layers.map(l => l.name), usedWidthPx: 0, usedLengthPx: 0 };
  }

  pushHistory();

  const unit = settings.fabricDimensions.unit || "in";
  const ppi = unit === "in" ? 96 : 96 / 2.54;
  const fabricW = Math.max(1, settings.fabricDimensions.width * ppi);
  const fabricH = Math.max(1, settings.fabricDimensions.length * ppi);
  const gapVal = settings.fabricDimensions.gap ?? (unit === "in" ? 0.25 : 0.6);
  const gapPx = Math.max(0, gapVal * ppi);
  const isDirectional = !!settings.fabricDimensions.directional;

  // 1. Align each piece to grainline and determine whether 180° rotation is allowed
  interface PieceCandidate {
    layer: paper.Layer;
    allow180: boolean;
    area: number;
  }

  const pieces: PieceCandidate[] = [];
  for (const layer of layers) {
    const { hasOneWayArrow } = snapLayerToGrain(layer);
    const bounds = getLayerContentBounds(layer);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) continue;

    const allow180 = !hasOneWayArrow && !isDirectional;
    pieces.push({
      layer,
      allow180,
      area: bounds.width * bounds.height
    });
  }

  // Sort pieces largest-first for best packing
  pieces.sort((a, b) => b.area - a.area);

  // Choose grid resolution (~6px or scaled so grid is fast)
  const maxDim = Math.max(fabricW, fabricH, 960);
  const cellPx = Math.max(4, Math.ceil(maxDim / 260));
  const gridW = Math.max(1, Math.floor(fabricW / cellPx));
  const gridH = Math.max(1, Math.floor(fabricH / cellPx));
  const padCells = Math.ceil((gapPx / 2) / cellPx);

  const fabricGrid = new Uint8Array(gridW * gridH);

  // Extract closed or outer paths for true-shape rasterization
  const buildMask = (layer: paper.Layer): {
    mask: Uint8Array;
    mw: number;
    mh: number;
    bounds: paper.Rectangle;
  } => {
    const bounds = getLayerContentBounds(layer)!;
    const rawW = Math.max(1, Math.ceil(bounds.width / cellPx));
    const rawH = Math.max(1, Math.ceil(bounds.height / cellPx));
    const mw = rawW + padCells * 2;
    const mh = rawH + padCells * 2;
    const mask = new Uint8Array(mw * mh);

    const closedPaths = layer.getItems({
      match: (item: paper.Item) =>
        (item.className === 'Path' || item.className === 'CompoundPath') &&
        item.name !== 'fabricBoundary' &&
        !item.data?.isHelper &&
        !item.data?.isGrainline &&
        !item.data?.isNotch &&
        !item.data?.isCenterLine &&
        !item.data?.isMirrorLine &&
        ((item as paper.Path).closed || Math.abs((item as any).area || 0) > 100)
    }) as paper.PathItem[];

    if (closedPaths.length === 0) {
      // Fallback to bounding box mask
      mask.fill(1);
      return { mask, mw, mh, bounds };
    }

    // Sample interior/stroke on grid
    for (let r = 0; r < rawH; r++) {
      const py = bounds.top + (r + 0.5) * cellPx;
      for (let c = 0; c < rawW; c++) {
        const px = bounds.left + (c + 0.5) * cellPx;
        const pt = new paperScope!.Point(px, py);
        let occupied = false;
        for (const p of closedPaths) {
          if (p.bounds.contains(pt) && p.contains(pt)) {
            occupied = true;
            break;
          }
        }
        if (occupied) {
          // Dilate by padCells + 1 cell safety margin
          const dilate = padCells + 1;
          const rMin = Math.max(0, r + padCells - dilate);
          const rMax = Math.min(mh - 1, r + padCells + dilate);
          const cMin = Math.max(0, c + padCells - dilate);
          const cMax = Math.min(mw - 1, c + padCells + dilate);
          for (let dr = rMin; dr <= rMax; dr++) {
            const rowOff = dr * mw;
            for (let dc = cMin; dc <= cMax; dc++) {
              mask[rowOff + dc] = 1;
            }
          }
        }
      }
    }

    // Ensure at least some cells are marked even for thin/open shapes
    let anyMarked = false;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) { anyMarked = true; break; }
    }
    if (!anyMarked) {
      mask.fill(1);
    }

    return { mask, mw, mh, bounds };
  };

  const rotateMask180 = (mask: Uint8Array, mw: number, mh: number): Uint8Array => {
    const rotated = new Uint8Array(mw * mh);
    const len = mw * mh;
    for (let i = 0; i < len; i++) {
      rotated[len - 1 - i] = mask[i];
    }
    return rotated;
  };

  const findBestSpot = (mask: Uint8Array, mw: number, mh: number): { gx: number; gy: number; score: number } | null => {
    if (mw > gridW || mh > gridH) return null;
    const maxGx = gridW - mw;
    const maxGy = gridH - mh;

    for (let gy = 0; gy <= maxGy; gy++) {
      for (let gx = 0; gx <= maxGx; gx++) {
        let collision = false;
        for (let r = 0; r < mh && !collision; r++) {
          const mOff = r * mw;
          const fOff = (gy + r) * gridW + gx;
          for (let c = 0; c < mw; c++) {
            if (mask[mOff + c] && fabricGrid[fOff + c]) {
              collision = true;
              break;
            }
          }
        }
        if (!collision) {
          // Score favors top-most (smallest gy), then left-most (smallest gx)
          return { gx, gy, score: gy * gridW + gx };
        }
      }
    }
    return null;
  };

  const stampMask = (mask: Uint8Array, mw: number, mh: number, gx: number, gy: number) => {
    for (let r = 0; r < mh; r++) {
      const mOff = r * mw;
      const fOff = (gy + r) * gridW + gx;
      for (let c = 0; c < mw; c++) {
        if (mask[mOff + c]) {
          fabricGrid[fOff + c] = 1;
        }
      }
    }
  };

  let placedCount = 0;
  const unplacedNames: string[] = [];
  let maxRightPx = 0;
  let maxBottomPx = 0;
  let overflowCursorY = gapPx;

  for (const piece of pieces) {
    const { mask: mask0, mw, mh, bounds } = buildMask(piece.layer);
    const spot0 = findBestSpot(mask0, mw, mh);

    let chosenSpot = spot0;
    let chosenMask = mask0;
    let rotated180 = false;

    if (piece.allow180) {
      const mask180 = rotateMask180(mask0, mw, mh);
      const spot180 = findBestSpot(mask180, mw, mh);
      if (spot180 && (!chosenSpot || spot180.score < chosenSpot.score)) {
        chosenSpot = spot180;
        chosenMask = mask180;
        rotated180 = true;
      }
    }

    if (chosenSpot) {
      if (rotated180) {
        rotateLayerItems(piece.layer, 180, bounds.center);
      }
      const newBounds = getLayerContentBounds(piece.layer)!;
      const targetX = (chosenSpot.gx + padCells) * cellPx;
      const targetY = (chosenSpot.gy + padCells) * cellPx;
      translateLayerItems(piece.layer, new paperScope.Point(targetX - newBounds.left, targetY - newBounds.top));
      stampMask(chosenMask, mw, mh, chosenSpot.gx, chosenSpot.gy);
      placedCount++;
      maxRightPx = Math.max(maxRightPx, targetX + newBounds.width);
      maxBottomPx = Math.max(maxBottomPx, targetY + newBounds.height);
    } else {
      // Place unplaced piece neatly just to the right of the fabric rectangle so it's visible
      unplacedNames.push(piece.layer.name || "Piece");
      const newBounds = getLayerContentBounds(piece.layer)!;
      const targetX = fabricW + gapPx + 24;
      const targetY = overflowCursorY;
      translateLayerItems(piece.layer, new paperScope.Point(targetX - newBounds.left, targetY - newBounds.top));
      overflowCursorY += newBounds.height + gapPx + 16;
    }
  }

  saveSettings();
  return {
    placedCount,
    unplacedNames,
    usedWidthPx: maxRightPx,
    usedLengthPx: maxBottomPx
  };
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

export function resolveSeamSourcePath(item: paper.Path): paper.Path {
  if (!paperScope || !item.data?.isSeamAllowance) return item;
  const linkId = item.data.seamLinkId;
  const srcId = item.data.sourcePathId;
  if (linkId) {
    const byLink = paperScope.project.getItem({
      match: (i: paper.Item) => i.className === 'Path' && !i.data?.isSeamAllowance && i.data?.seamLinkId === linkId
    });
    if (byLink) return byLink as paper.Path;
  }
  if (srcId !== undefined) {
    const byId = paperScope.project.getItem({
      match: (i: paper.Item) => i.className === 'Path' && !i.data?.isSeamAllowance && i.id === srcId
    });
    if (byId) return byId as paper.Path;
  }
  // Fallback: look for sibling non-SA path in the same Group
  if (item.parent && item.parent.className === 'Group') {
    const sibling = item.parent.children.find(
      c => c !== item && c.className === 'Path' && !c.data?.isSeamAllowance && !c.data?.isNotch && !c.data?.isHelper
    );
    if (sibling) return sibling as paper.Path;
  }
  return item;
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

  if (actualPath.data?.isSeamAllowance) {
    actualPath = resolveSeamSourcePath(actualPath);
    if (actualPath.data?.isSeamAllowance) return null;
  }

  const seamLinkId = actualPath.data?.seamLinkId || ('sa_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));

  // Preserve or merge existing segment overrides if not explicitly passed
  const existingOverrides: Record<number, number> = segmentOverrides || actualPath.data?.segmentOverrides || {};

  // Remove existing seam allowance if present (by seamLinkId, sourcePathId, or sibling in group)
  const existingSAs = paperScope.project.getItems({
    match: (i: paper.Item) =>
      !!i.data?.isSeamAllowance &&
      (
        (seamLinkId && i.data?.seamLinkId === seamLinkId) ||
        i.data?.sourcePathId === actualPath.id ||
        (actualPath.parent && actualPath.parent.className === 'Group' && i.parent === actualPath.parent)
      )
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
  saPath.data = { isSeamAllowance: true, sourcePathId: actualPath.id, seamLinkId };

  const pathGroup = getOrCreateGroupForPath(actualPath);
  pathGroup.addChild(saPath);

  actualPath.data = {
    ...(actualPath.data || {}),
    seamAllowancePathId: saPath.id,
    seamLinkId,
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
  const linkId = activeSeamAllowancePath.data?.seamLinkId;
  if (activeSeamAllowancePath.data?.seamAllowancePathId) {
    const existing = paperScope.project.getItem({
      match: (item: paper.Item) => item.id === activeSeamAllowancePath!.data.seamAllowancePathId
    });
    if (existing) existing.remove();
  }

  // Also remove by seamLinkId, sourcePathId, or sibling in group in case id changed
  const bySource = paperScope.project.getItems({
    match: (item: paper.Item) =>
      !!item.data?.isSeamAllowance &&
      (
        (linkId && item.data?.seamLinkId === linkId) ||
        item.data?.sourcePathId === activeSeamAllowancePath!.id ||
        (activeSeamAllowancePath!.parent && activeSeamAllowancePath!.parent.className === 'Group' && item.parent === activeSeamAllowancePath!.parent)
      )
  });
  bySource.forEach(item => item.remove());

  delete activeSeamAllowancePath.data.seamAllowancePathId;
  delete activeSeamAllowancePath.data.seamLinkId;
  delete activeSeamAllowancePath.data.segmentOverrides;

  clearSeamSegmentHighlight();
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
  const selectedSet = new Set(selectedItems);
  const topItems = new Set<paper.Item>();
  for (const item of selectedItems) {
    let top: paper.Item = item;
    let curr: paper.Item | null = item.parent;
    while (curr && curr.className !== 'Layer' && curr.className !== 'Project') {
      if (selectedSet.has(curr)) {
        top = curr;
      }
      curr = curr.parent;
    }
    topItems.add(top);
  }

  topItems.forEach(item => {
    targetLayer!.addChild(item);
  });

  targetLayer.activate();
  settings.activeLayerName = targetLayer.name;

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

export interface EditGuideline {
  points: [{ x: number; y: number }, { x: number; y: number }];
  distance: string;
  unit: "in" | "cm";
  arrowEndIndex: 0 | 1;
}

export interface EditSettings {
  zoom: number;
  panX: number;
  panY: number;

  paperJSON?: string;
  activeLayerName?: string;
  hiddenLayerNames?: string[];

  activeTool: "select" | "node" | "trace" | "rectangle" | "notch" | "grainline" | "guideline" | "text" | "stamp" | "seam_allowance" | "mirror" | "duplicate" | "alter" | "layout";
  duplicateMode?: "duplicate" | "linked_mirror" | "unfold" | "mirror_line";
  selectTarget?: "path" | "segment";
  selectTool?: "pointer" | "lasso" | "box";
  layoutMultiSelect?: boolean;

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

  traceArrowMode: "none" | "end" | "both";
  traceIsGrainline: boolean;
  guidelines: EditGuideline[];
  selectedGuidelineIndex: number;

  rectangleWidth: string;
  rectangleHeight: string;
  rectangleUnit: "in" | "cm";

  currentStampIcon: string;
  stampSize: number;
  stampRotation: number;
  notchType: number;
  grainlineArrows: GrainlineArrowMode;
  currentText: string;
  textFontSize: number;
  textRotation: number;

  seamAllowanceDistance: string;
  seamAllowanceUnit: "in" | "cm";

  fabricDimensions: {
    width: number;
    length: number;
    unit: "in" | "cm";
    crossGrainAxis?: "width" | "length";
    directional?: boolean;
    gap?: number;
  };
}

export const defaultSettings: EditSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  hiddenLayerNames: [],
  
  activeTool: "select",
  duplicateMode: "duplicate",
  selectTarget: "path",
  selectTool: "pointer",
  layoutMultiSelect: false,

  groups: [],
  activeGroupId: null,
  selectedLineIndex: -1,
  selectedTextIndex: -1,
  selectedStampIndex: -1,
  selectedNotchIndex: -1,
  isAddingPoint: false,
  currentTracePoints: [],

  traceArrowMode: "none",
  traceIsGrainline: false,
  guidelines: [],
  selectedGuidelineIndex: -1,

  rectangleWidth: "4.00",
  rectangleHeight: "4.00",
  rectangleUnit: "in",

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

  fabricDimensions: {
    width: 0,
    length: 0,
    unit: "in",
    crossGrainAxis: "width",
    directional: false,
    gap: 0.25,
  },
};

export const settings: EditSettings = JSON.parse(JSON.stringify(defaultSettings));

export interface HistoryEntry {
  stateStr: string;
  label: string;
}

let historyStack: HistoryEntry[] = [];
let historyIndex = -1;

function purgeHelperAndBackgroundItems() {
  if (!paperScope || !paperScope.project) return;
  const bgLayers = paperScope.project.layers.filter(l => l.name === 'Background');
  bgLayers.forEach(l => l.remove());
  const staleHelpers = paperScope.project.getItems({
    match: (i: paper.Item) => i.name === 'fabricBoundary' || !!i.data?.isHelper
  });
  staleHelpers.forEach(i => i.remove());
}

function getDefaultActionLabel(tool: string): string {
  switch (tool) {
    case "select": return "Move Selection";
    case "node": return "Edit Nodes";
    case "trace": return "Pen Line";
    case "rectangle": return "Rectangle";
    case "notch": return "Add Notch";
    case "guideline": return "Guideline";
    case "text": return "Text Label";
    case "stamp": return "Stamp";
    case "seam_allowance": return "Seam Allowance";
    case "duplicate": return "Duplicate Piece";
    case "alter": return "Alteration";
    case "layout": return "Fabric Layout";
    default: return "Edit Action";
  }
}

export function pushHistory(actionLabel?: string) {
  clearSeamSegmentHighlight();
  clearTraceNodeMarkers();
  clearPathHandles();
  clearLayoutSelectionBoxes();
  if (paperScope && paperScope.project) {
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer && activeLayer.name !== 'Background') {
      settings.activeLayerName = activeLayer.name;
    }
    const bgLayers = paperScope.project.layers.filter(l => l.name === 'Background');
    bgLayers.forEach(l => l.remove());
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    bgLayers.forEach(l => {
      paperScope!.project.insertLayer(0, l);
    });
  }
  
  const label = actionLabel || getDefaultActionLabel(settings.activeTool);
  const stateStr = JSON.stringify(settings);
  if (historyIndex >= 0 && historyStack[historyIndex] && historyStack[historyIndex].stateStr === stateStr) return;
  historyStack = historyStack.slice(0, historyIndex + 1);
  historyStack.push({ stateStr, label });
  if (historyStack.length > 50) historyStack.shift();
  historyIndex = historyStack.length - 1;
  if (settings.activeTool === "layout") {
    updateLayoutSelectionBoxes();
  }
  saveSettings();
}

export function undo(): boolean {
  if (historyIndex > 0) {
    historyIndex--;
    const snapshot = JSON.parse(historyStack[historyIndex].stateStr);
    Object.assign(settings, snapshot);
    if (settings.paperJSON && paperScope) {
      paperScope.project.clear();
      paperScope.project.importJSON(settings.paperJSON);
      purgeHelperAndBackgroundItems();
      for (const l of paperScope.project.layers) {
        l.locked = isLayerLocked(l);
        l.visible = isLayerVisible(l);
      }
    }
    clearTraceNodeMarkers();
    clearPathHandles();
    if (settings.activeTool === "layout") {
      updateLayoutSelectionBoxes();
    } else {
      clearLayoutSelectionBoxes();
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
    const snapshot = JSON.parse(historyStack[historyIndex].stateStr);
    Object.assign(settings, snapshot);
    if (settings.paperJSON && paperScope) {
      paperScope.project.clear();
      paperScope.project.importJSON(settings.paperJSON);
      purgeHelperAndBackgroundItems();
      for (const l of paperScope.project.layers) {
        l.locked = isLayerLocked(l);
        l.visible = isLayerVisible(l);
      }
    }
    clearTraceNodeMarkers();
    clearPathHandles();
    if (settings.activeTool === "layout") {
      updateLayoutSelectionBoxes();
    } else {
      clearLayoutSelectionBoxes();
    }
    saveSettings();
    return true;
  }
  return false;
}

export function goToHistoryIndex(targetIndex: number): boolean {
  if (targetIndex < 0 || targetIndex >= historyStack.length || targetIndex === historyIndex) {
    return false;
  }
  historyIndex = targetIndex;
  const snapshot = JSON.parse(historyStack[historyIndex].stateStr);
  Object.assign(settings, snapshot);
  if (settings.paperJSON && paperScope) {
    paperScope.project.clear();
    paperScope.project.importJSON(settings.paperJSON);
    purgeHelperAndBackgroundItems();
    for (const l of paperScope.project.layers) {
      l.locked = isLayerLocked(l);
      l.visible = isLayerVisible(l);
    }
  }
  clearTraceNodeMarkers();
  clearPathHandles();
  if (settings.activeTool === "layout") {
    updateLayoutSelectionBoxes();
  } else {
    clearLayoutSelectionBoxes();
  }
  saveSettings();
  return true;
}

export function resetHistory(initialLabel = "Initial") {
  historyStack = [{ stateStr: JSON.stringify(settings), label: initialLabel }];
  historyIndex = 0;
}

export function getHistoryList(): { label: string; index: number; isCurrent: boolean }[] {
  return historyStack.map((item, idx) => ({
    label: item.label,
    index: idx,
    isCurrent: idx === historyIndex
  }));
}


export function deleteSelected() {
  if (!paperScope || !paperScope.project) return;
  const itemsToDelete = paperScope.project.selectedItems.filter(
    (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper && !isLayerLocked(item.layer)
  );
  if (itemsToDelete.length === 0) return;

  pushHistory();
  const selectedSet = new Set(itemsToDelete);
  const topItems = new Set<paper.Item>();
  for (const item of itemsToDelete) {
    let top: paper.Item = item;
    let curr: paper.Item | null = item.parent;
    while (curr && curr.className !== 'Layer' && curr.className !== 'Project') {
      if (selectedSet.has(curr)) {
        top = curr;
      }
      curr = curr.parent;
    }
    topItems.add(top);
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
    const selectedSet = new Set(selected);
    const topItems = new Set<paper.Item>();
    for (const item of selected) {
      let top: paper.Item = item;
      let curr: paper.Item | null = item.parent;
      while (curr && curr.className !== 'Layer' && curr.className !== 'Project') {
        if (selectedSet.has(curr)) {
          top = curr;
        }
        curr = curr.parent;
      }
      topItems.add(top);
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

function getUniqueLayerName(baseName: string): string {
  if (!paperScope || !paperScope.project) return baseName;
  const existing = new Set(paperScope.project.layers.map(l => l.name));
  if (!existing.has(baseName)) return baseName;
  let idx = 2;
  while (existing.has(`${baseName} (${idx})`)) {
    idx++;
  }
  return `${baseName} (${idx})`;
}

export function duplicateSelection(item?: paper.Item): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];

  let sourceLayer: paper.Layer | null = null;
  if (item) {
    sourceLayer = item instanceof paperScope.Layer ? item : item.layer;
  }
  if (!sourceLayer || sourceLayer.name === 'Background') {
    const selectedLayers = getSelectedLayers();
    sourceLayer = selectedLayers[0] || getActiveLayer();
  }
  if (!sourceLayer || sourceLayer.name === 'Background') return [];

  const sourceItems = sourceLayer.children.filter(
    c => c.name !== 'fabricBoundary' && !c.data?.isHelper
  );
  if (sourceItems.length === 0) return [];

  const sourceBounds = getLayerContentBounds(sourceLayer);
  if (!sourceBounds) return [];

  pushHistory();
  paperScope.project.deselectAll();

  const newLayer = new paperScope.Layer();
  newLayer.name = getUniqueLayerName(`${sourceLayer.name || "Group"} Copy`);
  newLayer.activate();
  settings.activeLayerName = newLayer.name;

  const offsetDistance = 24;
  const pivot = sourceBounds.center;
  const shiftX = sourceBounds.width + offsetDistance;

  const duplicated: paper.Item[] = [];
  sourceItems.forEach(it => {
    const clone = it.clone({ insert: false });
    newLayer.addChild(clone);
    clone.scale(-1, 1, pivot);
    clone.translate(new paperScope!.Point(shiftX, 0));
    syncGrainlineDataInItem(clone);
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

  let sourceLayer: paper.Layer | null = null;
  if (item) {
    sourceLayer = item instanceof paperScope.Layer ? item : item.layer;
  }
  if (!sourceLayer || sourceLayer.name === 'Background') {
    const selectedLayers = getSelectedLayers();
    sourceLayer = selectedLayers[0] || getActiveLayer();
  }
  if (!sourceLayer || sourceLayer.name === 'Background') return null;

  const sourceItems = sourceLayer.children.filter(
    c => c.name !== 'fabricBoundary' && !c.data?.isHelper
  );
  if (sourceItems.length === 0) return null;

  const sourceBounds = getLayerContentBounds(sourceLayer);
  if (!sourceBounds) return null;

  pushHistory();

  const newLayer = new paperScope.Layer();
  newLayer.name = getUniqueLayerName(`${sourceLayer.name || "Group"} Mirror`);
  newLayer.activate();
  settings.activeLayerName = newLayer.name;

  const offsetDistance = 24;
  const pivot = sourceBounds.center;
  const shiftX = sourceBounds.width + offsetDistance;

  let firstClone: paper.Item | null = null;

  sourceItems.forEach(target => {
    const linkedGroupId = 'link_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const clone = target.clone({ insert: false });
    newLayer.addChild(clone);

    clone.scale(-1, 1, pivot);
    clone.translate(new paperScope!.Point(shiftX, 0));
    syncGrainlineDataInItem(clone);

    target.data = { ...(target.data || {}), linkedGroupId, linkedPartnerId: clone.id, isLinkedOriginal: true };
    clone.data = { ...(clone.data || {}), linkedGroupId, linkedPartnerId: target.id, isLinkedClone: true };

    const isPath = (i: paper.Item) => i.className === 'Path' || i.className === 'CompoundPath';
    const targetPaths = isPath(target) ? [target as paper.Path] : (target.getItems({ match: isPath }) as paper.Path[]);
    const clonePaths = isPath(clone) ? [clone as paper.Path] : (clone.getItems({ match: isPath }) as paper.Path[]);
    for (let i = 0; i < Math.min(targetPaths.length, clonePaths.length); i++) {
      const p1 = targetPaths[i];
      const p2 = clonePaths[i];
      p1.data = { ...(p1.data || {}), linkedGroupId, linkedPartnerId: p2.id, isLinkedOriginal: true };
      p2.data = { ...(p2.data || {}), linkedGroupId, linkedPartnerId: p1.id, isLinkedClone: true };
    }

    if (!firstClone) firstClone = clone;
  });

  paperScope.project.deselectAll();
  if (firstClone) (firstClone as paper.Item).selected = true;

  clearPathHandles();
  updatePathHandles();
  saveSettings();
  return firstClone;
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
    clearLayoutSelectionBoxes();
    const activeLayer = paperScope.project.activeLayer;
    if (activeLayer && activeLayer.name !== 'Background') {
      settings.activeLayerName = activeLayer.name;
    }
    const bgLayers = paperScope.project.layers.filter(l => l.name === 'Background');
    bgLayers.forEach(l => l.remove());
    settings.paperJSON = paperScope.project.exportJSON({ asString: true });
    bgLayers.forEach(l => {
      paperScope!.project.insertLayer(0, l);
    });
    if (prevHandlesPath && !prevHandlesPath.isDestroyed) {
      updatePathHandles(prevHandlesPath);
    }
    if (settings.activeTool === "layout") {
      updateLayoutSelectionBoxes();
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
      purgeHelperAndBackgroundItems();
      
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
        l.visible = isLayerVisible(l);
      }
    } else {
      console.warn("[loadSettings] Missing paperScope or paperJSON in settings.");
    }
  } else {
    console.log("[loadSettings] No saved editSettings found, using defaults.");
    Object.assign(settings, JSON.parse(JSON.stringify(defaultSettings)));
    if (paperScope) paperScope.project.clear();
  }
  resetHistory("Initial");
}

export function exportSVG(): string {
  if (!paperScope || !paperScope.project) return "";

  clearTraceNodeMarkers();
  clearPathHandles();
  clearSeamSegmentHighlight();
  clearLayoutSelectionBoxes();

  const excludedItems: { item: paper.Item; parent: paper.Item | null; index: number }[] = [];
  paperScope.project.getItems({ match: () => true }).forEach((item: paper.Item) => {
    if (item.name === 'fabricBoundary' || item.data?.isHelper) {
      excludedItems.push({
        item,
        parent: item.parent,
        index: item.parent ? item.parent.children.indexOf(item) : -1
      });
      item.remove();
    } else if (item.className === 'Path' || item.className === 'CompoundPath' || item.className === 'Shape') {
      if (!item.strokeColor && !item.fillColor) {
        item.strokeColor = new paperScope!.Color('black');
        item.strokeWidth = 1;
      }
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

  // Preserve exact layer/group names on top-level groups and remove Background group
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svg, "image/svg+xml");
    if (doc.documentElement) {
      doc.querySelectorAll('g[id="Background"]').forEach(el => el.remove());

      const realLayers = paperScope.project.layers.filter(
        l => l.name !== "Background" && l.children.filter(c => !c.data?.isHelper && c.name !== 'fabricBoundary').length > 0
      );
      const topGroups = Array.from(doc.documentElement.children).filter(
        el => el.tagName.toLowerCase() === 'g'
      );
      topGroups.forEach((g, idx) => {
        if (idx < realLayers.length) {
          const layerName = realLayers[idx].name;
          if (layerName) {
            g.setAttribute("id", layerName);
            g.setAttribute("data-group-name", layerName);
          }
        }
      });
      svg = new XMLSerializer().serializeToString(doc);
    }
  } catch (e) {
    console.warn("Could not post-process exported SVG with DOMParser:", e);
  }

  return svg;
}

export function unpackImportedSvgLayers(importedRoot: paper.Item, fallbackName: string): paper.Layer[] {
  if (!paperScope || !paperScope.project) return [];
  const project = paperScope.project;

  const childGroups = importedRoot.children
    ? (importedRoot.children.filter(
        c => c.className === "Group" && c.name !== "Background"
      ) as paper.Group[])
    : [];

  const createdLayers: paper.Layer[] = [];

  if (childGroups.length > 0) {
    childGroups.forEach((group, idx) => {
      const groupName = group.name || (group.data && group.data.groupName) || `Group ${idx + 1}`;
      const layer = new paperScope!.Layer({ name: groupName });
      const children = [...group.children];
      children.forEach(child => {
        layer.addChild(child);
      });
      createdLayers.push(layer);
    });

    const remainingChildren = [...(importedRoot.children || [])].filter(
      c => c.className !== "Group" &&
           c.name !== "fabricBoundary" &&
           !c.data?.isHelper &&
           !c.clipMask &&
           !(c.className === 'Shape' && !c.strokeColor && !c.fillColor) &&
           (c.strokeColor || c.fillColor || (c.className === 'Path' && (c as paper.Path).segments?.length > 0))
    );
    if (remainingChildren.length > 0) {
      const looseLayer = new paperScope.Layer({ name: fallbackName || "Imported Items" });
      remainingChildren.forEach(child => {
        if (!child.strokeColor && !child.fillColor) {
          child.strokeColor = new paperScope!.Color('black');
          child.strokeWidth = 1;
        }
        looseLayer.addChild(child);
      });
      createdLayers.push(looseLayer);
    }

    if (importedRoot.parent) importedRoot.remove();
  } else {
    const targetLayer = new paperScope.Layer({ name: fallbackName || "Base Pattern" });
    const children = [...(importedRoot.children || [importedRoot])];
    children.forEach(child => {
      if (child !== importedRoot) {
        if (!child.strokeColor && !child.fillColor) {
          child.strokeColor = new paperScope!.Color('black');
          child.strokeWidth = 1;
        }
        targetLayer.addChild(child);
      }
    });
    if (importedRoot.parent) importedRoot.remove();
    createdLayers.push(targetLayer);
  }

  // Remove any empty layers left behind (such as Paper.js initial default layer)
  const emptyLayers = project.layers.filter(
    l => !createdLayers.includes(l) && l.name !== "Background" && l.children.length === 0
  );
  emptyLayers.forEach(l => l.remove());

  if (createdLayers.length > 0) {
    createdLayers[0].activate();
    settings.activeLayerName = createdLayers[0].name;
  }

  return createdLayers;
}

export function prepareSvgForPaperImport(svgText: string): { svg: string; wPx: number | null; hPx: number | null; viewBoxStr: string | null } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  const svgEl = doc.documentElement;
  if (!svgEl) return { svg: svgText, wPx: null, hPx: null, viewBoxStr: null };

  const viewBoxStr = svgEl.getAttribute("viewBox");
  const widthStr = svgEl.getAttribute("width") || "";
  const heightStr = svgEl.getAttribute("height") || "";

  // 0. Preserve group names from data-group-name or inkscape:label
  Array.from(doc.querySelectorAll("g")).forEach(g => {
    const groupName = g.getAttribute("data-group-name") || g.getAttribute("inkscape:label");
    if (groupName) {
      g.setAttribute("id", groupName);
    }
  });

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

export function selectItemsInPath(selectionPath: paper.Path): paper.Item[] {
  if (!paperScope || !paperScope.project) return [];

  const targetLayers = getSelectedLayers();
  const activeLayer = getActiveLayer();

  const isItemEligible = (item: paper.Item): boolean => {
    if (item === selectionPath) return false;

    let curr: paper.Item | null = item;
    while (curr) {
      if (curr.data?.isHelper || curr.name === 'fabricBoundary') return false;
      curr = curr.parent;
    }

    if (!item.layer || isLayerLocked(item.layer) || !isLayerVisible(item.layer) || item.layer.name === 'Background') {
      return false;
    }

    if (targetLayers.length > 0) {
      if (!targetLayers.includes(item.layer)) return false;
    } else if (activeLayer && item.layer !== activeLayer) {
      return false;
    }

    return true;
  };

  const isItemWithinSelection = (item: paper.Item): boolean => {
    if (item.className === 'Layer' || item.className === 'Group') {
      return false;
    }

    if (item.parent && item.parent.className === 'CompoundPath') {
      return false;
    }

    if (item.className === 'Path' || item.className === 'CompoundPath') {
      const pathItem = item as paper.PathItem;
      if (selectionPath.intersects(pathItem) || selectionPath.contains(pathItem.bounds.center)) {
        return true;
      }
      if (item.className === 'Path') {
        const p = item as paper.Path;
        if (p.segments && p.segments.some((s) => selectionPath.contains(s.point))) {
          return true;
        }
        if (p.closed && selectionPath.firstSegment && p.contains(selectionPath.firstSegment.point)) {
          return true;
        }
      } else if (item.className === 'CompoundPath') {
        const cp = item as paper.CompoundPath;
        if (cp.children && cp.children.some((c) => (c as paper.Path).segments?.some((s) => selectionPath.contains(s.point)))) {
          return true;
        }
        if (selectionPath.firstSegment && cp.contains(selectionPath.firstSegment.point)) {
          return true;
        }
      }
      return false;
    }

    if (
      item.className === 'PointText' ||
      item.className === 'Raster' ||
      item.className === 'Shape'
    ) {
      const b = item.bounds;
      if (!b || (b.width === 0 && b.height === 0)) {
        if (item.className === 'PointText') {
          const pt = (item as paper.PointText).point;
          return pt ? selectionPath.contains(pt) : false;
        }
        return false;
      }

      if (
        selectionPath.contains(b.center) ||
        selectionPath.contains(b.topLeft) ||
        selectionPath.contains(b.topRight) ||
        selectionPath.contains(b.bottomLeft) ||
        selectionPath.contains(b.bottomRight) ||
        (selectionPath.firstSegment && b.contains(selectionPath.firstSegment.point))
      ) {
        return true;
      }

      if (item.className === 'PointText') {
        const pt = (item as paper.PointText).point;
        if (pt && selectionPath.contains(pt)) return true;
      }

      const tempRect = new paperScope!.Path.Rectangle(b);
      const intersects = selectionPath.intersects(tempRect);
      tempRect.remove();
      return intersects;
    }

    return false;
  };

  const matchedItems = paperScope.project.getItems({
    match: (item: paper.Item) => isItemEligible(item) && isItemWithinSelection(item)
  });

  matchedItems.forEach((item) => {
    let target = item;
    if (item.parent && (item.parent.data?.isGrainline || item.parent.data?.isStamp)) {
      target = item.parent;
    }
    target.selected = true;
  });

  updatePathHandles();
  return matchedItems;
}

