import * as Engine from "@/views/project-engine";
import { setupGestures } from "@/lib/gestures";
import { renderGuidelinesOverlay } from "@/components/guideline-overlay";
import { renderDraftingOverlay } from "@/components/drafting-overlay";
import type { ProjectInteractionContext } from "./project-interaction";

export function setupProjectGestures(ctx: ProjectInteractionContext) {
  const { elements, state: vs, callbacks } = ctx;
  const { workspace, magnifier, magContent, guidelinesSvg, draftingSvg } = elements;
  const { updateTransform, refreshView, getStitchedDimensions } = callbacks;

  const updateDraftingView = () => {
    const ctx = {
      isPanning: vs.isPanning,
      workspaceRect: workspace.getBoundingClientRect(),
      totalW: getStitchedDimensions().totalW,
      totalH: getStitchedDimensions().totalH,
      isSVG: getStitchedDimensions().isSVG
    };
    const overlayResult = renderDraftingOverlay(Engine.settings, ctx);
    if (draftingSvg.style.display !== overlayResult.display) draftingSvg.style.display = overlayResult.display;
    if (draftingSvg.innerHTML !== overlayResult.innerHTML) draftingSvg.innerHTML = overlayResult.innerHTML;
  };

  const cleanupGestures = setupGestures({
    element: workspace,
    onPointerDown: (e: PointerEvent) => {
      if (!e.isPrimary) return false;
      const s = Engine.settings;

      if (s.showLineSettings) {
        s.showLineSettings = false;
        refreshView();
      }

      const target = e.target as SVGElement;
      
      if (target.classList && target.classList.contains("handle")) {
        vs.dragLineIndex = parseInt(target.getAttribute("data-line-index") || "-1");
        vs.dragHandleIndex = parseInt(target.getAttribute("data-handle-index") || "-1");
        s.selectedLineIndex = vs.dragLineIndex;
        s.lines[vs.dragLineIndex].arrowEndIndex = vs.dragHandleIndex;
        s.isDrawing = true;
        s.showGuideline = true;
        s.isWaitingToDrawNewLine = false;
        workspace.classList.add("dragging-handle");
        document.documentElement.classList.add("dragging-handle-active");
        vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        
        const guidelineCtx = {
          isPanning: vs.isPanning,
          workspaceRect: workspace.getBoundingClientRect(),
          totalW: getStitchedDimensions().totalW,
          totalH: getStitchedDimensions().totalH,
          isSVG: getStitchedDimensions().isSVG
        };
        const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
        guidelinesSvg.style.display = overlayResult.display;
        guidelinesSvg.innerHTML = overlayResult.innerHTML;
        return true;
      }

      const lineIndexAttr = target.getAttribute("data-line-index");
      if (lineIndexAttr !== null && target.classList && target.classList.contains("line-hit-target")) {
        const lineIndex = parseInt(lineIndexAttr);
        if (lineIndex >= 0) {
          s.selectedLineIndex = lineIndex;
          s.showGuideline = true;
          s.isWaitingToDrawNewLine = false;
          refreshView();
          return false;
        }
      }

      if (target.classList && target.classList.contains("rect-handle")) {
        vs.dragRectIndex = parseInt(target.getAttribute("data-rect-index") || "-1");
        vs.dragRectHandleIndex = parseInt(target.getAttribute("data-rect-handle-index") || "-1");
        s.selectedRectangleIndex = vs.dragRectIndex;
        s.isDrawing = true;
        s.showDraftingToolbar = true;
        s.isWaitingToDrawNewRectangle = false;
        workspace.classList.add("dragging-handle");
        document.documentElement.classList.add("dragging-handle-active");
        vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        
        if (vs.dragRectHandleIndex === 4 && s.rectangles[vs.dragRectIndex]) {
          const r = workspace.getBoundingClientRect();
          const client = { x: e.clientX - r.left, y: e.clientY - r.top };
          const { totalW, totalH } = getStitchedDimensions();
          const matPt = Engine.transformPoint(client, vs.invCal);
          const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
          const patternPt = Engine.transformPoint(matPt, matToPattern);
          const rectObj = s.rectangles[vs.dragRectIndex];
          vs.startPan = { x: patternPt.x - rectObj.x, y: patternPt.y - rectObj.y };
          vs.isDrawingNewLine = true; // Flag indicating we are actively dragging
        }

        updateDraftingView();
        return true;
      }

      const rectIndexAttr = target.getAttribute("data-rect-index");
      if (rectIndexAttr !== null && target.classList && target.classList.contains("rect-hit-target")) {
        const rectIndex = parseInt(rectIndexAttr);
        if (rectIndex >= 0) {
          s.selectedRectangleIndex = rectIndex;
          s.showDraftingToolbar = true;
          s.isWaitingToDrawNewRectangle = false;
          refreshView();
          return false;
        }
      }

      if (s.showGuideline && e.button === 0 && s.isWaitingToDrawNewLine) {
        const rect = workspace.getBoundingClientRect();
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH } = getStitchedDimensions();
    
        vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
        const patternPt = Engine.transformPoint(matPt, matToPattern);

        const newLine = Engine.createLine(patternPt, patternPt, s.unit);
        s.lines.push(newLine);
        s.selectedLineIndex = s.lines.length - 1;
        vs.dragLineIndex = s.selectedLineIndex;
        vs.dragHandleIndex = 1;
        s.isDrawing = true;
        vs.isDrawingNewLine = true;
        s.isWaitingToDrawNewLine = false;

        const guidelineCtx = {
          isPanning: vs.isPanning,
          workspaceRect: workspace.getBoundingClientRect(),
          totalW: getStitchedDimensions().totalW,
          totalH: getStitchedDimensions().totalH,
          isSVG: getStitchedDimensions().isSVG
        };
        const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
        guidelinesSvg.style.display = overlayResult.display;
        guidelinesSvg.innerHTML = overlayResult.innerHTML;
        return true;
      }

      if (s.showDraftingToolbar && s.draftingMode === "rectangle" && e.button === 0 && s.isWaitingToDrawNewRectangle) {
        const rect = workspace.getBoundingClientRect();
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH } = getStitchedDimensions();
    
        vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
        const patternPt = Engine.transformPoint(matPt, matToPattern);

        const newRect: Engine.Rectangle = { x: patternPt.x, y: patternPt.y, w: 0, h: 0, unit: s.unit };
        s.rectangles.push(newRect);
        s.selectedRectangleIndex = s.rectangles.length - 1;
        vs.dragRectIndex = s.selectedRectangleIndex;
        vs.dragRectHandleIndex = 2; // Bottom-Right corner
        s.isDrawing = true;
        vs.isDrawingNewLine = true; // Repurpose flag for general drawing
        s.isWaitingToDrawNewRectangle = false;

        updateDraftingView();
        return true;
      }

      if (s.isMagnifying) {
        s.isMagnifying = false;
        workspace.classList.remove("magnifying");
      }

      if (s.isZoomedOut) {
        const { totalW, totalH } = getStitchedDimensions();

        const rect = workspace.getBoundingClientRect();
        const patternW_px = totalW * Engine.PDF_TO_CSS_UNITS;
        const patternH_px = totalH * Engine.PDF_TO_CSS_UNITS;
        const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
        const px = (e.clientX - rect.left - rect.width / 2) / fitScale;
        const py = (e.clientY - rect.top - (rect.height / 2 + 40)) / fitScale;
        const unitFactor = s.unit === "in" ? 1 : 2.54;
        const pxToUnits = unitFactor / 96;
        const rad = (s.rotation * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const mZoom: Engine.Matrix3x3 = [s.savedZoom, 0, 0, 0, s.savedZoom, 0, 0, 0, 1];
        const mRotate: Engine.Matrix3x3 = [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
        const mFlip: Engine.Matrix3x3 = [s.flipH ? -1 : 1, 0, 0, 0, s.flipV ? -1 : 1, 0, 0, 0, 1];
        const mUnits: Engine.Matrix3x3 = [pxToUnits, 0, 0, 0, pxToUnits, 0, 0, 0, 1];
        const transform = Engine.mmul(mZoom, Engine.mmul(mRotate, Engine.mmul(mFlip, mUnits)));
        const displacement = Engine.transformPoint({ x: px, y: py }, transform);
        s.panX = -displacement.x;
        s.panY = -displacement.y;
        s.zoom = s.savedZoom;
        s.isZoomedOut = false;
        refreshView();
        return false;
      }

      if (s.showGuideline) {
        s.showGuideline = false;
        s.isWaitingToDrawNewLine = false;
        s.selectedLineIndex = -1;
        workspace.classList.remove("guideline-active");
        const toolbars = document.querySelectorAll(".line-settings-toolbar");
        toolbars.forEach(t => (t as HTMLElement).style.display = "none");
        const overlay = document.querySelector(".guidelines-overlay");
        if (overlay) (overlay as HTMLElement).style.display = "none";
        document.querySelectorAll(".btn-ghost").forEach(btn => {
          if (btn.querySelector(".material-symbols-rounded")?.textContent === "square_foot") {
            btn.classList.remove("active");
          }
        });
      }

      if (s.showDraftingToolbar && s.selectedRectangleIndex >= 0) {
        s.selectedRectangleIndex = -1;
        updateDraftingView();
        refreshView();
      }

      vs.isPanning = true;
      workspace.classList.add("is-panning");
      vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
      const rect = workspace.getBoundingClientRect();
      const pt = Engine.transformPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top }, vs.invCal);
      vs.startPan = { x: pt.x - s.panX, y: pt.y - s.panY };
      return true;
    },
    onDrag: (e: PointerEvent, dx: number, dy: number) => {
      if (!e.isPrimary) return false;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (s.showGuideline && s.isDrawing && vs.dragLineIndex >= 0 && vs.dragHandleIndex >= 0) {
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH } = getStitchedDimensions();
    
        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
        let patternPt = Engine.transformPoint(matPt, matToPattern);

        const line = s.lines[vs.dragLineIndex];
        if (vs.isShiftKey) {
          const p0 = line.points[0];
          const dx2 = patternPt.x - p0.x;
          const dy2 = patternPt.y - p0.y;
          const distVal = Math.hypot(dx2, dy2);
          let a = Math.atan2(-dy2, dx2);
          const degrees = (a * 180) / Math.PI;
          const snappedDegrees = Math.round(degrees / 45) * 45;
          const snappedRad = (snappedDegrees * Math.PI) / 180;
          patternPt = {
            x: p0.x + distVal * Math.cos(snappedRad),
            y: p0.y - distVal * Math.sin(snappedRad),
          };
        }

        line.points[vs.dragHandleIndex] = patternPt;
        s.lines[vs.dragLineIndex] = Engine.updateLineMeasurements(line, vs.isShiftKey);

        if (vs.drawRequestRef === null) {
          vs.drawRequestRef = requestAnimationFrame(() => {
            const guidelineCtx = {
              isPanning: vs.isPanning,
              workspaceRect: workspace.getBoundingClientRect(),
              totalW: getStitchedDimensions().totalW,
              totalH: getStitchedDimensions().totalH,
              isSVG: getStitchedDimensions().isSVG
            };
            const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
            guidelinesSvg.style.display = overlayResult.display;
            guidelinesSvg.innerHTML = overlayResult.innerHTML;

            magnifier.style.display = "block";
            magnifier.style.left = `${e.clientX - 125}px`;
            magnifier.style.top = `${e.clientY - 125 - 180}px`;
            
            const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, true);
            const patternW_px = totalW * Engine.PDF_TO_CSS_UNITS;
            const patternH_px = totalH * Engine.PDF_TO_CSS_UNITS;
            magContent.style.width = `${patternW_px}px`;
            magContent.style.height = `${patternH_px}px`;
            if (finalMatrix !== "none") {
              const rect = workspace.getBoundingClientRect();
              const localX = e.clientX - rect.left;
              const localY = e.clientY - rect.top;
              magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
            }
            vs.drawRequestRef = null;
          });
        }
        return false;
      }

      if (s.showDraftingToolbar && s.isDrawing && vs.dragRectIndex >= 0 && vs.dragRectHandleIndex >= 0) {
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH } = getStitchedDimensions();
    
        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
        const patternPt = Engine.transformPoint(matPt, matToPattern);

        const rectObj = s.rectangles[vs.dragRectIndex];
        
        // dragRectHandleIndex: 0=TL, 1=TR, 2=BR, 3=BL, 4=center
        if (vs.dragRectHandleIndex === 4) { // Center drag
           rectObj.x = patternPt.x - vs.startPan.x;
           rectObj.y = patternPt.y - vs.startPan.y;
        } else {
          // Resize corners
          let newX = rectObj.x;
          let newY = rectObj.y;
          let newW = rectObj.w;
          let newH = rectObj.h;

          // Compute new bounds based on which handle is dragged
          // We don't allow negative width/height; we just invert the x/y and w/h logic if it crosses.
          const x2 = rectObj.x + rectObj.w;
          const y2 = rectObj.y + rectObj.h;

          if (vs.dragRectHandleIndex === 0) { // Top-Left
            newX = Math.min(patternPt.x, x2);
            newY = Math.min(patternPt.y, y2);
            newW = x2 - newX;
            newH = y2 - newY;
          } else if (vs.dragRectHandleIndex === 1) { // Top-Right
            newX = Math.min(rectObj.x, patternPt.x);
            newY = Math.min(patternPt.y, y2);
            newW = Math.max(patternPt.x, rectObj.x) - newX;
            newH = y2 - newY;
          } else if (vs.dragRectHandleIndex === 2) { // Bottom-Right
            newX = Math.min(rectObj.x, patternPt.x);
            newY = Math.min(rectObj.y, patternPt.y);
            newW = Math.max(patternPt.x, rectObj.x) - newX;
            newH = Math.max(patternPt.y, rectObj.y) - newY;
          } else if (vs.dragRectHandleIndex === 3) { // Bottom-Left
            newX = Math.min(patternPt.x, x2);
            newY = Math.min(rectObj.y, patternPt.y);
            newW = x2 - newX;
            newH = Math.max(patternPt.y, rectObj.y) - newY;
          }
          
          if (vs.isShiftKey) {
             const maxDim = Math.max(newW, newH);
             newW = maxDim;
             newH = maxDim;
             if (vs.dragRectHandleIndex === 0) { newX = x2 - newW; newY = y2 - newH; }
             else if (vs.dragRectHandleIndex === 1) { newY = y2 - newH; }
             else if (vs.dragRectHandleIndex === 3) { newX = x2 - newW; }
          }
          
          rectObj.x = newX;
          rectObj.y = newY;
          rectObj.w = newW;
          rectObj.h = newH;
        }

        if (vs.drawRequestRef === null) {
          vs.drawRequestRef = requestAnimationFrame(() => {
            updateDraftingView();
            vs.drawRequestRef = null;
          });
        }
        return false;
      }

      if (vs.isPanning) {
        const pt = Engine.transformPoint({ x: e.clientX - rect.left, y: e.clientY - rect.top }, vs.invCal);
        s.panX = pt.x - vs.startPan.x;
        s.panY = pt.y - vs.startPan.y;
        if (vs.panRequestRef === null) {
          vs.panRequestRef = requestAnimationFrame(() => {
            updateTransform();
            vs.panRequestRef = null;
          });
        }
        return false;
      }
      return false;
    },
    onPointerUp: (e: PointerEvent) => {
      const s = Engine.settings;
      if (s.showGuideline && s.isDrawing) {
        if (vs.drawRequestRef !== null) {
          cancelAnimationFrame(vs.drawRequestRef);
          vs.drawRequestRef = null;
        }
        s.isDrawing = false;
        vs.dragLineIndex = -1;
        vs.dragHandleIndex = -1;
        magnifier.style.display = "none";
        workspace.classList.remove("dragging-handle");
        document.documentElement.classList.remove("dragging-handle-active");
        if (vs.isDrawingNewLine) {
          vs.isDrawingNewLine = false;
        }
        Engine.saveSettings();
        refreshView();
        return;
      }
      
      if (s.showDraftingToolbar && s.isDrawing) {
        if (vs.drawRequestRef !== null) {
          cancelAnimationFrame(vs.drawRequestRef);
          vs.drawRequestRef = null;
        }
        s.isDrawing = false;
        vs.dragRectIndex = -1;
        vs.dragRectHandleIndex = -1;
        workspace.classList.remove("dragging-handle");
        document.documentElement.classList.remove("dragging-handle-active");
        if (vs.isDrawingNewLine) {
          vs.isDrawingNewLine = false;
        }
        Engine.saveSettings();
        refreshView();
        return;
      }
      vs.isPanning = false;
      workspace.classList.remove("is-panning");
      if (vs.panRequestRef !== null) {
        cancelAnimationFrame(vs.panRequestRef);
        vs.panRequestRef = null;
      }
      updateTransform();
    }
  });

  const onPointerMove = (e: PointerEvent) => {
    const s = Engine.settings;
    if ((s.isMagnifying || (s.showGuideline && s.isWaitingToDrawNewLine)) && !s.isZoomedOut && !s.isDrawing) {
      magnifier.style.display = "block";
      const offsetY = s.showGuideline ? 180 : 0;
      magnifier.style.left = `${e.clientX - 125}px`;
      magnifier.style.top = `${e.clientY - 125 - offsetY}px`;
      const { totalW, totalH } = getStitchedDimensions();
  
      const patternW_px = totalW * Engine.PDF_TO_CSS_UNITS;
      const patternH_px = totalH * Engine.PDF_TO_CSS_UNITS;
      magContent.style.width = `${patternW_px}px`;
      magContent.style.height = `${patternH_px}px`;
      const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, true);
      if (finalMatrix !== "none") {
        const rect = workspace.getBoundingClientRect();
        const localX = e.clientX - rect.left, localY = e.clientY - rect.top;
        magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
      }
    } else if (!s.isDrawing) {
      magnifier.style.display = "none";
    }
  };

  workspace.addEventListener("pointermove", onPointerMove);

  return () => {
    cleanupGestures();
    workspace.removeEventListener("pointermove", onPointerMove);
  };
}
