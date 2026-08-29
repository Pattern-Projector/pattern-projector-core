import * as Engine from "@/views/trace-engine";
import { setupWorkspaceGestures } from "@/lib/workspace";
import { Point } from "@/lib/canvas-utils";
import { findClosestT, findConnectedPath, offsetPath, parseDistanceToPixels } from "./trace-math";

export interface TraceInteractionDeps {
  workspace: HTMLElement;
  svgContainer: SVGElement;
  magnifier: HTMLElement;
  magContent: HTMLElement;
  refreshView: () => void;
  updateTransform: () => void;
}

export function setupTraceGestures(deps: TraceInteractionDeps) {
  const { workspace, magnifier, magContent, refreshView, updateTransform } = deps;
  const s = Engine.settings;



  const getCanvasPt = (e: PointerEvent): Point => {
    const r = workspace.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const getDocPt = (canvasPt: Point): Point => {
    const dx = (canvasPt.x - s.panX) / s.zoomScale;
    const dy = (canvasPt.y - s.panY) / s.zoomScale;
    return { x: dx, y: dy };
  };

  const cleanupGestures = setupWorkspaceGestures({
    workspace,
    getState: () => Engine.settings,
    updateTransform,
    minZoom: 0.1,
    maxZoom: 10,
    isCustomDragging: () => {
      if (s.dragHandle) return "move";
      if (s.isPanning) return false;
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

      const cPt = getCanvasPt(e);
      const docPt = getDocPt(cPt);

      if (target.classList.contains("handle")) {
        const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
        const handleType = target.getAttribute("data-handle-type") as any;
        if (lineIdx >= 0) {
          s.selectedLineIndex = lineIdx;
          s.dragHandle = handleType;
          if (s.lines[lineIdx].isGrainline && (handleType === "control1" || handleType === "control2")) {
            s.dragHandle = null;
            return false;
          }
          return true;
        }
      }

      if (target.classList.contains("trace-text-hit-target")) {
        const textIdx = parseInt(target.getAttribute("data-text-index") || "-1");
        if (textIdx >= 0) {
          s.selectedLineIndex = -1;
          s.selectedStampIndex = -1;
          s.selectedTextIndex = textIdx;
          if (s.activeTool === "select" || s.activeTool === "text") {
            s.dragHandle = "text";
          }
          s.activeTool = "text";
          s.currentText = s.texts[textIdx].text;
          s.textFontSize = s.texts[textIdx].fontSize;
          s.textRotation = s.texts[textIdx].rotation;
          refreshView();
          return true;
        }
      }

      if (target.classList.contains("trace-stamp-hit-target")) {
        const stampIdx = parseInt(target.getAttribute("data-stamp-index") || "-1");
        if (stampIdx >= 0) {
          s.selectedLineIndex = -1;
          s.selectedTextIndex = -1;
          s.selectedStampIndex = stampIdx;
          if (s.activeTool === "select" || s.activeTool === "stamp") {
            s.dragHandle = "stamp";
          }
          s.activeTool = "stamp";
          s.currentStampIcon = s.stamps[stampIdx].icon;
          s.stampSize = s.stamps[stampIdx].size;
          s.stampRotation = s.stamps[stampIdx].rotation;
          if (s.stamps[stampIdx].svgData) {
            s.importedSvgData = s.stamps[stampIdx].svgData!;
          }
          refreshView();
          return true;
        }
      }

      if (target.classList.contains("trace-line-hit-target")) {
        const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
        if (lineIdx >= 0) {
          if (s.activeTool === "seam_allowance") {
            const { path, isClosed } = findConnectedPath(s.lines, lineIdx);
            if (path.length > 0) {
              const distancePx = parseDistanceToPixels(s.seamAllowanceDistance, s);
              if (distancePx > 0) {
                const newLines = offsetPath(path, distancePx, isClosed);
                s.lines.push(...newLines);
                Engine.saveSettings();
                refreshView();
              }
            } else {
              console.warn("Selected line is not part of a valid path.");
            }
            return false;
          }
          if (s.activeTool === "notch") {
            const line = s.lines[lineIdx];
            if (line.isGrainline) return false;
            const t = findClosestT(line, docPt);
            if (!line.notches) line.notches = [];
            line.notches.push({ t, type: s.notchType });
            Engine.saveSettings();
            refreshView();
            return false;
          }
          if (s.selectedLineIndex === lineIdx && s.activeTool === "select") {
            if (!s.lines[lineIdx].isGrainline) {
              s.dragHandle = "line";
              return true;
            }
          }
          s.selectedLineIndex = lineIdx;
          s.selectedTextIndex = -1;
          s.selectedStampIndex = -1;
          if (s.lines[lineIdx].isGrainline) {
            s.activeTool = "grainline";
            // Make sure the toolbar reflects the selected grainline's arrows
            s.grainlineArrows = s.lines[lineIdx].grainlineArrows || "end";
          }
          refreshView();
          return false;
        }
      }

      if (s.activeTool === "trace") {
        return true;
      }

      if (s.activeTool === "grainline") {
        s.lines.push({
          x1: docPt.x, y1: docPt.y,
          x2: docPt.x, y2: docPt.y,
          isGrainline: true,
          grainlineArrows: s.grainlineArrows
        });
        s.selectedLineIndex = s.lines.length - 1;
        s.dragHandle = "end";
        Engine.saveSettings();
        return true;
      }

      if (s.activeTool === "text") {
        s.texts.push({
          x: docPt.x, y: docPt.y,
          text: s.currentText,
          fontSize: s.textFontSize,
          rotation: s.textRotation
        });
        s.selectedTextIndex = s.texts.length - 1;
        s.selectedLineIndex = -1;
        s.selectedStampIndex = -1;
        s.dragHandle = "text";
        Engine.saveSettings();
        refreshView();
        return true;
      }

      if (s.activeTool === "stamp") {
        if (!s.currentStampIcon) return true; // Don't stamp invisible empty icons
        
        s.stamps.push({
          x: docPt.x, y: docPt.y,
          icon: s.currentStampIcon,
          size: s.stampSize,
          rotation: s.stampRotation,
          svgData: s.currentStampIcon === "svg-custom" ? s.importedSvgData : undefined
        });
        s.selectedStampIndex = s.stamps.length - 1;
        s.selectedLineIndex = -1;
        s.selectedTextIndex = -1;
        s.dragHandle = "stamp";
        Engine.saveSettings();
        refreshView();
        return true;
      }

      if (s.selectedLineIndex >= 0 || s.selectedTextIndex >= 0 || s.selectedStampIndex >= 0) {
        s.selectedLineIndex = -1;
        s.selectedTextIndex = -1;
        s.selectedStampIndex = -1;
        refreshView();
      }

      return true;
    },
    onDrag: (e, dx, dy) => {
      const cPt = getCanvasPt(e);
      const docPt = getDocPt(cPt);

      if (s.dragHandle && s.selectedLineIndex >= 0) {
        const line = s.lines[s.selectedLineIndex];
        if (s.dragHandle === "start") {
          line.x1 = docPt.x;
          line.y1 = docPt.y;
        } else if (s.dragHandle === "end") {
          line.x2 = docPt.x;
          line.y2 = docPt.y;
        } else if (s.dragHandle === "control1") {
          line.cx1 = docPt.x;
          line.cy1 = docPt.y;
        } else if (s.dragHandle === "control2") {
          line.cx2 = docPt.x;
          line.cy2 = docPt.y;
        } else if (s.dragHandle === "line") {
          // Use quadratic-to-cubic conversion to separate the handles
          // while maintaining a smooth, symmetric bump shape.
          line.cx1 = line.x1 + (2/3) * (docPt.x - line.x1);
          line.cy1 = line.y1 + (2/3) * (docPt.y - line.y1);
          
          line.cx2 = line.x2 + (2/3) * (docPt.x - line.x2);
          line.cy2 = line.y2 + (2/3) * (docPt.y - line.y2);
          
          // Clear legacy properties if they exist
          const legacyLine = line as any;
          if (legacyLine.cx !== undefined) {
            delete legacyLine.cx;
            delete legacyLine.cy;
          }
        }
        refreshView();
        return false;
      }

      if (s.dragHandle === "text" && s.selectedTextIndex >= 0) {
        const txt = s.texts[s.selectedTextIndex];
        txt.x = docPt.x;
        txt.y = docPt.y;
        refreshView();
        return false;
      }

      if (s.dragHandle === "stamp" && s.selectedStampIndex >= 0) {
        const stamp = s.stamps[s.selectedStampIndex];
        stamp.x = docPt.x;
        stamp.y = docPt.y;
        refreshView();
        return false;
      }

      if (s.activeTool === "grainline" || s.activeTool === "text" || s.activeTool === "stamp") {
        return false;
      }

      return true;
    },
    onPointerUp: (e, clickDist) => {
      s.dragHandle = null;

      if (s.activeTool === "trace" && clickDist < 10) {
        const cPt = getCanvasPt(e);
        const docPt = getDocPt(cPt);
        
        if (s.currentTracePoints.length > 0) {
          const firstPt = s.currentTracePoints[0];
          const distToFirst = Math.hypot(docPt.x - firstPt.x, docPt.y - firstPt.y);
          
          if (distToFirst < 20 / s.zoomScale) { // Clicked near start, close the loop
            s.lines.push({
              x1: s.currentTracePoints[s.currentTracePoints.length - 1].x,
              y1: s.currentTracePoints[s.currentTracePoints.length - 1].y,
              x2: firstPt.x,
              y2: firstPt.y
            });
            s.currentTracePoints = [];
            s.activeTool = "select"; // Deactivate tool and loupe
            Engine.saveSettings();
            refreshView();
            return;
          }
        }
        
        s.currentTracePoints.push(docPt);
        
        if (s.currentTracePoints.length >= 2) {
          const p1 = s.currentTracePoints[s.currentTracePoints.length - 2];
          const p2 = s.currentTracePoints[s.currentTracePoints.length - 1];
          s.lines.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        }
        
        Engine.saveSettings();
        refreshView();
      }

      if (s.activeTool === "grainline") {
        if (clickDist < 10 && s.selectedLineIndex >= 0) {
          s.lines.pop();
          s.selectedLineIndex = -1;
        }
        Engine.saveSettings();
        refreshView();
      } else {
        Engine.saveSettings();
      }
    }
  });

  const onPointerMove = (e: PointerEvent) => {
    const s = Engine.settings;
    if (s.activeTool === "trace" || s.activeTool === "grainline") {
      magnifier.style.display = "block";
      magnifier.style.left = `${e.clientX - 125}px`;
      magnifier.style.top = `${e.clientY - 125 - 185}px`;
      
      const rect = workspace.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      
      magContent.style.width = `${rect.width}px`;
      magContent.style.height = `${rect.height}px`;
      magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) translate(${s.panX}px, ${s.panY}px) scale(${s.zoomScale})`;
    } else {
      magnifier.style.display = "none";
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "Backspace" || e.key === "Delete") {
      if (s.activeTool === "trace") {
        if (s.currentTracePoints.length > 1) {
          s.currentTracePoints.pop();
          s.lines.pop();
          if (s.currentTracePoints.length === 1 && s.lines.length === 0) {
            s.currentTracePoints = [];
          }
          Engine.saveSettings();
          refreshView();
        } else if (s.currentTracePoints.length === 1) {
          s.currentTracePoints.pop();
          Engine.saveSettings();
          refreshView();
        } else if (s.lines.length > 0) {
          s.lines.pop();
          s.currentTracePoints = [];
          Engine.saveSettings();
          refreshView();
        }
      } else if (s.selectedLineIndex >= 0) {
        s.currentTracePoints = [];
        const idx = s.selectedLineIndex;
        s.lines.splice(idx, 1);
        s.selectedLineIndex = s.lines.length > 0 ? Math.max(0, idx - 1) : -1;
        Engine.saveSettings();
        refreshView();
      } else if (s.selectedTextIndex >= 0) {
        const idx = s.selectedTextIndex;
        s.texts.splice(idx, 1);
        s.selectedTextIndex = s.texts.length > 0 ? Math.max(0, idx - 1) : -1;
        Engine.saveSettings();
        refreshView();
      } else if (s.selectedStampIndex >= 0) {
        const idx = s.selectedStampIndex;
        s.stamps.splice(idx, 1);
        s.selectedStampIndex = s.stamps.length > 0 ? Math.max(0, idx - 1) : -1;
        Engine.saveSettings();
        refreshView();
      }
    } else if (e.key === "Escape" && s.activeTool === "trace" && s.currentTracePoints.length > 0) {
      const removeCount = s.currentTracePoints.length - 1;
      for (let i = 0; i < removeCount; i++) {
        s.lines.pop();
      }
      s.currentTracePoints = [];
      Engine.saveSettings();
      refreshView();
    }
  };

  workspace.addEventListener("pointermove", onPointerMove);
  window.addEventListener("keydown", onKeyDown);

  return () => {
    cleanupGestures();
    workspace.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("keydown", onKeyDown);
  };
}
