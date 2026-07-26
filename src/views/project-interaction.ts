import * as Engine from "@/views/project-engine";
import { setupGestures } from "@/lib/gestures";
import { renderGuidelinesOverlay, getTransformedLineAngle } from "@/components/guideline-overlay";

export interface ProjectInteractionContext {
  elements: {
    container: HTMLElement;
    workspace: HTMLElement;
    magnifier: HTMLElement;
    magContent: HTMLElement;
    guidelinesSvg: SVGElement;
  };
  state: {
    isPanning: boolean;
    startPan: { x: number; y: number };
    invCal: Engine.Matrix3x3;
    panRequestRef: number | null;
    dragLineIndex: number;
    dragHandleIndex: number;
    isShiftKey: boolean;
    isDrawingNewLine: boolean;
  };
  callbacks: {
    updateTransform: () => void;
    refreshView: () => void;
    getStitchedDimensions: () => { totalW: number; totalH: number; isSVG: boolean };
  };
}

export function setupProjectInteractions(ctx: ProjectInteractionContext) {
  const { elements, state: vs, callbacks } = ctx;
  const { workspace, container, magnifier, magContent, guidelinesSvg } = elements;
  const { updateTransform, refreshView, getStitchedDimensions } = callbacks;

  const rotate = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    const oldPanX = s.panX;
    s.panX = -s.panY;
    s.panY = oldPanX;
    s.rotation = (s.rotation + 90) % 360;
    updateTransform();
    Engine.saveSettings();
    refreshView();
  };

  const flipH = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    s.rotation = (360 - s.rotation) % 360;
    s.flipH = !s.flipH;
    s.panX = -s.panX;
    updateTransform();
    Engine.saveSettings();
    refreshView();
  };

  const flipV = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    s.rotation = (360 - s.rotation) % 360;
    s.flipV = !s.flipV;
    s.panY = -s.panY;
    updateTransform();
    Engine.saveSettings();
    refreshView();
  };

  const recenter = () => {
    Engine.settings.showGuideline = false;
    Engine.settings.rotation = 0;
    Engine.settings.flipH = false;
    Engine.settings.flipV = false;
    Engine.settings.zoom = 1;
    Engine.settings.panX = 0;
    Engine.settings.panY = 0;
    updateTransform();
    Engine.saveSettings();
    refreshView();
  };

  const toggleGuideline = () => {
    const s = Engine.settings;
    s.showGuideline = !s.showGuideline;
    if (s.showGuideline) {
      s.isZoomedOut = false;
      s.isMagnifying = false;
      s.isWaitingToDrawNewLine = true;
    } else {
      s.isWaitingToDrawNewLine = false;
    }
    refreshView();
  };

  const deleteLine = () => {
    const s = Engine.settings;
    if (s.selectedLineIndex >= 0) {
      s.lines.splice(s.selectedLineIndex, 1);
      s.selectedLineIndex = s.lines.length - 1;
      Engine.saveSettings();
      refreshView();
    }
  };

  const alignToCenter = () => {
    const s = Engine.settings;
    if (s.selectedLineIndex < 0) return;
    const line = s.lines[s.selectedLineIndex];
    const [p0, p1] = line.points;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const patternAngleRad = Math.atan2(dy, dx);
    const patternAngleDeg = (patternAngleRad * 180) / Math.PI;

    const unitFactor = s.unit === "in" ? 1 : 2.54;
    const pxToUnits = unitFactor / 96;

    const T_origin_p0 = [1, 0, -p0.x, 0, 1, -p0.y, 0, 0, 1] as Engine.Matrix3x3;
    const rad = (-patternAngleDeg * Math.PI) / 180;
    const c = Math.cos(rad), sinVal = Math.sin(rad);
    const R_neg_angle = [c, -sinVal, 0, sinVal, c, 0, 0, 0, 1] as Engine.Matrix3x3;
    const F = [s.flipH ? -1 : 1, 0, 0, 0, s.flipV ? -1 : 1, 0, 0, 0, 1] as Engine.Matrix3x3;
    const S_zoom = [s.zoom, 0, 0, 0, s.zoom, 0, 0, 0, 1] as Engine.Matrix3x3;
    const S_to_units = [pxToUnits, 0, 0, 0, pxToUnits, 0, 0, 0, 1] as Engine.Matrix3x3;
    const T_mat_center = [1, 0, s.width / 2, 0, 1, s.height / 2, 0, 0, 1] as Engine.Matrix3x3;

    const U_new = Engine.mmul(T_mat_center, Engine.mmul(S_zoom, Engine.mmul(F, Engine.mmul(R_neg_angle, Engine.mmul(S_to_units, T_origin_p0)))));

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const pdfToCss = isSVG ? 1 : 96/72;
    Engine.decomposeUserMatrix(s, U_new, totalW, totalH, pdfToCss);
    Engine.saveSettings();
    updateTransform();
    refreshView();
  };

  const flipAlong = () => {
    const s = Engine.settings;
    if (s.selectedLineIndex < 0) return;
    const line = s.lines[s.selectedLineIndex];

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const pdfToCss = isSVG ? 1 : 96/72;

    const U_old = Engine.getPatternToMatMatrix(s, totalW, totalH, pdfToCss);
    const F_pattern = Engine.getFlipAlongLineMatrix(line.points);
    const U_new = Engine.mmul(U_old, F_pattern);

    Engine.decomposeUserMatrix(s, U_new, totalW, totalH, pdfToCss);
    Engine.saveSettings();
    updateTransform();
    refreshView();
  };

  const translatePatternByLine = () => {
    const s = Engine.settings;
    if (s.selectedLineIndex < 0) return;
    const line = s.lines[s.selectedLineIndex];
    const [p0, p1] = line.points;

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const pdfToCss = isSVG ? 1 : 96/72;

    const U_old = Engine.getPatternToMatMatrix(s, totalW, totalH, pdfToCss);
    const matP0 = Engine.transformPoint(p0, U_old);
    const matP1 = Engine.transformPoint(p1, U_old);

    const dx = matP1.x - matP0.x;
    const dy = matP1.y - matP0.y;

    s.panX += dx;
    s.panY += dy;

    line.points = [p1, p0];
    line.arrowEndIndex = line.arrowEndIndex === 0 ? 1 : 0;
    s.lines[s.selectedLineIndex] = Engine.updateLineMeasurements(line);

    Engine.saveSettings();
    updateTransform();
    refreshView();
  };

  const updateLineDistance = (val: string) => {
    const s = Engine.settings;
    if (s.selectedLineIndex < 0) return;
    const line = s.lines[s.selectedLineIndex];
    line.distance = val;
    const num = parseFloat(val);
    if (!isNaN(num)) {
      const p0 = line.points[0];
      const dx = line.points[1].x - p0.x;
      const dy = line.points[1].y - p0.y;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        const distInPixels = num * 96 * (line.unit === "cm" ? 1 / 2.54 : 1);
        line.points[1] = {
          x: p0.x + (dx / len) * distInPixels,
          y: p0.y + (dy / len) * distInPixels
        };
      }
    }
    Engine.saveSettings();
    updateTransform();
    refreshView();
  };

  const updateLineAngle = (val: string) => {
    const s = Engine.settings;
    if (s.selectedLineIndex < 0) return;
    const line = s.lines[s.selectedLineIndex];
    const num = parseFloat(val);
    if (!isNaN(num) && num >= 0 && num <= 360) {
      const { totalW, totalH, isSVG } = getStitchedDimensions();
      const pdfToCss = isSVG ? 1 : 96/72;

      const U_old = Engine.getPatternToMatMatrix(s, totalW, totalH, pdfToCss);

      const p0_mat = Engine.transformPoint(line.points[0], U_old);
      const rad = (num * Math.PI) / 180;
      const p1_mat = { x: p0_mat.x + 100 * Math.cos(rad), y: p0_mat.y - 100 * Math.sin(rad) };

      const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, pdfToCss);
      const p1_pat = Engine.transformPoint(p1_mat, matToPattern);

      const v = { x: p1_pat.x - line.points[0].x, y: p1_pat.y - line.points[0].y };
      const len = Math.hypot(v.x, v.y);
      if (len > 0) {
        v.x /= len;
        v.y /= len;
        const distVal = Engine.calculateLineDistance(line);
        const distInPixels = distVal * 96 * (line.unit === "cm" ? 1 / 2.54 : 1);
        line.points[1] = {
          x: line.points[0].x + v.x * distInPixels,
          y: line.points[0].y + v.y * distInPixels
        };
      }
    }
    line.angle = val;
    Engine.saveSettings();
    updateTransform();
    refreshView();
  };

  const toggleDraft = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    refreshView();
  };

  const toggleMagnify = () => {
    const s = Engine.settings;
    s.isMagnifying = !s.isMagnifying;
    if (s.isMagnifying) s.isZoomedOut = false;
    refreshView();
  };

  const toggleZoomOut = () => {
    const s = Engine.settings;
    s.isZoomedOut = !s.isZoomedOut;
    if (s.isZoomedOut) {
      s.isMagnifying = false;
      s.savedZoom = s.zoom;
      s.savedPanX = s.panX;
      s.savedPanY = s.panY;
    }
    refreshView();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      vs.isShiftKey = true;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (Engine.settings.isCalibrating) return;
    
    const key = e.key.toLowerCase();
    if (key === "r") rotate();
    if (key === "h") flipH();
    if (key === "v") flipV();
    if (key === "c") recenter();
    if (key === "l") toggleGuideline();
    if (key === "m") toggleMagnify();
    if (key === "z") toggleZoomOut();

    const moveAmount = Engine.settings.unit === "in" ? 1 / 8 : (1 / 8) * 2.54; // 1/8 inch converted to current units
    if (key === "arrowup") {
      Engine.settings.panY -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowdown") {
      Engine.settings.panY += moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowleft") {
      Engine.settings.panX -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowright") {
      Engine.settings.panX += moveAmount;
      updateTransform();
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      vs.isShiftKey = false;
    }
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;
  container.onkeyup = onKeyUp;

  setupGestures({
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
          refreshView();
          return false;
        }
      }

      if (s.showGuideline && e.button === 0 && s.isWaitingToDrawNewLine) {
        const rect = workspace.getBoundingClientRect();
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const pdfToCss = isSVG ? 1 : 96/72;
        vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, pdfToCss);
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

      if (s.isMagnifying) {
        s.isMagnifying = false;
        workspace.classList.remove("magnifying");
      }

      if (s.isZoomedOut) {
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
        const rect = workspace.getBoundingClientRect();
        const patternW_px = totalW * PDF_TO_CSS_UNITS;
        const patternH_px = totalH * PDF_TO_CSS_UNITS;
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
        s.selectedLineIndex = -1;
        workspace.classList.remove("guideline-active");
        const toolbars = document.querySelectorAll(".line-settings-toolbar");
        toolbars.forEach(t => (t as HTMLElement).style.display = "none");
        const overlay = document.querySelector(".guidelines-overlay");
        if (overlay) (overlay as HTMLElement).style.display = "none";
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
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const pdfToCss = isSVG ? 1 : 96/72;

        const matPt = Engine.transformPoint(client, vs.invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, pdfToCss);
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
        const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, pdfToCss, true);
        const patternW_px = totalW * pdfToCss;
        const patternH_px = totalH * pdfToCss;
        magContent.style.width = `${patternW_px}px`;
        magContent.style.height = `${patternH_px}px`;
        if (finalMatrix !== "none") {
          const localX = e.clientX - rect.left;
          const localY = e.clientY - rect.top;
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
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
        s.isDrawing = false;
        s.showGuideline = false;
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
      vs.isPanning = false;
      workspace.classList.remove("is-panning");
      if (vs.panRequestRef !== null) {
        cancelAnimationFrame(vs.panRequestRef);
        vs.panRequestRef = null;
      }
      updateTransform();
    }
  });

  workspace.addEventListener("pointermove", (e: PointerEvent) => {
    const s = Engine.settings;
    if ((s.isMagnifying || s.showGuideline) && !s.isZoomedOut && !s.isDrawing) {
      magnifier.style.display = "block";
      const offsetY = s.showGuideline ? 180 : 0;
      magnifier.style.left = `${e.clientX - 125}px`;
      magnifier.style.top = `${e.clientY - 125 - offsetY}px`;
      const { totalW, totalH, isSVG } = getStitchedDimensions();
      const pdfToCss = isSVG ? 1 : 96/72;
      const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, pdfToCss, true);
      const patternW_px = totalW * pdfToCss;
      const patternH_px = totalH * pdfToCss;
      magContent.style.width = `${patternW_px}px`;
      magContent.style.height = `${patternH_px}px`;
      if (finalMatrix !== "none") {
        const rect = workspace.getBoundingClientRect();
        const localX = e.clientX - rect.left, localY = e.clientY - rect.top;
        magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
      }
    } else if (!s.isDrawing) {
      magnifier.style.display = "none";
    }
  });

  return {
    rotate, flipH, flipV, recenter, toggleGuideline, deleteLine, alignToCenter,
    flipAlong, translatePatternByLine, updateLineDistance, updateLineAngle,
    toggleDraft, toggleMagnify, toggleZoomOut
  };
}
