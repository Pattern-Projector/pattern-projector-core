import * as Engine from "@/views/trace-engine";
import { setupWorkspaceGestures, type WorkspaceState } from "@/lib/workspace";
import { Point, getPerspectiveMatrix, transformPoint, getNormalizedCoords } from "@/lib/canvas-utils";
import { state } from "@/state";

export interface TraceInteractionDeps {
  workspace: HTMLElement;
  svgContainer: SVGElement;
  refreshView: () => void;
  updateTransform: () => void;
}

export function setupTraceGestures(deps: TraceInteractionDeps) {
  const { workspace, refreshView, updateTransform } = deps;
  const s = Engine.settings;



  const getCanvasPt = (e: PointerEvent): Point => {
    const r = workspace.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const getDocPt = (canvasPt: Point): Point => {
    return {
      x: (canvasPt.x - s.panX) / s.zoomScale,
      y: (canvasPt.y - s.panY) / s.zoomScale
    };
  };

  return setupWorkspaceGestures({
    workspace,
    getState: () => Engine.settings,
    updateTransform,
    minZoom: 0.1,
    isCustomDragging: () => {
      if (s.isTracing) return "crosshair";
      if (s.dragHandle) return "move";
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
          return true;
        }
      }

      if (target.classList.contains("trace-line-hit-target")) {
        const lineIdx = parseInt(target.getAttribute("data-line-index") || "-1");
        if (lineIdx >= 0) {
          if (s.selectedLineIndex === lineIdx && !s.isTracing) {
            s.dragHandle = "control";
            return true;
          }
          s.selectedLineIndex = lineIdx;
          refreshView();
          return false;
        }
      }

      if (s.isTracing) {
        return true;
      }

      if (s.selectedLineIndex >= 0) {
        s.selectedLineIndex = -1;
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
        } else if (s.dragHandle === "control") {
          line.cx = docPt.x;
          line.cy = docPt.y;
        }
        refreshView();
        return false;
      }

      if (s.isTracing) {
        return false;
      }

      return true;
    },
    onPointerUp: (e, clickDist) => {
      s.dragHandle = null;

      if (s.isTracing && clickDist < 10) {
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
        
        refreshView();
      }
    }
  });
}
