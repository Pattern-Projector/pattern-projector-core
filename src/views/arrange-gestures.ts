import { setupWorkspaceGestures } from "@/lib/workspace";
import { state } from "@/state";
import * as Engine from "@/views/arrange-engine";

export interface ArrangeInteractionDeps {
  workspace: HTMLElement;
  svgContainer: SVGElement;
  refreshView: () => void;
}

export function setupArrangeGestures(deps: ArrangeInteractionDeps) {
  const { workspace, svgContainer, refreshView } = deps;
  const s = Engine.settings;

  let isDraggingOverlay = false;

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
      
      if (target.tagName === "text" || target.tagName === "tspan" || target.closest("text")) {
        const textNode = target.closest("text") as SVGElement;
        s.textDragTarget = textNode;
        s.textDragStart = { x: e.clientX, y: e.clientY };
        
        // Parse existing transform if any
        const transform = textNode.getAttribute("transform") || "";
        const match = transform.match(/translate\(([-0-9.]+)[, ]+([-0-9.]+)\)/);
        s.textInitialTransformX = match ? parseFloat(match[1]) : 0;
        s.textInitialTransformY = match ? parseFloat(match[2]) : 0;
        
        return true;
      }

      if (s.mode === "lasso") {
          s.activeLassoPoints = [docPt];
          return false;
        }
        
        if (s.mode === "grainline") {
          const pieceWrapper = target.closest('.piece-wrapper');
          if (pieceWrapper) {
            const id = pieceWrapper.getAttribute('data-piece-id');
            if (id) {
              s.selectedPieceId = id;
              s.activeGrainlinePoints = [docPt, docPt];
              refreshView();
              return false;
            }
          }
          return false; // don't pan when trying to draw grainline
        }
      
      // Move mode
      const pieceWrapper = target.closest('.piece-wrapper');
      if (pieceWrapper) {
        const id = pieceWrapper.getAttribute('data-piece-id');
        if (id) {
          s.selectedPieceId = id;
          s.selectedOverlayId = null;
          isDraggingOverlay = true; // reusing var for dragging pieces too
          
          // Check if it was in the tray and pulled out
          const piece = Engine.settings.cutPieces.find(p => p.id === id);
          if (piece && piece.inTray) {
            piece.inTray = false;
            // Position at cursor
            piece.transform.x = docPt.x;
            piece.transform.y = docPt.y;
          }
          refreshView();
          return false;
        }
      }

      const overlayWrapper = target.closest('.overlay-wrapper');
      if (overlayWrapper) {
        const id = overlayWrapper.getAttribute('data-overlay-id');
        if (id) {
          s.selectedOverlayId = id;
          s.selectedPieceId = null;
          isDraggingOverlay = true;
          refreshView();
          return false;
        }
      }

      // If clicked empty space, deselect
      s.selectedOverlayId = null;
      s.selectedPieceId = null;
      isDraggingOverlay = false;
      refreshView();
      return true; // pan canvas
    },
    onDrag: (e, dx, dy) => {
      if (s.textDragTarget && s.textDragStart) {
        // Calculate drag distance, scaled by zoom
        const totalDx = (e.clientX - s.textDragStart.x) / s.zoomScale;
        const totalDy = (e.clientY - s.textDragStart.y) / s.zoomScale;
        
        const newX = s.textInitialTransformX + totalDx;
        const newY = s.textInitialTransformY + totalDy;
        
        // Apply transform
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

      if (isDraggingOverlay) {
        if (s.selectedPieceId) {
          const piece = Engine.settings.cutPieces.find(p => p.id === s.selectedPieceId);
          if (piece) {
            piece.transform.x += dx / s.zoomScale;
            piece.transform.y += dy / s.zoomScale;
            const el = document.querySelector(`.piece-wrapper[data-piece-id="${piece.id}"]`) as HTMLElement;
            if (el) el.style.transform = `translate(${piece.transform.x}px, ${piece.transform.y}px) rotate(${piece.transform.r}deg) scale(${piece.transform.scaleX || 1}, ${piece.transform.scaleY || 1})`;
          }
          return false;
        } else if (s.selectedOverlayId) {
          const overlay = Engine.settings.overlays.find(o => o.id === s.selectedOverlayId);
          if (overlay) {
            overlay.transform.x += dx / s.zoomScale;
            overlay.transform.y += dy / s.zoomScale;
            const el = document.querySelector(`.overlay-wrapper[data-overlay-id="${overlay.id}"]`) as HTMLElement;
            if (el) el.style.transform = `translate(${overlay.transform.x}px, ${overlay.transform.y}px) rotate(${overlay.transform.r}deg)`;
          }
          return false;
        }
      }
      
      return; // allow pan canvas
    },
    onPointerUp: (e, clickDist) => {
      if (s.textDragTarget) {
        // Persist text position to state.thumbnail or state.fileData if we had a full caching system,
        // but for now, we just update the DOM visual state. To persist, we'd find the original svg string and update it.
        const svgElement = s.textDragTarget.closest("svg");
        if (svgElement && state.thumbnail && state.thumbnail.startsWith("<svg")) {
          // If dragging text on the main pattern thumbnail, update it
          if (svgElement.parentElement === document.querySelector(".view-arrange img") || svgElement.parentElement === document.querySelector(".view-arrange .overlay-wrapper")) {
             // In arrange, the main pattern is often a data URI in an img, but if it's an inline SVG we can update it.
             // If we inject SVGs directly, we would save svgElement.outerHTML back.
             // Currently arrange mostly uses data URIs, so text dragging might just be visual for the session unless saved.
          }
        }
        
        s.textDragTarget = null;
        s.textDragStart = null;
        return;
      }

      if (s.mode === "lasso") {
        Engine.finishLasso();
      } else if (s.mode === "grainline" && s.selectedPieceId && s.activeGrainlinePoints.length === 2) {
        const piece = Engine.settings.cutPieces.find(p => p.id === s.selectedPieceId);
        if (piece) {
          piece.grainline = {
            x1: s.activeGrainlinePoints[0].x,
            y1: s.activeGrainlinePoints[0].y,
            x2: s.activeGrainlinePoints[1].x,
            y2: s.activeGrainlinePoints[1].y
          };
          Engine.arrangeToGrainline(s.selectedPieceId);
        }
        s.activeGrainlinePoints = [];
        s.mode = "move"; // auto reset to move after drawing
        refreshView();
      }
      
      if (isDraggingOverlay && s.selectedPieceId) {
        // Check if dropped near the left edge (tray area)
        const r = workspace.getBoundingClientRect();
        if (e.clientX - r.left < 150) { // arbitrary tray width zone
          const piece = Engine.settings.cutPieces.find(p => p.id === s.selectedPieceId);
          if (piece) {
            piece.inTray = true;
            refreshView();
          }
        }
      }
      
      isDraggingOverlay = false;
    }
  });
}
