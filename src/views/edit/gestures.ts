import * as Engine from "@/views/edit/engine";

import { setupWorkspaceGestures } from "@/lib/workspace";
import { Point } from "@/lib/canvas-utils";
import { findClosestT, getBezierPoint, splitLineAtT } from "@/lib/math/bezier";
import { offsetPath, parseDistanceToPixels, movePathVertex, getPieceBounds } from "@/lib/math/geometry";
import { getMagnifierPosition } from "@/lib/magnifier";
import { findConnectedPath } from "@/lib/math/intersection";

export interface EditInteractionDeps {
  workspace: HTMLElement;
  magnifier: HTMLElement;
  magContent: HTMLElement;
  refreshView: () => void;
  refreshUI?: () => void;
  updateTransform: () => void;
}

export function setupEditGestures(deps: EditInteractionDeps) {
  const { workspace, magnifier, magContent, refreshView, updateTransform } = deps;
  const s = Engine.settings;

  let isDraggingElement = false;

  const getCanvasPt = (e: PointerEvent): Point => {
    const r = workspace.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const getDocPt = (canvasPt: Point): Point => {
    const dx = (canvasPt.x - s.panX) / s.zoom;
    const dy = (canvasPt.y - s.panY) / s.zoom;
    return { x: dx, y: dy };
  };

  const getGroupPt = (docPt: Point, group: Engine.PatternGroup | null | undefined): Point => {
    if (!group) return docPt;

    let ox = 0, oy = 0;
    if (group.clipSrc) {
      const svgMatch = group.clipSrc.match(/viewBox=["']\s*[\-\d\.]+[,\s]+[\-\d\.]+[,\s]+([\-\d\.]+)[,\s]+([\-\d\.]+)\s*["']/);
      if (svgMatch) {
        ox = parseFloat(svgMatch[1]) / 2;
        oy = parseFloat(svgMatch[2]) / 2;
      } else {
        const wMatch = group.clipSrc.match(/width=["']([\d\.]+)["']/);
        const hMatch = group.clipSrc.match(/height=["']([\d\.]+)["']/);
        if (wMatch && hMatch) {
          ox = parseFloat(wMatch[1]) / 2;
          oy = parseFloat(hMatch[1]) / 2;
        }
      }
    } else {
      const bounds = getPieceBounds(group as any);
      ox = bounds.cx;
      oy = bounds.cy;
    }

    let x = docPt.x - group.x - ox;
    let y = docPt.y - group.y - oy;

    if (group.rotation !== 0) {
      const rad = (-group.rotation * Math.PI) / 180;
      const c = Math.cos(rad);
      const sn = Math.sin(rad);
      const nx = x * c - y * sn;
      const ny = x * sn + y * c;
      x = nx;
      y = ny;
    }

    if (group.scaleX !== 1 && group.scaleX !== 0) x /= group.scaleX;
    if (group.scaleY !== 1 && group.scaleY !== 0) y /= group.scaleY;

    x += ox;
    y += oy;

    return { x, y };
  };

  let isPanning = false;
  const workspaceState = {
    get panX() { return s.panX || 0; },
    set panX(v) { s.panX = isFinite(v) ? v : 0; },
    get panY() { return s.panY || 0; },
    set panY(v) { s.panY = isFinite(v) ? v : 0; },
    get zoomScale() { return s.zoom || 1; },
    set zoomScale(v) { s.zoom = (isFinite(v) && v > 0) ? v : 1; },
    get isPanning() { return isPanning; },
    set isPanning(v) { isPanning = v; }
  };

  const cleanupGestures = setupWorkspaceGestures({
    workspace,
    getState: () => workspaceState,
    updateTransform,
    minZoom: 0.1,
    maxZoom: 10,
    isCustomDragging: () => {
      if (s.dragHandle) return "move";
      if (s.activeTool === "trace") return "crosshair";
      if (s.activeTool === "notch") return "crosshair";
      if (s.activeTool === "grainline") return "crosshair";
      if (s.activeTool === "text") return "crosshair";
      if (s.activeTool === "stamp") return "crosshair";
      return false;
    }
  }, {
    onPointerDown: (e) => {
      const target = e.target as SVGElement;
      if (!e.isPrimary) return false;

      const targetGroupId = target.getAttribute("data-piece-id") || target.getAttribute("data-group-id");
      if (targetGroupId && targetGroupId !== s.activeGroupId) {
        s.activeGroupId = targetGroupId;
      }

      const cPt = getCanvasPt(e);
      const docPt = getDocPt(cPt);
      if (s.isSelectingFoldLine) {
        if (target.classList.contains("trace-line-hit-target")) {
          const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
          const activeGroup = Engine.getActiveGroup();
          if (activeGroup && lineIdx >= 0 && lineIdx < activeGroup.lines.length) {
            const line = activeGroup.lines[lineIdx];
            Engine.setGroupFoldLine(activeGroup.id, {
              x1: line.x1,
              y1: line.y1,
              x2: line.x2,
              y2: line.y2,
              lineIndex: lineIdx,
            });
            s.isSelectingFoldLine = false;
            refreshView();
        if (deps.refreshUI) deps.refreshUI();
            return true;
          }
        }
        s.isSelectingFoldLine = false;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return true;
      }

      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) return true;
      const groupPt = getGroupPt(docPt, activeGroup);

      if (s.activeTool === "grainline") {
        if (target.classList.contains("handle")) {
          const handleType = target.getAttribute("data-handle-type") as any;
          const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
          if (lineIdx >= 0 && activeGroup.lines[lineIdx]?.isGrainline) {
            s.selectedLineIndex = lineIdx;
            s.dragHandle = handleType;
            Engine.pushHistory();
            isDraggingElement = true;
            return false;
          }
        }
        if (target.classList.contains("trace-line-hit-target")) {
          const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
          if (lineIdx >= 0 && activeGroup.lines[lineIdx]?.isGrainline) {
            s.selectedLineIndex = lineIdx;
            s.selectedPathId = null;
            s.grainlineArrows = activeGroup.lines[lineIdx].grainlineArrows || "end";
            refreshView();
        if (deps.refreshUI) deps.refreshUI();
            return false;
          }
        }

        if (!s.currentGrainlineStart) {
          s.currentGrainlineStart = { x: groupPt.x, y: groupPt.y };
          s.currentGrainlineHover = { x: groupPt.x, y: groupPt.y };
          Engine.pushHistory();
          isDraggingElement = true;
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return false;
        } else {
          const p1 = s.currentGrainlineStart;
          const p2 = groupPt;
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 5) {
            Engine.pushHistory();
            activeGroup.lines.push({
              x1: p1.x,
              y1: p1.y,
              x2: p2.x,
              y2: p2.y,
              isGrainline: true,
              grainlineArrows: s.grainlineArrows,
              grainlineLabel: "GRAINLINE",
            });
            s.selectedLineIndex = activeGroup.lines.length - 1;
            s.selectedPathId = null;
          }
          s.currentGrainlineStart = null;
          s.currentGrainlineHover = null;
          isDraggingElement = false;
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return false;
        }
      }

      if (s.activeTool === "select" && (s.selectTool === "lasso" || s.selectTool === "box")) {
        Engine.pushHistory();
        s.selectionPath = [groupPt];
        isDraggingElement = true;
        s.dragHandle = "lasso";
        if (!e.shiftKey) {
          s.selectedLineIndex = -1;
          s.selectedLineIndices = [];
          s.selectedPathId = null;
          s.selectedPathIds = [];
          s.selectedTextIndex = -1;
          s.selectedStampIndex = -1;
        }
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return true;
      }

      if (target.classList.contains("handle")) {
        const handleType = target.getAttribute("data-handle-type") as any;
        if (handleType === "vertex") {
          const vx = parseFloat(target.getAttribute("data-vertex-x") || "0");
          const vy = parseFloat(target.getAttribute("data-vertex-y") || "0");
          Engine.pushHistory();
          isDraggingElement = true;
          s.dragHandle = "vertex";
          (s as any).dragVertexPt = { x: vx, y: vy };
          return true;
        }
        const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
        if (lineIdx >= 0 && activeGroup.lines[lineIdx]) {
          s.selectedLineIndex = lineIdx;
          s.dragHandle = handleType;
          if (activeGroup.lines[lineIdx].isGrainline && (handleType === "control1" || handleType === "control2")) {
            s.dragHandle = null;
            return false;
          }
          Engine.pushHistory();
          isDraggingElement = true;
          return true;
        }
      }

      if (target.classList.contains("trace-text-hit-target")) {
        const textIdx = parseInt(target.getAttribute("data-text-index") || "-1");
        if (textIdx >= 0 && activeGroup.texts[textIdx]) {
          s.selectedLineIndex = -1;
          s.selectedPathId = null;
          s.selectedStampIndex = -1;
          s.selectedTextIndex = textIdx;
          if (s.activeTool === "select" || s.activeTool === "text") {
            s.dragHandle = "text";
          }
          s.activeTool = "text";
          s.currentText = activeGroup.texts[textIdx].text;
          s.textFontSize = activeGroup.texts[textIdx].fontSize;
          s.textRotation = activeGroup.texts[textIdx].rotation;
          Engine.pushHistory();
          isDraggingElement = true;
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return true;
        }
      }

      if (target.classList.contains("trace-stamp-hit-target")) {
        const stampIdx = parseInt(target.getAttribute("data-stamp-index") || "-1");
        if (stampIdx >= 0 && activeGroup.stamps[stampIdx]) {
          s.selectedLineIndex = -1;
          s.selectedPathId = null;
          s.selectedTextIndex = -1;
          s.selectedStampIndex = stampIdx;
          if (s.activeTool === "select" || s.activeTool === "stamp") {
            s.dragHandle = "stamp";
          }
          s.activeTool = "stamp";
          s.currentStampIcon = activeGroup.stamps[stampIdx].icon;
          s.stampSize = activeGroup.stamps[stampIdx].size;
          s.stampRotation = activeGroup.stamps[stampIdx].rotation;
          if (activeGroup.stamps[stampIdx].svgData) {
            s.importedSvgData = activeGroup.stamps[stampIdx].svgData!;
          }
          Engine.pushHistory();
          isDraggingElement = true;
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return true;
        }
      }

      if (s.isAddingPoint) return true;

      if (target.classList.contains("trace-line-hit-target")) {
        const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
        if (lineIdx >= 0 && activeGroup.lines[lineIdx]) {
          const line = activeGroup.lines[lineIdx];
          const pathId = line.pathId || null;

                    if (s.activeTool === "seam_allowance") {
            const { path } = findConnectedPath(activeGroup.lines, lineIdx);
            if (path.length > 0) {
              const currentTarget = pathId || `line-${lineIdx}`;
              if (s.previewSeamAllowancePathId === currentTarget) {
                // They clicked a segment of the path already in preview
                s.selectedLineIndex = lineIdx;
              } else {
                // Start preview mode for this path
                s.previewSeamAllowancePathId = currentTarget;
                s.previewSeamAllowanceDistances = {};
                s.selectedLineIndex = -1;
              }
              refreshView();
        if (deps.refreshUI) deps.refreshUI();
              if (deps.refreshUI) deps.refreshUI();
            }
            return true;
          }
          if (s.activeTool === "notch") {
            if (line.isGrainline) return false;
            const t = findClosestT(line, groupPt);
            Engine.pushHistory();
            if (!line.notches) line.notches = [];
            line.notches.push({ t, type: s.notchType });
            Engine.saveSettings();
            refreshView();
        if (deps.refreshUI) deps.refreshUI();
            return false;
          }
          s.selectedTextIndex = -1;
          s.selectedStampIndex = -1;

          if (s.selectTarget === "path") {
            if (!e.shiftKey) {
              s.selectedPathIds = [];
              s.selectedLineIndices = [];
            }
            if (pathId) {
              if (s.selectedPathIds && s.selectedPathIds.includes(pathId)) {
                s.selectedPathIds = s.selectedPathIds.filter(id => id !== pathId);
              } else {
                s.selectedPathIds = [...(s.selectedPathIds || []), pathId];
              }
              s.selectedPathId = null; // Use arrays going forward
            } else {
              s.selectedLineIndex = lineIdx;
            }
          } else {
            if (!e.shiftKey) {
              s.selectedPathIds = [];
              s.selectedLineIndices = [];
              s.selectedPathId = null;
            }
            if (s.selectedLineIndices && s.selectedLineIndices.includes(lineIdx)) {
              s.selectedLineIndices = s.selectedLineIndices.filter(id => id !== lineIdx);
            } else {
              s.selectedLineIndices = [...(s.selectedLineIndices || []), lineIdx];
            }
            s.selectedLineIndex = -1; // Use arrays going forward
          }

          if (s.activeTool === "select" || s.activeTool === "trace") {
            if (!line.isGrainline) {
              s.dragHandle = "line";
              Engine.pushHistory();
              isDraggingElement = true;
              refreshView();
        if (deps.refreshUI) deps.refreshUI();
              return true;
            }
          }

          if (line.isGrainline) {
            s.activeTool = "grainline";
            s.grainlineArrows = line.grainlineArrows || "end";
          }
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return false;
        }
      }

      if (s.activeTool === "trace") {
        return true;
      }

      if (s.activeTool === "text") {
        Engine.pushHistory();
        activeGroup.texts.push({
          x: groupPt.x, y: groupPt.y,
          text: s.currentText,
          fontSize: s.textFontSize,
          rotation: s.textRotation
        });
        s.selectedTextIndex = activeGroup.texts.length - 1;
        s.selectedLineIndex = -1;
        s.selectedStampIndex = -1;
        s.dragHandle = "text";
        s.activeTool = "select";
        Engine.pushHistory();
        isDraggingElement = true;
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return true;
      }

      if (s.activeTool === "stamp") {
        if (!s.currentStampIcon) return true;
        
        Engine.pushHistory();
        activeGroup.stamps.push({
          x: groupPt.x, y: groupPt.y,
          icon: s.currentStampIcon,
          size: s.stampSize,
          rotation: s.stampRotation,
          svgData: s.currentStampIcon === "svg-custom" ? s.importedSvgData : undefined
        });
        s.selectedStampIndex = activeGroup.stamps.length - 1;
        s.selectedLineIndex = -1;
        s.selectedTextIndex = -1;
        s.dragHandle = "stamp";
        Engine.pushHistory();
        isDraggingElement = true;
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return true;
      }

      if (s.activeTool === "select") {
        const bounds = getPieceBounds(activeGroup as any);
        const inBounds = groupPt.x >= bounds.minX && groupPt.x <= bounds.maxX && groupPt.y >= bounds.minY && groupPt.y <= bounds.maxY;
        if (inBounds) {
          Engine.pushHistory();
          isDraggingElement = true;
          s.dragHandle = "piece" as any;
          return true;
        }
      }

      if (s.selectedLineIndex >= 0 || s.selectedTextIndex >= 0 || s.selectedStampIndex >= 0 || s.selectedPathId || (s.selectedLineIndices && s.selectedLineIndices.length > 0) || (s.selectedPathIds && s.selectedPathIds.length > 0)) {
        s.selectedLineIndex = -1;
        s.selectedPathId = null;
        s.selectedLineIndices = [];
        s.selectedPathIds = [];
        s.selectedTextIndex = -1;
        s.selectedStampIndex = -1;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      }

      return true;
    },
    onDrag: (e, dx, dy) => {
      const cPt = getCanvasPt(e);
      const docPt = getDocPt(cPt);
      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) return false;
      const groupPt = getGroupPt(docPt, activeGroup);

      if (s.dragHandle === "piece") {
        const docDx = dx / s.zoom;
        const docDy = dy / s.zoom;
        activeGroup.x += docDx;
        activeGroup.y += docDy;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return false;
      }

      if (s.dragHandle === "lasso") {
        if (s.selectTool === "box" && s.selectionPath && s.selectionPath.length > 0) {
          s.selectionPath = [s.selectionPath[0], groupPt];
        } else if (s.selectionPath) {
          s.selectionPath.push(groupPt);
        }
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return false;
      }

      if (s.dragHandle === "vertex") {
        const oldPt = (s as any).dragVertexPt;
        if (oldPt) {
          movePathVertex(activeGroup.lines as any, oldPt, groupPt);
          (s as any).dragVertexPt = { x: groupPt.x, y: groupPt.y };
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
          return false;
        }
      }

      if (s.dragHandle && s.selectedLineIndex >= 0) {
        const line = activeGroup.lines[s.selectedLineIndex];
        if (s.dragHandle === "start") {
          line.x1 = groupPt.x;
          line.y1 = groupPt.y;
        } else if (s.dragHandle === "end") {
          line.x2 = groupPt.x;
          line.y2 = groupPt.y;
        } else if (s.dragHandle === "control1") {
          line.cx1 = groupPt.x;
          line.cy1 = groupPt.y;
        } else if (s.dragHandle === "control2") {
          line.cx2 = groupPt.x;
          line.cy2 = groupPt.y;
        } else if (s.dragHandle === "line") {
          const mx = (line.x1 + line.x2) / 2;
          const my = (line.y1 + line.y2) / 2;
          const qx = 2 * groupPt.x - mx;
          const qy = 2 * groupPt.y - my;
          
          line.cx1 = line.x1 + (2/3) * (qx - line.x1);
          line.cy1 = line.y1 + (2/3) * (qy - line.y1);
          
          line.cx2 = line.x2 + (2/3) * (qx - line.x2);
          line.cy2 = line.y2 + (2/3) * (qy - line.y2);
        }
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return false;
      }

      if (s.dragHandle === "text" && s.selectedTextIndex >= 0) {
        const txt = activeGroup.texts[s.selectedTextIndex];
        txt.x = groupPt.x;
        txt.y = groupPt.y;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return false;
      }

      if (s.dragHandle === "stamp" && s.selectedStampIndex >= 0) {
        const stamp = activeGroup.stamps[s.selectedStampIndex];
        stamp.x = groupPt.x;
        stamp.y = groupPt.y;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return false;
      }

      if (s.activeTool === "grainline") {
        if (s.currentGrainlineStart) {
          s.currentGrainlineHover = { x: groupPt.x, y: groupPt.y };
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        }
        return false;
      }

      if (s.activeTool === "text" || s.activeTool === "stamp") {
        return false;
      }

      return true;
    },
    onPointerUp: (e, clickDist) => {
      s.dragHandle = null;
      (s as any).dragVertexPt = null;

      isDraggingElement = false;
      const cPt = getCanvasPt(e);
      const docPt = getDocPt(cPt);
      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) {
        return;
      }
      const groupPt = getGroupPt(docPt, activeGroup);

      if (s.selectionPath && s.selectionPath.length > 0) {
        const selectedIndices = new Set<number>();
        const poly = s.selectionPath;
        
        const isPointInPolygon = (pt: Point, vs: Point[]) => {
          let inside = false;
          for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
            const xi = vs[i].x, yi = vs[i].y;
            const xj = vs[j].x, yj = vs[j].y;
            const intersect = ((yi > pt.y) !== (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
            if (intersect) inside = !inside;
          }
          return inside;
        };

        const isPointInBox = (pt: Point, vs: Point[]) => {
          const minX = Math.min(vs[0].x, vs[1].x);
          const maxX = Math.max(vs[0].x, vs[1].x);
          const minY = Math.min(vs[0].y, vs[1].y);
          const maxY = Math.max(vs[0].y, vs[1].y);
          return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
        };

        const isInside = s.selectTool === "lasso" ? isPointInPolygon : (s.selectTool === "box" && poly.length >= 2 ? isPointInBox : () => false);

        activeGroup.lines.forEach((line, idx) => {
          if (isInside({x: line.x1, y: line.y1}, poly) || isInside({x: line.x2, y: line.y2}, poly)) {
            selectedIndices.add(idx);
          }
        });

        if (!e.shiftKey) {
          s.selectedPathIds = [];
          s.selectedLineIndices = [];
          s.selectedPathId = null;
          s.selectedLineIndex = -1;
        }

        if (s.selectTarget === "path") {
          const newPathIds = new Set(s.selectedPathIds || []);
          const newIndices = new Set(s.selectedLineIndices || []);
          selectedIndices.forEach(idx => {
            const line = activeGroup.lines[idx];
            if (line.pathId) newPathIds.add(line.pathId);
            else newIndices.add(idx);
          });
          s.selectedPathIds = Array.from(newPathIds);
          s.selectedLineIndices = Array.from(newIndices);
        } else {
          const newIndices = new Set(s.selectedLineIndices || []);
          selectedIndices.forEach(idx => newIndices.add(idx));
          s.selectedLineIndices = Array.from(newIndices);
        }

        s.selectionPath = [];
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      if (s.activeTool === "grainline") {
        if (s.currentGrainlineStart && clickDist >= 15) {
          const p1 = s.currentGrainlineStart;
          const cPt = getCanvasPt(e);
          const p2 = getDocPt(cPt);
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 5) {
            Engine.pushHistory();
            activeGroup.lines.push({
              x1: p1.x,
              y1: p1.y,
              x2: p2.x,
              y2: p2.y,
              isGrainline: true,
              grainlineArrows: s.grainlineArrows,
              grainlineLabel: "GRAINLINE",
            });
            s.selectedLineIndex = activeGroup.lines.length - 1;
            s.selectedPathId = null;
          }
          s.currentGrainlineStart = null;
          s.currentGrainlineHover = null;
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        }
        return;
      }

      if (clickDist < 15) {
        const cPt = getCanvasPt(e);
        const docPt = getDocPt(cPt);
        const activeGroup = Engine.getActiveGroup();
        if (!activeGroup) return;
        const groupPt = getGroupPt(docPt, activeGroup);

        if (s.isAddingPoint) {
          let splitLineIdx = -1;
          let splitT = 0;
          let minDistance = 25 / s.zoom;
          for (let i = 0; i < activeGroup.lines.length; i++) {
            const line = activeGroup.lines[i];
            const t = findClosestT(line, groupPt);
            if (t >= 0 && t <= 1) {
              const ptOnLine = getBezierPoint(line, t);
              const dist = Math.hypot(groupPt.x - ptOnLine.x, groupPt.y - ptOnLine.y);
              if (dist < minDistance) {
                minDistance = dist;
                splitLineIdx = i;
                splitT = Math.max(0.01, Math.min(0.99, t));
              }
            }
          }

          if (splitLineIdx >= 0) {
            Engine.pushHistory();
            const line = activeGroup.lines[splitLineIdx];
            const [l1, l2] = splitLineAtT(line, splitT);
            activeGroup.lines.splice(splitLineIdx, 1, l1 as any, l2 as any);
            if (s.currentTracePoints.length >= 2) {
              for (let i = 0; i < s.currentTracePoints.length - 1; i++) {
                const p1 = s.currentTracePoints[i];
                const p2 = s.currentTracePoints[i + 1];
                if ((Math.hypot(p1.x - line.x1, p1.y - line.y1) < 1 && Math.hypot(p2.x - line.x2, p2.y - line.y2) < 1) ||
                    (Math.hypot(p2.x - line.x1, p2.y - line.y1) < 1 && Math.hypot(p1.x - line.x2, p1.y - line.y2) < 1)) {
                  s.currentTracePoints.splice(i + 1, 0, { x: l1.x2, y: l1.y2 });
                  break;
                }
              }
            }
            s.isAddingPoint = false;
            Engine.saveSettings();
            refreshView();
        if (deps.refreshUI) deps.refreshUI();
            return;
          }
        }

        if (s.activeTool === "trace") {
          if (!s.currentTracePathId) {
            s.currentTracePathId = Engine.generatePathId();
          }

          if (s.currentTracePoints.length > 0) {
            const firstPt = s.currentTracePoints[0];
            const distToFirst = Math.hypot(groupPt.x - firstPt.x, groupPt.y - firstPt.y);
            
            if (distToFirst < 20 / s.zoom) { // Clicked near start, close the loop
              Engine.pushHistory();
              const closedPathId = s.currentTracePathId;
              activeGroup.lines.push({
                x1: s.currentTracePoints[s.currentTracePoints.length - 1].x,
                y1: s.currentTracePoints[s.currentTracePoints.length - 1].y,
                x2: firstPt.x,
                y2: firstPt.y,
                pathId: closedPathId
              });
              s.selectedPathId = closedPathId;
              s.selectedLineIndex = activeGroup.lines.length - 1;
              s.currentTracePoints = [];
              s.currentTracePathId = undefined;
              s.activeTool = "select"; 
              Engine.saveSettings();
              refreshView();
        if (deps.refreshUI) deps.refreshUI();
              if (deps.refreshUI) deps.refreshUI();
              return;
            }
          }
          
          Engine.pushHistory();
          s.currentTracePoints.push(groupPt);
          
          if (s.currentTracePoints.length >= 2) {
            const p1 = s.currentTracePoints[s.currentTracePoints.length - 2];
            const p2 = s.currentTracePoints[s.currentTracePoints.length - 1];
            activeGroup.lines.push({
              x1: p1.x,
              y1: p1.y,
              x2: p2.x,
              y2: p2.y,
              pathId: s.currentTracePathId
            });
          }
          
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        }
      }

      Engine.saveSettings();
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const activeGroup = Engine.getActiveGroup();
    if (!activeGroup) return;

    if (e.key === "Backspace" || e.key === "Delete" || e.key === "Escape") {
      if (s.activeTool === "grainline" && s.currentGrainlineStart) {
        s.currentGrainlineStart = null;
        s.currentGrainlineHover = null;
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      if (s.activeTool === "trace") {
        if (s.currentTracePoints.length > 1) {
          Engine.pushHistory();
          s.currentTracePoints.pop();
          activeGroup.lines.pop();
          if (s.currentTracePoints.length === 1 && activeGroup.lines.length === 0) {
            s.currentTracePoints = [];
          }
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        } else if (s.currentTracePoints.length === 1) {
          Engine.pushHistory();
          s.currentTracePoints.pop();
          activeGroup.lines.pop();
          s.currentTracePoints = [];
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        } else if (activeGroup.lines.length > 0) {
          Engine.pushHistory();
          activeGroup.lines.pop();
          s.currentTracePoints = [];
          Engine.saveSettings();
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        }
      } else if (s.selectedLineIndex >= 0 || (s.selectedLineIndices && s.selectedLineIndices.length > 0) || (s.selectedPathIds && s.selectedPathIds.length > 0)) {
        if (s.activeTool === "seam_allowance" && s.previewSeamAllowancePathId) {
          if (!s.previewSeamAllowanceDistances) s.previewSeamAllowanceDistances = {};
          s.previewSeamAllowanceDistances[s.selectedLineIndex] = 0;
          Engine.saveSettings();
          refreshView();
          if (deps.refreshUI) deps.refreshUI();
          return;
        }
        Engine.pushHistory();
        s.currentTracePoints = [];
        if (s.selectedLineIndex >= 0 && s.selectedNotchIndex >= 0) {
          const line = activeGroup.lines[s.selectedLineIndex];
          if (line && line.notches) {
            line.notches.splice(s.selectedNotchIndex, 1);
          }
          s.selectedNotchIndex = -1;
        } else if (s.selectedPathIds && s.selectedPathIds.length > 0) {
          activeGroup.lines = activeGroup.lines.filter(l => !l.pathId || !s.selectedPathIds!.includes(l.pathId));
          s.selectedLineIndex = -1;
          s.selectedPathId = null;
          s.selectedPathIds = [];
        } else if (s.selectedPathId) {
          activeGroup.lines = activeGroup.lines.filter(l => l.pathId !== s.selectedPathId);
          s.selectedLineIndex = -1;
          s.selectedPathId = null;
          s.selectedPathIds = [];
        } else if (s.selectedLineIndices && s.selectedLineIndices.length > 0) {
          const sortedIndices = [...s.selectedLineIndices].sort((a, b) => b - a);
          for (const idx of sortedIndices) {
            if (idx >= 0 && idx < activeGroup.lines.length) {
              activeGroup.lines.splice(idx, 1);
            }
          }
          s.selectedLineIndex = -1;
          s.selectedPathId = null;
          s.selectedLineIndices = [];
        } else if (s.selectedLineIndex >= 0) {
          const idx = s.selectedLineIndex;
          activeGroup.lines.splice(idx, 1);
          s.selectedLineIndex = -1;
        }
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      } else if (s.selectedTextIndex >= 0) {
        Engine.pushHistory();
        const idx = s.selectedTextIndex;
        activeGroup.texts.splice(idx, 1);
        s.selectedTextIndex = activeGroup.texts.length > 0 ? Math.max(0, idx - 1) : -1;
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      } else if (s.selectedStampIndex >= 0) {
        Engine.pushHistory();
        const idx = s.selectedStampIndex;
        activeGroup.stamps.splice(idx, 1);
        s.selectedStampIndex = activeGroup.stamps.length > 0 ? Math.max(0, idx - 1) : -1;
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      }
    } else if ((e.key === "Escape" || e.key === "Enter") && s.activeTool === "trace") {
      if (s.currentTracePoints.length > 0) {
        Engine.pushHistory();
        s.isAddingPoint = false;
        s.currentTracePoints = [];
        s.currentTracePathId = undefined;
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      } else if (e.key === "Escape") {
        s.activeTool = "select";
        Engine.saveSettings();
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (s.activeTool === "trace" || s.activeTool === "notch" || s.activeTool === "grainline") {
      magnifier.style.display = "block";
      const magPos = getMagnifierPosition({
        cursorX: e.clientX,
        cursorY: e.clientY,
        magWidth: 125,
        magHeight: 125,
      });
      magnifier.style.left = `${magPos.left}px`;
      magnifier.style.top = `${magPos.top}px`;
      
      const rect = workspace.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      
      magContent.style.width = `${rect.width}px`;
      magContent.style.height = `${rect.height}px`;
      magContent.style.transform = `translate(62.5px, 62.5px) scale(2) translate(${-localX}px, ${-localY}px) translate(${s.panX}px, ${s.panY}px) scale(${s.zoom})`;

      if (s.activeTool === "grainline" && s.currentGrainlineStart) {
        const cPt = getCanvasPt(e);
        const docPt = getDocPt(cPt);
        const activeGroup = Engine.getActiveGroup();
        if (!activeGroup) return;
        const groupPt = getGroupPt(docPt, activeGroup);
        s.currentGrainlineHover = { x: groupPt.x, y: groupPt.y };
        refreshView();
        if (deps.refreshUI) deps.refreshUI();
      }

      if (s.activeTool === "trace" && s.currentTracePoints.length > 0) {
        const cPt = getCanvasPt(e);
        const docPt = getDocPt(cPt);
        const activeGroup = Engine.getActiveGroup();
        if (activeGroup) {
          const groupPt = getGroupPt(docPt, activeGroup);
          s.currentTraceHover = { x: groupPt.x, y: groupPt.y };
          refreshView();
        if (deps.refreshUI) deps.refreshUI();
        }
      }
    } else {
      magnifier.style.display = "none";
    }
  };

  window.addEventListener("keydown", onKeyDown);
  workspace.addEventListener("pointermove", onPointerMove);

  return () => {
    cleanupGestures();
    window.removeEventListener("keydown", onKeyDown);
    workspace.removeEventListener("pointermove", onPointerMove);
  };
}
