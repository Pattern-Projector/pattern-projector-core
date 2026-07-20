import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import { renderStepper } from "@/components/stepper";
import { initEngine, currentPdfBuffer, cachedPrepData } from "@/views/prep-engine";
import { adjustMultilineTextSpacing } from "@/lib/svg-text-spacing";
import { setupGestures } from "@/lib/gestures";
import { renderLineSettings } from "@/components/line-settings";
import { renderGuidelineToolbar } from "@/components/guideline-toolbar";
import { renderGuidelinesOverlay, getTransformedLineAngle } from "@/components/guideline-overlay";

import "@/views/project.css";

// Track the last view to detect fresh navigation into the project view
let lastView = "";

// Module-level singletons for filters, ResizeObserver, and panning state
let filtersSvg: SVGElement | null = null;
let lastFilterTheme = "";
let recolorMatrixEl: SVGFEColorMatrixElement | null = null;
let erodeMorphologyEl: SVGFEMorphologyElement | null = null;

// Persistent guidelines interaction state

// Initialize filtersSvg and its children only once when the module loads
if (!filtersSvg) { // Ensure filtersSvg is only created once globally when the module loads
  filtersSvg = el("svg", { style: "visibility: hidden; position: absolute; width: 0; height: 0; pointer-events: none;", "aria-hidden": "true" }) as SVGElement;
  filtersSvg.innerHTML = `
    <filter id="image-erode" color-interpolation-filters="sRGB"><feMorphology operator="erode" radius="0"/></filter>
    <filter id="push-darks" color-interpolation-filters="sRGB">
      <feComponentTransfer><feFuncR type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncG type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncB type="gamma" amplitude="1" exponent="2" offset="0"/></feComponentTransfer>
    </filter>
    <filter id="recolor" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/></filter>
  `; // The erode filter is now handled by calibrate-grid.ts for calibration visuals
  recolorMatrixEl = filtersSvg.querySelector("#recolor feColorMatrix") as SVGFEColorMatrixElement;
  erodeMorphologyEl = filtersSvg.querySelector("#image-erode feMorphology") as SVGFEMorphologyElement;
  lastFilterTheme = "initial"; // Force initial update of recolor filter
}
PrepEngine.initEngine(); // Initialize worker once at module load

interface ProjectViewState {
  renderingFile: string;
  warnedFile: string;
  isPanning: boolean;
  startPan: { x: number, y: number };
  invCal: Engine.Matrix3x3;
  resizeObserver: ResizeObserver | null;
  currentUpdateTransform: (() => void) | null;
  lastObservedRect: { w: number, h: number };
  resizeDebounceTimer: number | null;
  panRequestRef: number | null;
  cachedPages: { el: SVGGElement, x: number, y: number, w: number, h: number }[];
  dragLineIndex: number;
  dragHandleIndex: number;
  isShiftKey: boolean;
  isDrawingNewLine: boolean;
}

