import { setupWorkspaceGestures } from "@/lib/workspace";
import { state } from "@/state";
import * as Engine from "@/views/arrange/engine";

export interface ArrangeInteractionDeps {
  workspace: HTMLElement;
  svgContainer: SVGElement;
  refreshView: () => void;
}

export function setupArrangeGestures(deps: ArrangeInteractionDeps) {
  const { workspace, svgContainer, refreshView } = deps;
  const s = Engine.settings;

  let isDraggingLayer = false;

  const getDocPt = (e: PointerEvent) => {
    const r = workspace.getBoundingClientRect();
    return {
      x: (e.clientX - r.left - s.panX) / s.zoomScale,
      y: (e.clientY - r.top - s.panY) / s.zoomScale
    };
  };

  return setupWorkspaceGestures({
    workspace,
    getState: () => Engine.settings,
    updateTransform: () => {
      svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
    },
    minZoom: 0.05
  }, {
    onPointerDown: (e) => {
      if (!e.isPrimary) return false;
      const docPt = getDocPt(e);
      
      const target = e.target as HTMLElement | SVGElement;
      
      // Text dragging
      if (target.tagName === "text" || target.tagName === "tspan" || target.closest("text")) {
        const textNode = target.closest("text") as SVGElement;
        s.textDragTarget = textNode;
        s.textDragStart = { x: e.clientX, y: e.clientY };
        
        const transform = textNode.getAttribute("transform") || "";
        const match = transform.match(/translate\(([-0-9.]+)[, ]+([-0-9.]+)\)/);
        s.textInitialTransformX = match ? parseFloat(match[1]) : 0;
        s.textInitialTransformY = match ? parseFloat(match[2]) : 0;
        
        return true;
      }

      if (s.mode === "lasso") {
        s.activeLassoPoints = [docPt];
        return true;
      }
        
      if (s.mode === "grainline") {
        if (s.activeLayerId) {
          s.activeGrainlinePoints = [docPt, docPt];
          return true;
        }
        return true;
      }
      
      // Move mode
      const overlayWrapper = target.closest('.overlay-wrapper');
      if (overlayWrapper) {
        const id = overlayWrapper.getAttribute('data-overlay-id');
        if (id === s.activeLayerId) {
          isDraggingLayer = true;
          return true;
        }
      }

      // Clicked outside active layer — pan canvas
      isDraggingLayer = false;
      return true; // pan canvas
    },
    onDrag: (e, dx, dy) => {
      if (s.textDragTarget && s.textDragStart) {
        const totalDx = (e.clientX - s.textDragStart.x) / s.zoomScale;
        const totalDy = (e.clientY - s.textDragStart.y) / s.zoomScale;
        
        const newX = s.textInitialTransformX + totalDx;
        const newY = s.textInitialTransformY + totalDy;
        
        s.textDragTarget.setAttribute("transform", `translate(${newX}, ${newY})`);
        return false;
      }

      if (s.mode === "lasso") {
        s.activeLassoPoints.push(getDocPt(e));
        refreshView();
        return false;
      }
      
      if (s.mode === "grainline") {
        if (s.activeGrainlinePoints.length === 2) {
          s.activeGrainlinePoints[1] = getDocPt(e);
          refreshView();
          return false;
        }
      }

      if (isDraggingLayer && s.activeLayerId) {
        const overlay = Engine.settings.overlays.find(o => o.id === s.activeLayerId);
        if (overlay) {
          overlay.transform.x += dx / s.zoomScale;
          overlay.transform.y += dy / s.zoomScale;
          const el = document.querySelector(`.overlay-wrapper[data-overlay-id="${overlay.id}"]`) as HTMLElement;
          if (el) {
            el.style.transform = `translate(${overlay.transform.x}px, ${overlay.transform.y}px) rotate(${overlay.transform.r}deg) scale(${overlay.transform.scaleX}, ${overlay.transform.scaleY})`;
          }
        }
        return false;
      }
      
      return; // allow pan canvas
    },
    onPointerUp: (e, clickDist) => {
      if (s.textDragTarget) {
        const svgElement = s.textDragTarget.closest("svg");
        if (svgElement && state.thumbnail && state.thumbnail.startsWith("<svg")) {
          if (svgElement.parentElement === document.querySelector(".view-arrange img") || svgElement.parentElement === document.querySelector(".view-arrange .overlay-wrapper")) {
          }
        }
        
        s.textDragTarget = null;
        s.textDragStart = null;
        return;
      }

      if (s.mode === "lasso") {
        Engine.finishLasso();
      } else if (s.mode === "grainline" && s.activeLayerId && s.activeGrainlinePoints.length === 2) {
        Engine.arrangeToGrainline(s.activeLayerId);
        s.activeGrainlinePoints = [];
        s.mode = "move";
        refreshView();
      }
      
      isDraggingLayer = false;
      refreshView();
    }
  });
}
