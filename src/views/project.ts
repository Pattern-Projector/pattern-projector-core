import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import { renderStepper } from "@/components/stepper";
import { adjustMultilineTextSpacing } from "@/views/prep";
import { WebGLTileRenderer } from "@/views/project-webgl";
import "@/views/project.css";

let renderingFile = "";
// Track the last view to detect fresh navigation into the project view
let lastView = "";
let warnedFile = "";

// Module-level singletons for filters, ResizeObserver, and panning state
let filtersSvg: SVGElement | null = null;
let lastFilterTheme = "";
let recolorMatrixEl: SVGFEColorMatrixElement | null = null;
let erodeMorphologyEl: SVGFEMorphologyElement | null = null;
let isPanning = false;
let startPan = { x: 0, y: 0 }; // Persistent pan state
let invCal: Engine.Matrix3x3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]; // Persistent calibration state
let resizeObserver: ResizeObserver | null = null;
let currentUpdateTransform: (() => void) | null = null;
let lastObservedRect = { w: 0, h: 0 };
let resizeDebounceTimer: number | null = null;

// WebGL renderer singleton — created once, re-appended on each view render
let webglRenderer: WebGLTileRenderer | null = null;
let webglCanvas: HTMLCanvasElement | null = null;
let currentSvgText = "";    // raw SVG text kept for magnifier + line-weight re-raster
let currentSvgW = 0;
let currentSvgH = 0;

// Persistent guidelines interaction state
let dragLineIndex = -1;
let dragHandleIndex = -1;
let isShiftKey = false;
let isDrawingNewLine = false;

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

// Initialize the WebGL canvas + renderer once
if (!webglCanvas) {
  webglCanvas = document.createElement("canvas");
  webglCanvas.style.cssText = "position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none;";
  try {
    webglRenderer = new WebGLTileRenderer(webglCanvas);
    // Re-render whenever a tile finishes uploading to GPU
    webglRenderer.onTileReady = () => currentUpdateTransform?.();
  } catch (e) {
    console.warn("[ProjectView] WebGL unavailable, falling back to innerHTML:", e);
    webglCanvas = null;
  }
}

PrepEngine.initEngine(); // Initialize worker once at module load