export function renderProjectView() {
  const vs: ProjectViewState = {
    renderingFile: "",
    warnedFile: "",
    isPanning: false,
    startPan: { x: 0, y: 0 },
    invCal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    resizeObserver: null,
    currentUpdateTransform: null,
    lastObservedRect: { w: 0, h: 0 },
    resizeDebounceTimer: null,
    panRequestRef: null,
    cachedPages: [],
    dragLineIndex: -1,
    dragHandleIndex: -1,
    isShiftKey: false,
    isDrawingNewLine: false
  };
  const isFreshEntry = lastView !== "project";
  // Default to calibration mode whenever we "get to" this view from another view
  lastView = "project";

  const refreshView = () => state.triggerNotify();

  const updateCachedPages = () => {
    vs.cachedPages = Array.from(patternLayer.querySelectorAll('.pattern-page')).map(el => {
      return {
        el: el as SVGGElement,
        x: parseFloat(el.getAttribute('data-x') || '0'),
        y: parseFloat(el.getAttribute('data-y') || '0'),
        w: parseFloat(el.getAttribute('data-w') || '0'),
        h: parseFloat(el.getAttribute('data-h') || '0'),
      };
    });
  };

  const container = el("div", { class: "view-project" });
  
  const rotate = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    const oldPanX = s.panX;
    s.panX = -s.panY;
    s.panY = oldPanX;
    s.rotation = (s.rotation + 90) % 360;
    updateTransform();
    refreshView();
  };

  const flipH = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    s.rotation = (360 - s.rotation) % 360;
    s.flipH = !s.flipH;
    s.panX = -s.panX;
    updateTransform();
    refreshView();
  };

  const flipV = () => {
    const s = Engine.settings;
    s.showGuideline = false;
    s.rotation = (360 - s.rotation) % 360;
    s.flipV = !s.flipV;
    s.panY = -s.panY;
    updateTransform();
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

    const unitFactor = s.unit === "in" ? 1 : 2.54, matDPI = 96;
    const pxToUnits = unitFactor / matDPI;

    const T_origin_p0 = [1, 0, -p0.x, 0, 1, -p0.y, 0, 0, 1];
    const rad = (-patternAngleDeg * Math.PI) / 180;
    const c = Math.cos(rad), sinVal = Math.sin(rad);
    const R_neg_angle = [c, -sinVal, 0, sinVal, c, 0, 0, 0, 1];
    const F = [s.flipH ? -1 : 1, 0, 0, 0, s.flipV ? -1 : 1, 0, 0, 0, 1];
    const S_zoom = [s.zoom, 0, 0, 0, s.zoom, 0, 0, 0, 1];
    const S_to_units = [pxToUnits, 0, 0, 0, pxToUnits, 0, 0, 0, 1];
    const T_mat_center = [1, 0, s.width / 2, 0, 1, s.height / 2, 0, 0, 1];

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
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      vs.isShiftKey = false;
    }
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;
  container.onkeyup = onKeyUp;

  const calWrapper = el("div", { class: "calibration-offset", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const patternLayer = el("div", { class: "pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);
  const viewportRect = el("div", { class: "viewport-rect", style: "display: none;" });
  const guidelinesSvg = el("svg", { class: "guidelines-overlay" }) as SVGElement;



  const recenter = () => {
    Engine.settings.showGuideline = false;
    Engine.settings.rotation = 0;
    Engine.settings.flipH = false;
    Engine.settings.flipV = false;
    Engine.settings.zoom = 1;
    Engine.settings.panX = 0;
    Engine.settings.panY = 0;
    updateTransform();
    refreshView();
  };

  const workspace = el("div", { 
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""} ${Engine.settings.isMagnifying ? "magnifying" : ""} ${Engine.settings.showGuideline && !Engine.settings.isDrawing && Engine.settings.isWaitingToDrawNewLine ? "guideline-active" : ""} ${Engine.settings.isDrawing ? "drawing" : ""}`
  }, [calWrapper, viewportRect, magnifier, guidelinesSvg]);

  setupGestures({
    element: workspace,
    onPointerDown: (e: PointerEvent) => {
      if (!e.isPrimary) return false;
      const s = Engine.settings;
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
        
        // Directly update SVG to avoid rebuilding DOM and losing pointer capture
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
        return true; // Return true to let gestures track it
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

        // Directly update SVG to avoid losing pointer capture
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
        // Don't return false or refreshView, allow the click to initiate panning.
      }

      if (s.isZoomedOut) {
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72; // Conversion factor from PDF points to CSS pixels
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
        const displacement = Engine.transformPoint({ x: px, y: py }, transform); // Calculate displacement in pattern units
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
      vs.invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true); // Inverse calibration matrix for transforming screen coords to calibrated space
      const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, vs.invCal);
      vs.startPan = { x: pt.x - s.panX, y: pt.y - s.panY };
      return true;
    },
    onDrag: (e: PointerEvent, dx: number, dy: number) => {
      if (!e.isPrimary) return false;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (s.showGuideline && s.isDrawing && vs.dragLineIndex >= 0 && vs.dragHandleIndex >= 0) {
        const client = { x: e.clientX, y: e.clientY };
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
        const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, vs.invCal);
        s.panX = pt.x - vs.startPan.x;
        s.panY = pt.y - vs.startPan.y;
        if (vs.panRequestRef === null) {
          vs.panRequestRef = requestAnimationFrame(() => {
            updateTransform();
            vs.panRequestRef = null;
          });
        }
        return false; // we handled panning manually
      }

      // Magnifier is now handled by workspace pointermove
      
      return false;
    },
    onPointerUp: (e: PointerEvent) => {
      const s = Engine.settings;
      if (s.showGuideline && s.isDrawing) {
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
      vs.isPanning = false;
      workspace.classList.remove("is-panning");
      if (vs.panRequestRef !== null) {
        cancelAnimationFrame(vs.panRequestRef);
        vs.panRequestRef = null;
      }
      updateTransform();
    }
  });

  calWrapper.append(patternLayer);

  const getStitchedDimensions = () => {
    const isSVG = (state.currentFileName || "").toLowerCase().endsWith(".svg");
    const cols = PrepEngine.settings.currentLineCount;
    const totalPages = PrepEngine.currentPageSVGs.length;
    const rows = Math.ceil(totalPages / cols);
    const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
    const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
    const margin = PrepEngine.settings.currentHorizontalMargin;
    return {
      totalW: cols * pageWidth - (cols - 1) * margin,
      totalH: rows * pageHeight - (rows - 1) * margin,
      isSVG
    };
  };



  const updateFilters = () => {
    const theme = document.documentElement.dataset.theme || "light";
    if (theme === lastFilterTheme) return; // Only update if theme actually changed
    console.log("[ProjectView] Updating SVG recolor filter for theme:", theme);
    lastFilterTheme = theme;
    
    const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);
    if (recolorMatrixEl) { // recolorMatrixEl is a module-level singleton
      const matrixValues = recolourHex ? Engine.getRecolourMatrix(recolourHex) : "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"; // Default to identity matrix if no recolor
      recolorMatrixEl.setAttribute("values", matrixValues); // Always set, as it's cheap
    }
  };

  const updateTransform = () => {
    // Ensure vs.currentUpdateTransform always points to the latest updateTransform function
    vs.currentUpdateTransform = updateTransform;
    const s = Engine.settings; // Get latest settings
    const rect = workspace.getBoundingClientRect();
    // Guard against zero dimensions to prevent the perspective matrix from collapsing to identity
    if (rect.width <= 0 || rect.height <= 0 || s.points.length < 4) return;

    updateFilters(); // Update filters for theme changes
    if (erodeMorphologyEl) {
      const currentRadius = erodeMorphologyEl.getAttribute("radius");
      const newRadius = String(vs.isPanning ? 0 : Math.max(0, s.lineWeight - 1));
      if (currentRadius !== newRadius) {
        erodeMorphologyEl.setAttribute("radius", newRadius);
      }
    }
    // console.log("[ProjectView] updateTransform called. Workspace dimensions:", rect.width, rect.height, "isCalibrating:", s.isCalibrating);
    if (patternLayer.style.display !== (s.isCalibrating ? "none" : "block")) {
      patternLayer.style.display = s.isCalibrating ? "none" : "block";
    }
    
    const showGridOverlay = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;
    const newGridDisplay = showGridOverlay ? "block" : "none";
    if (gridOverlay.style.display !== newGridDisplay) {
      gridOverlay.style.display = newGridDisplay;
    }
    
    const theme = document.documentElement.dataset.theme || "light";
    const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);

    const newLineWeight = `${s.lineWeight}px`;
    if (patternLayer.style.getPropertyValue("--line-weight") !== newLineWeight) {
      patternLayer.style.setProperty("--line-weight", newLineWeight);
      magContent.style.setProperty("--line-weight", newLineWeight);
    }

    const newQualityFilter = vs.isPanning ? "none" : Engine.getQualityFilter(s.lineWeight - 1, s.isMagnifying);
    if (patternLayer.style.getPropertyValue("--quality-filter") !== newQualityFilter) {
      patternLayer.style.setProperty("--quality-filter", newQualityFilter);
    }

    const newThemeFilter = Engine.getThemeFilter(recolourHex);
    if (patternLayer.style.getPropertyValue("--theme-filter") !== newThemeFilter) {
      patternLayer.style.setProperty("--theme-filter", newThemeFilter); // Apply theme filter to child SVG
      magContent.style.setProperty("--theme-filter", newThemeFilter); // Magnifier only needs theme filter
    }
    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    const patternW_px = totalW * PDF_TO_CSS_UNITS;
    const patternH_px = totalH * PDF_TO_CSS_UNITS;
    
    if (s.isZoomedOut) {
      calWrapper.style.transform = "none";
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
      patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;
      patternLayer.style.width = `${patternW_px}px`;
      patternLayer.style.height = `${patternH_px}px`;
      calWrapper.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;

      const unitFactor = s.unit === "in" ? 1 : 2.54, pxToUnits = unitFactor / 96;
      const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom, matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;
      const rad = (-s.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
      let rx = ux * cos - uy * sin, ry = ux * sin + uy * cos; // Rotate pan coordinates
      if (s.flipH) rx = -rx; if (s.flipV) ry = -ry;

      viewportRect.style.display = "block";
      viewportRect.style.width = `${matW_screen}px`; viewportRect.style.height = `${matH_screen}px`;
      const cx = rect.width / 2 + (rx / pxToUnits) * fitScale;
      const cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
      viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;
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
      return;
    }

    const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS, true);
    calWrapper.style.transform = "none";
    patternLayer.style.transform = finalMatrix;
    patternLayer.style.width = `${patternW_px}px`;
    patternLayer.style.height = `${patternH_px}px`;
    
    if (!s.isZoomedOut && vs.cachedPages.length > 0) {
      const invCalForCull = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
      const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS);
      
      const p1 = Engine.transformPoint(Engine.transformPoint({ x: rect.left, y: rect.top }, invCalForCull), matToPattern);
      const p2 = Engine.transformPoint(Engine.transformPoint({ x: rect.right, y: rect.top }, invCalForCull), matToPattern);
      const p3 = Engine.transformPoint(Engine.transformPoint({ x: rect.right, y: rect.bottom }, invCalForCull), matToPattern);
      const p4 = Engine.transformPoint(Engine.transformPoint({ x: rect.left, y: rect.bottom }, invCalForCull), matToPattern);
  
      const buffer = 10000; // Increased Overscan buffer to prevent cutoffs when rotated
      const minX = Math.min(p1.x, p2.x, p3.x, p4.x) / PDF_TO_CSS_UNITS - buffer;
      const maxX = Math.max(p1.x, p2.x, p3.x, p4.x) / PDF_TO_CSS_UNITS + buffer;
      const minY = Math.min(p1.y, p2.y, p3.y, p4.y) / PDF_TO_CSS_UNITS - buffer;
      const maxY = Math.max(p1.y, p2.y, p3.y, p4.y) / PDF_TO_CSS_UNITS + buffer;
  
      for (const page of vs.cachedPages) {
        const isVisible = !(page.x + page.w < minX || page.x > maxX || page.y + page.h < minY || page.y > maxY);
        const newDisplay = isVisible ? "block" : "none";
        if (page.el.style.display !== newDisplay) {
          page.el.style.display = newDisplay;
        }
      }
    }

    calWrapper.style.transform = "none"; patternLayer.style.transform = finalMatrix;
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
  };
  vs.currentUpdateTransform = updateTransform;

  const showOnePageModal = () => {
    const modalContent = el("div", { class: "modal-content" }, [
      el("h2", {}, ["Only one page can be projected"]),
      el("p", {}, ["If you'd like to stitch together your pattern and export it as a single page, go to the prep view."]),
      el("div", { class: "modal-actions" }, [
        el("button", { class: "btn-ghost", onclick: () => {
          overlay.remove();
          state.view = "prep";
        } }, ["Go to Prep"]),
        el("button", { class: "btn-primary", onclick: () => {
          overlay.remove();
          Engine.settings.isCalibrating = false;
          refreshView();
        } }, ["Continue"])
      ])
    ]);

    const overlay = el("div", {
      class: "modal-overlay",
      onclick: (e: Event) => {
        if (e.target === overlay) overlay.remove();
      }
    }, [modalContent]);

    document.body.appendChild(overlay);
  };

  const hasRealContent = () => PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

  const initPattern = async () => {
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";
    const getEnabledLayers = () => PrepEngine.cachedPrepData?.layers ? PrepEngine.cachedPrepData.layers.filter((l: any) => l.visible !== false).map((l: any) => l.id) : null;
    const getDisabledStyles = () => PrepEngine.cachedPrepData?.lineStyles ? PrepEngine.cachedPrepData.lineStyles.filter((s: any) => s.visible === false).map((s: any) => s.id) : [];
    const getStyleOverrides = () => {
      const overrides: Record<string, { fontSize?: number, strokeWidth?: number }> = {};
      if (PrepEngine.cachedPrepData?.lineStyles) {
        PrepEngine.cachedPrepData.lineStyles.forEach((s: any) => {
          const styleGroupId = s.id.split(":::")[0].replace("#", "");
          if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
            overrides[styleGroupId] = {
              fontSize: s.fontSizeOverride,
              strokeWidth: s.strokeWidthOverride
            };
          }
        });
      }
      return overrides;
    };

    // Initialize worker and set the message handler for this view
    PrepEngine.initEngine((data: any) => { // Use initEngine to set the primary handler for this view
      if (data.type === "RESULT") { 
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); 
        vs.renderingFile = ""; 
        
        const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
        const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
        const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin, "column", "top", true);
        patternLayer.innerHTML = stitchedSvg;
        updateCachedPages();
        if (magnifier.firstChild) (magnifier.firstChild as HTMLElement).innerHTML = stitchedSvg;
        
        adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
        if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);

        updateTransform(); 
      }
      else if (data.type === "METADATA") { 
        // Metadata is a significant change (page count/dimensions), so we refresh the view structure once
        refreshView(); 
        const isMultiPage = data.pageCount > 1;
        const range = isMultiPage ? "1" : "1-";
        PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() }); 
      }
    });
    
    if (hasRealContent() || vs.renderingFile === state.currentFileName) {
      if (hasRealContent()) {
        const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
        if (isMultiPage) {
          vs.renderingFile = state.currentFileName;
          PrepEngine.postToWorker({ type: "RENDER", pageRange: "1", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() });
        } else {
          const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
          const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
          const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin, "column", "top", true);
          patternLayer.innerHTML = stitchedSvg;
          updateCachedPages();
          (magnifier.firstChild as HTMLElement).innerHTML = stitchedSvg;
          adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
          if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);
          updateTransform();
        }
      }
      return;
    }
    vs.renderingFile = state.currentFileName;

    if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      const text = await state.fileData.text();
      PrepEngine.resetSession(state.currentFileName);
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 800 }, svgs: [text], viewTransform: null });
      const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
      if (svgEl && PrepEngine.cachedPrepData) {
        const vb = svgEl.viewBox.baseVal;
        let w = vb.width, h = vb.height;
        if (!w || !h) {
          const wAttr = svgEl.getAttribute("width"), hAttr = svgEl.getAttribute("height");
          w = wAttr ? parseFloat(wAttr) : 1000;
          h = hAttr ? parseFloat(hAttr) : 800;
        }
        PrepEngine.cachedPrepData.dimensions = { width: w, height: h };
      }
      PrepEngine.updateCurrentSVGs([text]); patternLayer.innerHTML = text; (magnifier.firstChild as HTMLElement).innerHTML = text; // Update content immediately for SVG
      updateCachedPages();
      adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
      if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);
      vs.renderingFile = ""; updateTransform(); refreshView();
    } else if (state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer(); 
      PrepEngine.resetSession(state.currentFileName);
      PrepEngine.setPdfBuffer(buf); 
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: buf, layers: null, pageCount: 0, lineStyles: null, dimensions: null, svgs: null, viewTransform: null });
      PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPdfBuffer) {
      if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      else {
        const isMultiPage = PrepEngine.cachedPrepData.pageCount > 1;
        const range = isMultiPage ? "1" : "1-";
        PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() });
      }
    }
  };
  initPattern();

  const showGridOverlayInitial = Engine.settings.isCalibrating || Engine.settings.showGrid || Engine.settings.showBorder || Engine.settings.showPaper || Engine.settings.showFlipLines || Engine.settings.showWrongSide;

  const gridOverlay = el("div", { class: "project-grid-overlay", style: `display: ${showGridOverlayInitial ? "block" : "none"}; pointer-events: ${Engine.settings.isCalibrating ? "auto" : "none"};` }, [
    renderCalibrateGrid(Engine.settings, { onUpdate: updateTransform, isOverlay: !Engine.settings.isCalibrating, theme: document.documentElement.dataset.theme as any || "light", hideGrid: !Engine.settings.isCalibrating })
  ]);
  
  const toolbar = renderProjectToolbar(Engine.settings, { 
    updateTransform, refreshView, recenter, rotate, flipH, flipV, toggleMagnify, toggleZoomOut,
    toggleLineSettings: () => { console.log("toggle line settings"); Engine.settings.showGuideline = false; Engine.settings.showLineSettings = !Engine.settings.showLineSettings; refreshView(); },
    resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.showGuideline = false; Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); refreshView(); },
    startProjecting: () => {
      const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
      if (isMultiPage && vs.warnedFile !== state.currentFileName) {
        vs.warnedFile = state.currentFileName;
        showOnePageModal();
      } else {
        Engine.settings.isCalibrating = false;
        refreshView();
      }
    },
    toggleDraft,
    toggleGuideline,
    deleteLine,
    alignToCenter,
    flipAlong,
    translatePatternByLine,
    updateLineDistance,
    updateLineAngle
  });
  toolbar.classList.add("calibrate-toolbar");

  workspace.addEventListener("pointermove", (e: PointerEvent) => {
    const s = Engine.settings;
    if (s.isMagnifying && !s.isZoomedOut && !s.isDrawing) {
      magnifier.style.display = "block";
      magnifier.style.left = `${e.clientX - 125}px`; magnifier.style.top = `${e.clientY - 125}px`;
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

  // Initial content setup for patternLayer and magContent
  // This initial content is now set by updateTransform or worker callbacks
  // patternLayer.innerHTML = initialContent;
  // magContent.innerHTML = initialContent;

  // Set initial display for patternLayer and magContent based on calibration state
  patternLayer.style.display = Engine.settings.isCalibrating ? "none" : "block";
  magContent.style.display = Engine.settings.isCalibrating ? "none" : "block";

  // Append filtersSvg to the container.
  const mainArea = el("div", { class: "project-main-area" }, [workspace, gridOverlay, renderLineSettings(Engine.settings, {
      onUpdateTransform: () => {
        if (vs.currentUpdateTransform) vs.currentUpdateTransform();
      },
      onSaveSettings: Engine.saveSettings
    }), renderGuidelineToolbar(Engine.settings, {
      onDeleteLine: deleteLine,
      onAlignToCenter: alignToCenter,
      onFlipAlong: flipAlong,
      onTranslatePatternByLine: translatePatternByLine,
      onUpdateLineDistance: updateLineDistance,
      onUpdateLineAngle: updateLineAngle,
      getTransformedLineAngle: (line) => getTransformedLineAngle(line, Engine.settings, {
        isPanning: vs.isPanning,
        workspaceRect: workspace.getBoundingClientRect(),
        totalW: getStitchedDimensions().totalW,
        totalH: getStitchedDimensions().totalH,
        isSVG: getStitchedDimensions().isSVG
      })
    })]);
  if (filtersSvg) {
    mainArea.prepend(filtersSvg); // Prepend to ensure filters are available before elements that use them
  }
  container.append(mainArea);
  container.append(toolbar);
  
  // Initialize ResizeObserver only once
  if (!vs.resizeObserver) {
    vs.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      const ws = document.querySelector(".project-workspace");
      if (!entry || !ws) { 
        if (vs.resizeObserver) vs.resizeObserver.disconnect(); // Disconnect if workspace is no longer in DOM
        console.log("[ProjectView] ResizeObserver disconnected due to detached workspace.");
        return;
      }
      const { width, height } = entry.contentRect;
      const roundedWidth = Math.round(width);
      const roundedHeight = Math.round(height);
      if (roundedWidth === 0 || roundedHeight === 0 || (roundedWidth === Math.round(vs.lastObservedRect.w) && roundedHeight === Math.round(vs.lastObservedRect.h))) {
        return; // Guard against loops caused by sub-pixel fluctuations or layout shifts
      }
      vs.lastObservedRect = { w: width, h: height };
      if (vs.currentUpdateTransform) vs.currentUpdateTransform(); // Directly call updateTransform
    });
  }

  // Use requestAnimationFrame followed by a tick to ensure the browser has finished
  // layout before we measure dimensions or load persistent settings.
  requestAnimationFrame(() => {
    if (workspace.isConnected) {
      container.focus();
      Engine.loadSettings().then(() => {
        // Only force calibration mode if we are entering the view fresh
        if (isFreshEntry) {
          Engine.settings.isCalibrating = true;
        }

        if (vs.resizeObserver) {
          vs.resizeObserver.disconnect();
          vs.resizeObserver.observe(workspace);
        }
        updateTransform(); // Ensure new nodes are transformed immediately
      });
    }
  });

  return container;
}