export function renderProjectView() {
  const isFreshEntry = lastView !== "project";
  // Default to calibration mode whenever we "get to" this view from another view
  lastView = "project";

  const refreshView = () => state.triggerNotify();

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
      s.isMagnifying = true;
    } else {
      s.isMagnifying = false;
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
      isShiftKey = true;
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
      isShiftKey = false;
    }
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;
  container.onkeyup = onKeyUp;

  const calWrapper = el("div", { class: "calibration-offset", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });

  // Fallback innerHTML layer used when WebGL is unavailable
  const patternLayer = el("div", { class: "pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating || webglRenderer ? "none" : "block"};` });

  // Magnifier keeps innerHTML — it's tiny, only shown during guideline drawing, always sharp
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);
  const viewportRect = el("div", { class: "viewport-rect", style: "display: none;" });
  const guidelinesSvg = el("svg", { class: "guidelines-overlay" }) as SVGElement;

  const getTransformedLineAngle = (line: Engine.Line): number => {
    const s = Engine.settings;
    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const pdfToCss = isSVG ? 1 : 96/72;

    const U_old = Engine.getPatternToMatMatrix(s, totalW, totalH, pdfToCss);

    const p0 = Engine.transformPoint(line.points[0], U_old);
    const p1 = Engine.transformPoint(line.points[1], U_old);

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    let a = (Math.atan2(-dy, dx) * 180) / Math.PI;
    if (a < 0) a += 360;
    if (a === 360) a = 0;
    return Math.round(a);
  };

  const updateGuidelines = () => {
    const s = Engine.settings;
    if (s.isCalibrating) {
      guidelinesSvg.innerHTML = "";
      guidelinesSvg.style.display = "none";
      return;
    }
    guidelinesSvg.style.display = "block";

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const pdfToCss = isSVG ? 1 : 96/72;

    let combinedMatrix: Engine.Matrix3x3;
    if (s.isZoomedOut) {
      const patternW_px = totalW * pdfToCss;
      const patternH_px = totalH * pdfToCss;
      const rect = workspace.getBoundingClientRect();
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);

      const T1: Engine.Matrix3x3 = [1, 0, rect.width / 2, 0, 1, rect.height / 2 + 40, 0, 0, 1];
      const S: Engine.Matrix3x3 = [fitScale, 0, 0, 0, fitScale, 0, 0, 0, 1];
      const T2: Engine.Matrix3x3 = [1, 0, -patternW_px / 2, 0, 1, -patternH_px / 2, 0, 0, 1];
      const S_pdf: Engine.Matrix3x3 = [pdfToCss, 0, 0, 0, pdfToCss, 0, 0, 0, 1];

      combinedMatrix = Engine.mmul(T1, Engine.mmul(S, Engine.mmul(T2, S_pdf)));
    } else {
      const U_old = Engine.getPatternToMatMatrix(s, totalW, totalH, pdfToCss);
      const calMatrix = Engine.getPerspectiveMatrix(s.points, s.width, s.height);
      combinedMatrix = Engine.mmul(calMatrix, U_old);
    }

    let paths = "";
    s.lines.forEach((line, index) => {
      const p0 = Engine.transformPoint(line.points[0], combinedMatrix);
      const p1 = Engine.transformPoint(line.points[1], combinedMatrix);
      const isSelected = (index === s.selectedLineIndex);

      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const angle = Math.atan2(dy, dx);
      const flatAngle = angle + Math.PI / 2;

      const arrowEnd = (line.arrowEndIndex !== 0) ? 1 : 0;
      const pArrow = arrowEnd === 1 ? p1 : p0;
      const pFlat = arrowEnd === 1 ? p0 : p1;
      const arrowAngle = arrowEnd === 1 ? angle : angle + Math.PI;

      // 1. Draw hit target line (transparent, thick) always
      paths += `<line class="line-hit-target" x1="${p0.x}" y1="${p0.y}" x2="${p1.x}" y2="${p1.y}" data-line-index="${index}" stroke="rgba(0,0,0,0)" stroke-width="48" style="pointer-events: stroke; cursor: pointer; stroke: rgba(0,0,0,0) !important; stroke-width: 48px !important;" />`;

      // 2. Draw main line
      paths += `<line class="line-main ${isSelected ? "selected" : ""}" x1="${p0.x}" y1="${p0.y}" x2="${p1.x}" y2="${p1.y}" style="pointer-events: none;" />`;

      if (isSelected) {
        // 2. Draw perpendicular whisker at the flat end
        const fx1 = pFlat.x + 16 * Math.cos(flatAngle);
        const fy1 = pFlat.y + 16 * Math.sin(flatAngle);
        const fx2 = pFlat.x - 16 * Math.cos(flatAngle);
        const fy2 = pFlat.y - 16 * Math.sin(flatAngle);
        paths += `<line class="selected" x1="${fx1}" y1="${fy1}" x2="${fx2}" y2="${fy2}" style="stroke-dasharray: none;" />`;

        // 3. Draw perpendicular whisker at the arrow end
        const ax1 = pArrow.x + 16 * Math.cos(flatAngle);
        const ay1 = pArrow.y + 16 * Math.sin(flatAngle);
        const ax2 = pArrow.x - 16 * Math.cos(flatAngle);
        const ay2 = pArrow.y - 16 * Math.sin(flatAngle);
        paths += `<line class="selected" x1="${ax1}" y1="${ay1}" x2="${ax2}" y2="${ay2}" style="stroke-dasharray: none;" />`;

        // 4. Draw arrowhead
        const cosA = Math.cos(arrowAngle);
        const sinA = Math.sin(arrowAngle);
        const v0x = pArrow.x;
        const v0y = pArrow.y;
        const v1x = pArrow.x - 16 * cosA - 8 * sinA;
        const v1y = pArrow.y - 16 * sinA + 8 * cosA;
        const v2x = pArrow.x - 16 * cosA + 8 * sinA;
        const v2y = pArrow.y - 16 * sinA - 8 * cosA;
        paths += `<polygon class="arrowhead selected" points="${v0x},${v0y} ${v1x},${v1y} ${v2x},${v2y}" />`;

        // 5. Draw large transparent hit-target circles for dragging
        paths += `<circle class="handle selected" cx="${p0.x}" cy="${p0.y}" r="24" data-line-index="${index}" data-handle-index="0" style="fill: rgba(0,0,0,0); stroke: rgba(0,0,0,0); pointer-events: all; cursor: pointer;" />`;
        paths += `<circle class="handle selected" cx="${p1.x}" cy="${p1.y}" r="24" data-line-index="${index}" data-handle-index="1" style="fill: rgba(0,0,0,0); stroke: rgba(0,0,0,0); pointer-events: all; cursor: pointer;" />`;

        // 6. Draw text label using transformed angle
        const text = `${line.distance}${line.unit} ${getTransformedLineAngle(line)}°`;
        paths += `<text x="${pArrow.x}" y="${pArrow.y - 20}" text-anchor="middle">${text}</text>`;
      }
    });

    if (guidelinesSvg.innerHTML !== paths) {
      guidelinesSvg.innerHTML = paths;
    }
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
    refreshView();
  };

  const workspace = el("div", { 
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""} ${Engine.settings.isMagnifying ? "magnifying" : ""} ${Engine.settings.showGuideline && !Engine.settings.isDrawing ? "guideline-active" : ""} ${Engine.settings.isDrawing ? "drawing" : ""}`,
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;
      const target = e.target as SVGElement;
      
      if (target.classList && target.classList.contains("handle")) {
        dragLineIndex = parseInt(target.getAttribute("data-line-index") || "-1");
        dragHandleIndex = parseInt(target.getAttribute("data-handle-index") || "-1");
        s.selectedLineIndex = dragLineIndex;
        s.lines[dragLineIndex].arrowEndIndex = dragHandleIndex;
        s.isDrawing = true;
        s.showGuideline = true;
        s.isMagnifying = true;
        workspace.classList.add("dragging-handle");
        document.documentElement.classList.add("dragging-handle-active");
        invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        refreshView();
        return;
      }

      const lineIndexAttr = target.getAttribute("data-line-index");
      if (lineIndexAttr !== null && target.classList && target.classList.contains("line-hit-target")) {
        const lineIndex = parseInt(lineIndexAttr);
        if (lineIndex >= 0) {
          s.selectedLineIndex = lineIndex;
          s.showGuideline = true;
          s.isMagnifying = true;
          refreshView();
          return;
        }
      }

      if (s.showGuideline) {
        const rect = workspace.getBoundingClientRect();
        const client = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const pdfToCss = isSVG ? 1 : 96/72;
        invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
        const matPt = Engine.transformPoint(client, invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, pdfToCss);
        const patternPt = Engine.transformPoint(matPt, matToPattern);

        const newLine = Engine.createLine(patternPt, patternPt, s.unit);
        s.lines.push(newLine);
        s.selectedLineIndex = s.lines.length - 1;
        dragLineIndex = s.selectedLineIndex;
        dragHandleIndex = 1;
        s.isDrawing = true;
        isDrawingNewLine = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        refreshView();
        return;
      }

      if (s.isMagnifying) {
        s.isMagnifying = false;
        refreshView();
        return;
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
        return;
      }

      isPanning = true;
      invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true); // Inverse calibration matrix for transforming screen coords to calibrated space
      const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, invCal);
      startPan = { x: pt.x - s.panX, y: pt.y - s.panY };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (s.showGuideline && s.isDrawing && dragLineIndex >= 0 && dragHandleIndex >= 0) {
        const client = { x: e.clientX, y: e.clientY };
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const pdfToCss = isSVG ? 1 : 96/72;

        const matPt = Engine.transformPoint(client, invCal);
        const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH, pdfToCss);
        let patternPt = Engine.transformPoint(matPt, matToPattern);

        const line = s.lines[dragLineIndex];
        if (isShiftKey) {
          const p0 = line.points[0];
          const dx = patternPt.x - p0.x;
          const dy = patternPt.y - p0.y;
          const distVal = Math.hypot(dx, dy);
          let a = Math.atan2(-dy, dx);
          const degrees = (a * 180) / Math.PI;
          const snappedDegrees = Math.round(degrees / 45) * 45;
          const snappedRad = (snappedDegrees * Math.PI) / 180;
          patternPt = {
            x: p0.x + distVal * Math.cos(snappedRad),
            y: p0.y - distVal * Math.sin(snappedRad),
          };
        }

        line.points[dragHandleIndex] = patternPt;
        s.lines[dragLineIndex] = Engine.updateLineMeasurements(line, isShiftKey);
        updateGuidelines();

        // Update loupe (magnifier) at drawing/drag position, offset 180px above the pointer
        magnifier.style.display = "block";
        magnifier.style.left = `${e.clientX - 125}px`;
        magnifier.style.top = `${e.clientY - 125 - 180}px`;
        const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, pdfToCss);
        if (finalMatrix !== "none") {
          const localX = e.clientX - rect.left;
          const localY = e.clientY - rect.top;
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
        }

        return;
      }

      if (isPanning) {
        console.time("pan: total-frame");
        console.time("pan: transformPoint");
        const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, invCal);
        s.panX = pt.x - startPan.x;
        s.panY = pt.y - startPan.y;
        console.timeEnd("pan: transformPoint");
        
        console.time("pan: updateTransform");
        updateTransform();
        console.timeEnd("pan: updateTransform");
        console.timeEnd("pan: total-frame");
      }

      if (s.isMagnifying && !s.isZoomedOut) {
        magnifier.style.display = "block";
        magnifier.style.left = `${e.clientX - 125}px`; magnifier.style.top = `${e.clientY - 125}px`;
        const { totalW, totalH, isSVG } = getStitchedDimensions();
        const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, isSVG ? 1 : 96/72);
        if (finalMatrix !== "none") {
          const localX = e.clientX - rect.left, localY = e.clientY - rect.top;
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
        }
      } else if (!s.isDrawing) { magnifier.style.display = "none"; }
    },
    onpointerup: (e: PointerEvent) => {
      const s = Engine.settings;
      if (s.showGuideline && s.isDrawing) {
        s.isDrawing = false;
        dragLineIndex = -1;
        dragHandleIndex = -1;
        magnifier.style.display = "none";
        workspace.classList.remove("dragging-handle");
        document.documentElement.classList.remove("dragging-handle-active");
        if (isDrawingNewLine) {
          isDrawingNewLine = false;
          if (s.lines.length === 1) {
            s.showGuideline = false;
            s.isMagnifying = false;
          }
        }
        Engine.saveSettings();
        refreshView();
        return;
      }
      isPanning = false;
      updateTransform();
    },
    onpointercancel: () => {
      const s = Engine.settings;
      if (s.showGuideline && s.isDrawing) {
        s.isDrawing = false;
        dragLineIndex = -1;
        dragHandleIndex = -1;
        magnifier.style.display = "none";
        workspace.classList.remove("dragging-handle");
        document.documentElement.classList.remove("dragging-handle-active");
        if (isDrawingNewLine) {
          isDrawingNewLine = false;
          if (s.lines.length === 1) {
            s.showGuideline = false;
            s.isMagnifying = false;
          }
        }
        Engine.saveSettings();
        refreshView();
        return;
      }
      isPanning = false;
      updateTransform();
    },
    onlostpointercapture: () => {
      const s = Engine.settings;
      if (s.showGuideline && s.isDrawing) {
        s.isDrawing = false;
        dragLineIndex = -1;
        dragHandleIndex = -1;
        magnifier.style.display = "none";
        workspace.classList.remove("dragging-handle");
        document.documentElement.classList.remove("dragging-handle-active");
        if (isDrawingNewLine) {
          isDrawingNewLine = false;
          if (s.lines.length === 1) {
            s.showGuideline = false;
            s.isMagnifying = false;
          }
        }
        Engine.saveSettings();
        refreshView();
        return;
      }
      isPanning = false;
      updateTransform();
    },
    onwheel: (e: WheelEvent) => { e.preventDefault(); }
  }, [calWrapper, viewportRect, magnifier, guidelinesSvg]);

  calWrapper.append(patternLayer);
  // Re-append the persistent WebGL canvas on every view render so it ends up inside the new workspace
  if (webglCanvas) workspace.appendChild(webglCanvas);

  /** Sets the SVG pattern. Routes to WebGL renderer when available, falls back to innerHTML. */
  const setPatternSvg = (svgText: string, width: number, height: number) => {
    currentSvgText = svgText;
    currentSvgW = width;
    currentSvgH = height;
    console.log(`[ProjectView] setPatternSvg ${width}x${height}, webgl=${!!webglRenderer}, svgLen=${svgText.length}`);
    // Magnifier always uses live SVG DOM so it stays vector-sharp at 2× zoom
    if (magnifier.firstChild) (magnifier.firstChild as HTMLElement).innerHTML = svgText;
    if (webglRenderer) {
      webglRenderer.setPattern(svgText, width, height, Engine.settings.lineWeight);
    } else {
      patternLayer.innerHTML = svgText;
    }
  };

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

  const renderLineSettings = () => {
    const s = Engine.settings;
    console.log("[ProjectView] renderLineSettings called.")
    console.log(s.showLineSettings)
    if (!s.showLineSettings || s.isCalibrating) return el("div", { style: "display: none" });
    return el("div", { class: "line-settings-toolbar" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Stroke"]),
        renderStepper(s.lineWeight, 1, 10, (val) => {
          s.lineWeight = val;
          if (webglRenderer) webglRenderer.updateLineWeight(val);
          updateTransform();
          Engine.saveSettings();
        })
      ])
    ]);
  };

  const renderGuidelineToolbar = () => {
    const s = Engine.settings;
    if (!s.showGuideline || s.selectedLineIndex < 0 || s.isCalibrating) {
      return el("div", { style: "display: none" });
    }

    const selectedLine = s.lines[s.selectedLineIndex];
    
    const distanceInput = el("input", {
      type: "text",
      value: selectedLine.distance,
      class: "toolbar-input distance-input",
      style: "width: 70px; margin-left: 0.5rem; text-align: center; border: 1px solid var(--border-main); background: var(--bg-main); color: var(--text-main); border-radius: 4px;",
      onchange: (e: Event) => {
        const val = (e.target as HTMLInputElement).value;
        updateLineDistance(val);
      }
    }) as HTMLInputElement;

    const angleInput = el("input", {
      type: "text",
      value: getTransformedLineAngle(selectedLine).toString(),
      class: "toolbar-input angle-input",
      style: "width: 50px; margin-left: 0.5rem; text-align: center; border: 1px solid var(--border-main); background: var(--bg-main); color: var(--text-main); border-radius: 4px;",
      onchange: (e: Event) => {
        const val = (e.target as HTMLInputElement).value;
        updateLineAngle(val);
      }
    }) as HTMLInputElement;

    return el("div", { class: "line-settings-toolbar guideline-toolbar" }, [
      el("div", { class: "toolbar-text", style: "display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 0.8rem; line-height: 1; margin-right: 0.5rem;" }, [
        el("span", { style: "font-weight: bold;" }, [s.lines.length.toString()]),
        el("span", {}, [s.lines.length === 1 ? "line" : "lines"]),
      ]),
      el("button", {
        class: "btn-ghost",
        title: "Delete Line",
        onclick: () => deleteLine()
      }, [el("span", { class: "material-symbols-rounded" }, ["delete"])]),
      el("button", {
        class: "btn-ghost",
        title: "Align to Center",
        onclick: () => alignToCenter()
      }, [el("svg", { width: "24", height: "24", viewBox: "0 -960 960 960", style: "fill: currentColor; stroke: currentColor;" }, [
        el("path", { d: "m621-321-160-160 56-56 64 64v-7c0-66.667-23.5-123.33-70.5-170s-104.17-70-171.5-70c-17.333 0-34.333 2-51 6s-33 10-49 18l-60-60c25.333-14.667 51.333-25.667 78-33s54-11 82-11c89.333 0 165.33 31 228 93s94 137.67 94 227v7l64-64 56 56z" }),
        el("path", { d: "m179-187.12h602", "stroke-width": "83.761" })
      ])]),
      el("button", {
        class: "btn-ghost",
        title: "Flip Pattern Along Line",
        onclick: () => flipAlong()
      }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(45deg);" }, ["flip"])]),
      el("button", {
        class: "btn-ghost",
        title: "Move Pattern by Line Length",
        onclick: () => translatePatternByLine()
      }, [el("svg", { width: "24", height: "24", viewBox: "0 -960 960 960", style: "fill: currentColor;" }, [
        el("path", { d: "m700-300-57-56 84-84H120v-80h607l-83-84 57-56 179 180-180 180Z" })
      ])]),
      el("div", { style: "display: flex; align-items: center; gap: 0.25rem; font-size: 0.9rem;" }, [
        distanceInput,
        el("span", {}, [selectedLine.unit]),
      ]),
      el("div", { style: "display: flex; align-items: center; gap: 0.25rem; font-size: 0.9rem;" }, [
        angleInput,
        el("span", {}, ["°"]),
      ])
    ]);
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
    let tStart = 0;
    if (isPanning) tStart = performance.now();
    // Ensure currentUpdateTransform always points to the latest updateTransform function
    currentUpdateTransform = updateTransform;
    const s = Engine.settings; // Get latest settings
    const rect = workspace.getBoundingClientRect();
    // Guard against zero dimensions to prevent the perspective matrix from collapsing to identity
    if (rect.width <= 0 || rect.height <= 0 || s.points.length < 4) return;

    if (isPanning) console.time("updateTransform: filters");
    updateFilters(); // Update filters for theme changes
    const newErodeRadius = String(isPanning ? 0 : Math.max(0, s.lineWeight - 1));
    if (erodeMorphologyEl && erodeMorphologyEl.getAttribute("radius") !== newErodeRadius) {
      erodeMorphologyEl.setAttribute("radius", newErodeRadius);
    }
    if (isPanning) console.timeEnd("updateTransform: filters");
    
    if (isPanning) console.time("updateTransform: styles");
    const showGridOverlay = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;
    const newGridDisplay = showGridOverlay ? "block" : "none";
    if (gridOverlay.style.display !== newGridDisplay) gridOverlay.style.display = newGridDisplay;

    const theme = document.documentElement.dataset.theme || "light";
    const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);

    // Fallback (no WebGL): apply CSS filters and line-weight to innerHTML layer
    if (!webglRenderer) {
      const newDisplay = s.isCalibrating ? "none" : "block";
      if (patternLayer.style.display !== newDisplay) patternLayer.style.display = newDisplay;
      const newLineWeight = `${s.lineWeight}px`;
      const newThemeFilter = Engine.getThemeFilter(recolourHex);
      if (patternLayer.style.getPropertyValue("--line-weight") !== newLineWeight)
        patternLayer.style.setProperty("--line-weight", newLineWeight);
      if (patternLayer.style.filter !== newThemeFilter)
        patternLayer.style.filter = newThemeFilter;
    }

    // WebGL canvas visibility (hidden during calibration)
    if (webglCanvas) {
      const wantVisible = !s.isCalibrating;
      const wantDisplay = wantVisible ? "block" : "none";
      if (webglCanvas.style.display !== wantDisplay) webglCanvas.style.display = wantDisplay;
    }

    const newLineWeight = `${s.lineWeight}px`;
    const magThemeFilter = Engine.getThemeFilter(recolourHex);
    if (magContent.style.getPropertyValue("--line-weight") !== newLineWeight)
      magContent.style.setProperty("--line-weight", newLineWeight);
    if (magContent.style.filter !== magThemeFilter)
      magContent.style.filter = magThemeFilter;
    if (isPanning) console.timeEnd("updateTransform: styles");

    if (isPanning) console.time("updateTransform: dimensions");
    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    if (isPanning) console.timeEnd("updateTransform: dimensions");

    if (s.isZoomedOut) {
      if (isPanning) console.time("updateTransform: zoomedOut");
      calWrapper.style.transform = "none";
      const patternW_px = totalW * PDF_TO_CSS_UNITS;
      const patternH_px = totalH * PDF_TO_CSS_UNITS;
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);

      if (webglRenderer) {
        // Build a simple affine matrix for the zoomed-out view (no perspective)
        const a = PDF_TO_CSS_UNITS * fitScale;
        const tx = rect.width / 2 - patternW_px / 2 * fitScale;
        const ty = rect.height / 2 + 40 - patternH_px / 2 * fitScale;
        const zoomedMatrix: Engine.Matrix3x3 = [a, 0, tx, 0, a, ty, 0, 0, 1];
        webglRenderer.render(zoomedMatrix, rect.width, rect.height, recolourHex);
      } else {
        patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;
      }

      const unitFactor = s.unit === "in" ? 1 : 2.54, pxToUnits = unitFactor / 96;
      const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom, matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;
      const rad = (-s.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
      let rx = ux * cos - uy * sin, ry = ux * sin + uy * cos;
      if (s.flipH) rx = -rx; if (s.flipV) ry = -ry;

      viewportRect.style.display = "block";
      viewportRect.style.width = `${matW_screen}px`; viewportRect.style.height = `${matH_screen}px`;
      const cx = rect.width / 2 + (rx / pxToUnits) * fitScale;
      const cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
      viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;
      updateGuidelines();
      if (isPanning) console.timeEnd("updateTransform: zoomedOut");
      if (isPanning) console.log(`[ProjectView] updateTransform total: ${(performance.now() - tStart).toFixed(2)}ms`);
      return;
    }

    viewportRect.style.display = "none";

    if (isPanning) console.time("updateTransform: matrix");
    const matrixValues = Engine.getProjectorMatrixValues(s, totalW, totalH, PDF_TO_CSS_UNITS, true);
    if (isPanning) console.timeEnd("updateTransform: matrix");

    if (isPanning) console.time("updateTransform: render");
    if (webglRenderer) {
      webglRenderer.render(matrixValues, rect.width, rect.height, recolourHex);
    } else {
      const finalMatrix = Engine.toMatrix3dString(matrixValues);
      if (calWrapper.style.transform !== "none") calWrapper.style.transform = "none";
      if (patternLayer.style.transform !== finalMatrix) patternLayer.style.transform = finalMatrix;
    }
    if (isPanning) console.timeEnd("updateTransform: render");

    if (isPanning) console.time("updateTransform: guidelines");
    updateGuidelines();
    if (isPanning) console.timeEnd("updateTransform: guidelines");

    if (isPanning) console.log(`[ProjectView] updateTransform total: ${(performance.now() - tStart).toFixed(2)}ms`);
  };
  currentUpdateTransform = updateTransform;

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
      console.log("[ProjectView] worker message:", data.type);
      if (data.type === "RESULT") { 
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); 
        renderingFile = ""; 
        
        const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
        const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
        const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin);
        const { totalW, totalH } = getStitchedDimensions();
        console.log(`[ProjectView] RESULT: stitched ${totalW}x${totalH}, spt=${webglRenderer?.svgUnitsPerTile}`);
        setPatternSvg(stitchedSvg, totalW, totalH);
        
        if (!webglRenderer) adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
        if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);

        updateTransform(); 
      }
      else if (data.type === "METADATA") { 
        console.log(`[ProjectView] METADATA: pages=${data.pageCount}, dims=${JSON.stringify(data.dimensions)}`);
        // Metadata is a significant change (page count/dimensions), so we refresh the view structure once
        refreshView(); 
        const isMultiPage = data.pageCount > 1;
        const range = isMultiPage ? "1" : "1-";
        console.log(`[ProjectView] sending RENDER range=${range}, bufferBytes=${PrepEngine.currentPdfBuffer?.byteLength}`);
        PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() }); 
      }
    });
    
    if (hasRealContent() || renderingFile === state.currentFileName) {
      if (hasRealContent()) {
        const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
        if (isMultiPage) {
          renderingFile = state.currentFileName;
          PrepEngine.postToWorker({ type: "RENDER", pageRange: "1", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() });
        } else {
          const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
          const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
          const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin);
          const { totalW, totalH } = getStitchedDimensions();
          setPatternSvg(stitchedSvg, totalW, totalH);
          if (!webglRenderer) adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
          if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);
          updateTransform();
        }
      }
      return;
    }
    renderingFile = state.currentFileName;

    if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      console.log("[ProjectView] loading SVG from fileData...");
      // Wrap in a fresh Blob to detach from any closed IndexedDB transaction
      const safeBlob = new Blob([state.fileData], { type: state.fileData.type });
      const text = await safeBlob.text();
      // Parse dimensions before setCachedPrepData so we store the correct values immediately
      const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
      let w = 1000, h = 800;
      if (svgEl) {
        const vb = svgEl.viewBox.baseVal;
        w = vb.width; h = vb.height;
        if (!w || !h) {
          const wAttr = svgEl.getAttribute("width"), hAttr = svgEl.getAttribute("height");
          w = wAttr ? parseFloat(wAttr) : 1000;
          h = hAttr ? parseFloat(hAttr) : 800;
        }
      }
      console.log(`[ProjectView] SVG parsed: ${w}x${h}, svgEl=${!!svgEl}`);
      PrepEngine.resetSession(state.currentFileName);
      // Pass ArrayBuffer(0) instead of null — null causes IndexedDB to abort the transaction
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: new ArrayBuffer(0), layers: null, pageCount: 1, lineStyles: null, dimensions: { width: w, height: h }, svgs: [text], viewTransform: null });
      PrepEngine.updateCurrentSVGs([text]);
      console.log(`[ProjectView] calling setPatternSvg ${w}x${h}`);
      setPatternSvg(text, w, h);
      if (!webglRenderer) adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
      if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);
      renderingFile = ""; updateTransform(); refreshView();
    } else if (state.fileData && !PrepEngine.currentPdfBuffer) {
      // Wrap in a fresh Blob to detach from any closed IndexedDB transaction
      const safeBlob = new Blob([state.fileData], { type: state.fileData.type });
      const buf = await safeBlob.arrayBuffer();
      console.log(`[ProjectView] loading PDF, bufferBytes=${buf.byteLength}`);
      // resetSession clears currentPdfBuffer — must run before setPdfBuffer
      PrepEngine.resetSession(state.currentFileName);
      PrepEngine.setPdfBuffer(buf);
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
    renderCalibrateGrid(Engine.settings, { onUpdate: updateTransform, isOverlay: !Engine.settings.isCalibrating, theme: document.documentElement.dataset.theme as any || "light", hideGrid: false })
  ]);
  
  const toolbar = renderProjectToolbar(Engine.settings, { 
    updateTransform, refreshView, recenter, rotate, flipH, flipV, toggleMagnify, toggleZoomOut,
    toggleLineSettings: () => { console.log("toggle line settings"); Engine.settings.showGuideline = false; Engine.settings.showLineSettings = !Engine.settings.showLineSettings; refreshView(); },
    resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.showGuideline = false; Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); refreshView(); },
    startProjecting: () => {
      const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
      if (isMultiPage && warnedFile !== state.currentFileName) {
        warnedFile = state.currentFileName;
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

  // Initial content setup for patternLayer and magContent
  // This initial content is now set by updateTransform or worker callbacks
  // patternLayer.innerHTML = initialContent;
  // magContent.innerHTML = initialContent;

  // Set initial display for patternLayer and magContent based on calibration state
  patternLayer.style.display = Engine.settings.isCalibrating ? "none" : "block";
  magContent.style.display = Engine.settings.isCalibrating ? "none" : "block";

  // Append filtersSvg to the container.
  const mainArea = el("div", { class: "project-main-area" }, [workspace, gridOverlay, renderLineSettings(), renderGuidelineToolbar()]);
  if (filtersSvg) {
    mainArea.prepend(filtersSvg); // Prepend to ensure filters are available before elements that use them
  }
  container.append(mainArea);
  container.append(toolbar);
  
  // Initialize ResizeObserver only once
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      const ws = document.querySelector(".project-workspace");
      if (!entry || !ws) { 
        if (resizeObserver) resizeObserver.disconnect(); // Disconnect if workspace is no longer in DOM
        console.log("[ProjectView] ResizeObserver disconnected due to detached workspace.");
        return;
      }
      const { width, height } = entry.contentRect;
      const roundedWidth = Math.round(width);
      const roundedHeight = Math.round(height);
      if (roundedWidth === 0 || roundedHeight === 0 || (roundedWidth === Math.round(lastObservedRect.w) && roundedHeight === Math.round(lastObservedRect.h))) {
        return; // Guard against loops caused by sub-pixel fluctuations or layout shifts
      }
      lastObservedRect = { w: width, h: height };
      if (currentUpdateTransform) currentUpdateTransform(); // Directly call updateTransform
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

        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver.observe(workspace);
        }
        updateTransform(); // Ensure new nodes are transformed immediately
      });
    }
  });

  return container;
}
