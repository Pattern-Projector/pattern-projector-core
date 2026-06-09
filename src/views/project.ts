import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import { renderStepper } from "@/components/stepper";
import "@/views/project.css";

let renderingFile = "";
// Track the last view to detect fresh navigation into the project view
let lastView = "";

// Module-level singletons for filters, ResizeObserver, and panning state
let filtersSvg: SVGElement | null = null;
let lastFilterTheme = "";
let erodeNode: SVGFEMorphologyElement | null = null;
let recolorMatrixEl: SVGFEColorMatrixElement | null = null;
let isPanning = false;
let resizeObserver: ResizeObserver | null = null;
let currentUpdateTransform: (() => void) | null = null;
let lastObservedRect = { w: 0, h: 0 };
let resizeDebounceTimer: number | null = null;

// Initialize filtersSvg and its children only once when the module loads
filtersSvg = el("svg", { style: "visibility: hidden; position: absolute; width: 0; height: 0; pointer-events: none;", "aria-hidden": "true" }) as SVGElement;
filtersSvg.innerHTML = `
  <filter id="image-erode" color-interpolation-filters="sRGB"><feMorphology operator="erode" radius="0"/></filter>
  <filter id="push-darks" color-interpolation-filters="sRGB">
    <feComponentTransfer><feFuncR type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncG type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncB type="gamma" amplitude="1" exponent="2" offset="0"/></feComponentTransfer>
  </filter>
  <filter id="recolor" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/></filter>
`;
erodeNode = filtersSvg.querySelector("#image-erode feMorphology") as SVGFEMorphologyElement;
recolorMatrixEl = filtersSvg.querySelector("#recolor feColorMatrix") as SVGFEColorMatrixElement;
lastFilterTheme = "initial"; // Force initial update of recolor filter

export function renderProjectView() {
  // Default to calibration mode whenever we "get to" this view from another view
  if (lastView !== "project") {
    Engine.settings.isCalibrating = true;
  }
  lastView = "project";

  const refreshView = () => state.triggerNotify();

  let startPan = { x: 0, y: 0 };
  let invCal: Engine.Matrix3x3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  const container = el("div", { class: "view-project" });
  
  const rotate = () => {
    const s = Engine.settings;
    const oldPanX = s.panX;
    s.panX = -s.panY;
    s.panY = oldPanX;
    s.rotation = (s.rotation + 90) % 360;
    updateTransform();
  };

  const flipH = () => {
    const s = Engine.settings;
    if (s.rotation % 180 === 90) s.flipV = !s.flipV;
    else s.flipH = !s.flipH;
    s.panX = -s.panX;
    updateTransform();
  };

  const flipV = () => {
    const s = Engine.settings;
    if (s.rotation % 180 === 90) s.flipH = !s.flipH;
    else s.flipV = !s.flipV;
    s.panY = -s.panY;
    updateTransform();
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
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (Engine.settings.isCalibrating) return;
    
    const key = e.key.toLowerCase();
    if (key === "r") rotate();
    if (key === "h") flipH();
    if (key === "v") flipV();
    if (key === "c") recenter();
    if (key === "m") toggleMagnify();
    if (key === "z") toggleZoomOut();
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;

  const gridLines = el("div", { class: "grid-lines-layer", style: "position: absolute; inset: 0; transform-origin: 0 0; pointer-events: none;" });
  const calWrapper = el("div", { class: "calibration-offset", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const patternLayer = el("div", { class: "pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const magnifier = el("div", { class: "magnifier" }, [magContent]);
  const viewportRect = el("div", { class: "viewport-rect", style: "display: none;" });

  const recenter = () => {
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
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""} ${Engine.settings.isMagnifying ? "magnifying" : ""}`,
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;

      if (s.isMagnifying) {
        s.isMagnifying = false;
        refreshView();
        return;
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
        return;
      }

      isPanning = true;
      invCal = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
      const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, invCal);
      startPan = { x: pt.x - s.panX, y: pt.y - s.panY };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (isPanning) {
        const pt = Engine.transformPoint({ x: e.clientX, y: e.clientY }, invCal);
        s.panX = pt.x - startPan.x;
        s.panY = pt.y - startPan.y;
        updateTransform();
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
      } else { magnifier.style.display = "none"; }
    },
    onpointerup: () => { isPanning = false; updateTransform(); },
    onpointercancel: () => { isPanning = false; updateTransform(); },
    onlostpointercapture: () => { isPanning = false; updateTransform(); },
    onwheel: (e: WheelEvent) => { e.preventDefault(); }
  }, [calWrapper, viewportRect, magnifier]);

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

  const renderLineSettings = () => {
    const s = Engine.settings;
    if (!s.showLineSettings || s.isCalibrating) return el("div", { style: "display: none" });
    return el("div", { class: "line-settings-toolbar" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Stroke"]),
        renderStepper(s.lineWeight, 0, 20, (val) => { s.lineWeight = val; updateTransform(); Engine.saveSettings(); })
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, ["Erode"]),
        renderStepper(s.lineErosions, 0, 10, (val) => { s.lineErosions = val; updateTransform(); Engine.saveSettings(); })
      ])
    ]);
  };

  // Initialize filtersSvg and its children only once
  if (!filtersSvg) {
    filtersSvg = el("svg", { style: "visibility: hidden; position: absolute; width: 0; height: 0; pointer-events: none;", "aria-hidden": "true" }) as SVGElement;
    filtersSvg.innerHTML = `
      <filter id="image-erode" color-interpolation-filters="sRGB"><feMorphology operator="erode" radius="0"/></filter>
      <filter id="push-darks" color-interpolation-filters="sRGB">
        <feComponentTransfer><feFuncR type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncG type="gamma" amplitude="1" exponent="2" offset="0"/><feFuncB type="gamma" amplitude="1" exponent="2" offset="0"/></feComponentTransfer>
      </filter>
      <filter id="recolor" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"/></filter>
    `;
    erodeNode = filtersSvg.querySelector("#image-erode feMorphology") as SVGFEMorphologyElement;
    recolorMatrixEl = filtersSvg.querySelector("#recolor feColorMatrix") as SVGFEColorMatrixElement;
    lastFilterTheme = "initial"; // Force initial update of recolor filter
  }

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
    // Ensure currentUpdateTransform always points to the latest updateTransform function
    currentUpdateTransform = updateTransform;
    const s = Engine.settings;
    const rect = workspace.getBoundingClientRect();
    if (!rect.width || s.points.length < 4) return;

    updateFilters();
    console.log("[ProjectView] updateTransform called. Workspace dimensions:", rect.width, rect.height, "isCalibrating:", s.isCalibrating);
    patternLayer.style.display = s.isCalibrating ? "none" : "block";
    gridOverlay.style.display = s.isCalibrating ? "block" : "none";

    const theme = document.documentElement.dataset.theme;
    const recolourHex = (theme === "green" || theme === "dark") ? (theme === "green" ? "#00ff00" : "#ffffff") : undefined;
    
    // Update erosion radius directly on the filter node to avoid re-parsing SVG
    const newRadiusValue = Math.max(0, s.lineErosions).toString();
    if (erodeNode && erodeNode.getAttribute("radius") !== newRadiusValue) {
      erodeNode.setAttribute("radius", newRadiusValue);
      console.log("[ProjectView] Updating erosion radius to:", newRadiusValue);
    }

    patternLayer.style.setProperty("--line-weight", `${s.lineWeight}px`);
    patternLayer.style.setProperty("--quality-filter", isPanning ? "none" : Engine.getQualityFilter(s.lineErosions, s.isMagnifying));
    patternLayer.style.filter = Engine.getThemeFilter(recolourHex);
    magContent.style.setProperty("--line-weight", `${s.lineWeight}px`);
    magContent.style.filter = Engine.getThemeFilter(recolourHex); // Magnifier only needs theme filter, not quality filter
    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    viewportRect.style.display = s.isZoomedOut ? "block" : "none";
    
    if (s.isZoomedOut) {
      gridLines.style.display = "none";
      calWrapper.style.transform = "none";
      const patternW_px = totalW * PDF_TO_CSS_UNITS;
      const patternH_px = totalH * PDF_TO_CSS_UNITS;
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
      patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;

      const unitFactor = s.unit === "in" ? 1 : 2.54, pxToUnits = unitFactor / 96;
      const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom, matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;
      const rad = (-s.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
      let rx = ux * cos - uy * sin, ry = ux * sin + uy * cos;
      if (s.flipH) rx = -rx; if (s.flipV) ry = -ry;

      viewportRect.style.display = "block";
      viewportRect.style.width = `${matW_screen}px`; viewportRect.style.height = `${matH_screen}px`;
      const cx = rect.width / 2 + (rx / pxToUnits) * fitScale, cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
      viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;
      return;
    }

    const calMatrix3x3 = Engine.getPerspectiveMatrix(s.points, s.width, s.height, false);
    const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS, true);

    if (s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide) {
      const gridColor = theme === "green" ? "#00ff00" : "currentColor";
      const accentColor = "#FF4500", majorLine = 5, outset = 0, matW = s.width, matH = s.height;
      let paths = "";
      
      if (s.showGrid && !s.isCalibrating) {
        for (let i = 1; i < matW; i++) {
          const isMajor = i % majorLine === 0;
          const [p1, p2] = Engine.transformSimpleLine([{ x: i, y: -outset }, { x: i, y: matH + outset }], calMatrix3x3);
          paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="currentColor" stroke-width="${isMajor ? 2 : 1}" shape-rendering="crispEdges" />`;
        }
        for (let i = 1; i < matH; i++) {
          const y = matH - i, isMajor = i % majorLine === 0;
          const [p1, p2] = Engine.transformSimpleLine([{ x: -outset, y: y }, { x: matW + outset, y: y }], calMatrix3x3);
          paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="currentColor" stroke-width="${isMajor ? 2 : 1}" shape-rendering="crispEdges" />`;
        }
      }
      if (s.showBorder || s.isCalibrating) {
        const c = s.points; paths += `<path d="M${c[0].x},${c[0].y} L${c[1].x},${c[1].y} L${c[2].x},${c[2].y} L${c[3].x},${c[3].y} Z" fill="none" stroke="${gridColor}" stroke-width="3" />`;
      }
      if (s.showPaper) {
        const [pW, pH] = s.unit === "cm" ? [29.7, 21] : [11, 8.5], offX = (matW - pW) / 2, offY = (matH - pH) / 2;
        const tc = [{ x: offX, y: offY }, { x: offX + pW, y: offY }, { x: offX + pW, y: offY + pH }, { x: offX, y: offY + pH }].map(p => Engine.transformPoint(p, calMatrix3x3));
        paths += `<path d="M${tc[0].x},${tc[0].y} L${tc[1].x},${tc[1].y} L${tc[2].x},${tc[2].y} L${tc[3].x},${tc[3].y} Z" fill="none" stroke="${gridColor}" stroke-width="2" stroke-dasharray="8,4" />`;
      }
      if (s.showFlipLines) {
        const v = Engine.transformSimpleLine([{ x: matW / 2, y: 0 }, { x: matW / 2, y: matH }], calMatrix3x3), h = Engine.transformSimpleLine([{ x: 0, y: matH / 2 }, { x: matW, y: matH / 2 }], calMatrix3x3);
        paths += `<line x1="${v[0].x}" y1="${v[0].y}" x2="${v[1].x}" y2="${v[1].y}" stroke="${accentColor}" stroke-width="2" /><line x1="${h[0].x}" y1="${h[0].y}" x2="${h[1].x}" y2="${h[1].y}" stroke="${accentColor}" stroke-width="2" />`;
      }
      if (s.showWrongSide && (s.flipH !== s.flipV)) {
        paths += `<defs><pattern id="ws-dots" width="72" height="72" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="2" fill="${accentColor}" /></pattern></defs><rect width="100%" height="100%" fill="url(#ws-dots)" opacity="0.4" />`;
      }
      if (s.isCalibrating && s.calibrationMode !== "custom_grid" && s.points.length === 5) {
        const pM = s.points[4], isA = s.activePointIndex === 4, pT = Engine.transformPoint({ x: s.handleUnitsX, y: 0 }, calMatrix3x3), pL = Engine.transformPoint({ x: 0, y: s.handleUnitsY }, calMatrix3x3);
        paths += `<polyline points="${pT.x},${pT.y} ${pM.x},${pM.y} ${pL.x},${pL.y}" fill="none" stroke="${isA ? "#9333ea" : "currentColor"}" stroke-width="4" stroke-linejoin="miter" stroke-opacity="1" />`;
      }
      const gridContent = `<svg width="100%" height="100%" style="color: ${gridColor}; opacity: 1.0; overflow: visible; display: block; vertical-align: top;">${paths}</svg>`;
      if (gridLines.innerHTML !== gridContent) { // Guard against unnecessary DOM writes
        gridLines.innerHTML = gridContent;
      }
      gridLines.style.display = "block";
    } else { gridLines.style.display = "none"; }
    
    calWrapper.style.transform = "none"; gridLines.style.transform = "none"; patternLayer.style.transform = finalMatrix;
  };
  currentUpdateTransform = updateTransform;

  const hasRealContent = () => PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

  const initPattern = async () => {
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";
    const getEnabledLayers = () => PrepEngine.cachedPrepData?.layers ? PrepEngine.cachedPrepData.layers.filter((l: any) => l.visible !== false).map((l: any) => l.id) : null;
    const getDisabledStyles = () => PrepEngine.cachedPrepData?.lineStyles ? PrepEngine.cachedPrepData.lineStyles.filter((s: any) => s.visible === false).map((s: any) => s.id) : [];

    PrepEngine.initEngine((data: any) => { // Ensure worker handler is set up
      if (data.type === "RESULT") { PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); renderingFile = ""; refreshView(); }
      else if (data.type === "METADATA") { refreshView(); PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() }); }
    });

    if (hasRealContent() || renderingFile === state.currentFileName) return;
    renderingFile = state.currentFileName;

    if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      const text = await state.fileData.text();
      PrepEngine.resetSession(state.currentFileName); // Reset session for new file
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: null });
      const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
      if (svgEl && PrepEngine.cachedPrepData) PrepEngine.cachedPrepData.dimensions = { width: svgEl.viewBox.baseVal.width || 1000, height: svgEl.viewBox.baseVal.height || 1000 };
      PrepEngine.updateCurrentSVGs([text]); patternLayer.innerHTML = text; (magnifier.firstChild as HTMLElement).innerHTML = text;
      renderingFile = ""; updateTransform(); refreshView();
    } else if (state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer(); PrepEngine.setPdfBuffer(buf); PrepEngine.resetSession(state.currentFileName); PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPdfBuffer) {
      if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      else PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() });
    }
  };
  initPattern();

  const gridOverlay = el("div", { class: "project-grid-overlay", style: `display: ${Engine.settings.isCalibrating ? "block" : "none"}; pointer-events: ${Engine.settings.isCalibrating ? "auto" : "none"};` }, [
    renderCalibrateGrid(Engine.settings, { onUpdate: updateTransform, isOverlay: !Engine.settings.isCalibrating, theme: document.documentElement.dataset.theme as any || "light", hideGrid: false })
  ]);
  
  const toolbar = renderProjectToolbar(Engine.settings, { 
    updateTransform, refreshView, recenter, rotate, flipH, flipV, toggleMagnify, toggleZoomOut,
    toggleLineSettings: () => { Engine.settings.showLineSettings = !Engine.settings.showLineSettings; refreshView(); },
    resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); } 
  });
  toolbar.classList.add("calibrate-toolbar");

  // Initial content setup for patternLayer and magContent
  const initialContent = hasRealContent()
    ? PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, PrepEngine.cachedPrepData?.dimensions?.width || 1000, PrepEngine.cachedPrepData?.dimensions?.height || 1000, PrepEngine.settings.currentHorizontalMargin)
    : state.fileData
      ? `<div style="width:100vw;height:100vh;display:grid;place-content:center;color:var(--text-muted);font-size:1.2rem;text-align:center;"><div class="material-symbols-rounded spinning" style="font-size:3rem;margin-bottom:1rem;">progress_activity</div>${t("Core.loading")}</div>`
      : t("PdfViewer.noData");
  
  patternLayer.innerHTML = initialContent;
  magContent.innerHTML = initialContent;

  // Append filtersSvg to the container.
  const mainArea = el("div", { class: "project-main-area" }, [workspace, gridOverlay, gridLines, renderLineSettings()]);
  if (filtersSvg) {
    mainArea.prepend(filtersSvg); // Prepend to ensure filters are available before elements that use them
  }
  container.append(mainArea);
  container.append(toolbar);
  
  // Initialize ResizeObserver only once
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !workspace.isConnected) { // Ensure workspace is still in DOM
        if (resizeObserver) resizeObserver.disconnect(); // Disconnect if workspace is no longer in DOM
        console.log("[ProjectView] ResizeObserver disconnected due to detached workspace.");
        return;
      }
      const { width, height } = entry.contentRect;
      if (width === 0 || height === 0 || (Math.abs(width - lastObservedRect.w) < 1 && Math.abs(height - lastObservedRect.h) < 1)) {
        return; // Guard against loops caused by sub-pixel fluctuations or layout shifts
      }
      lastObservedRect = { w: width, h: height };
      if (resizeDebounceTimer) clearTimeout(resizeDebounceTimer);
      resizeDebounceTimer = setTimeout(() => { if (currentUpdateTransform) currentUpdateTransform(); resizeDebounceTimer = null; }, 100); // Debounce for 100ms
    });
  }

  setTimeout(async () => { 
    if (workspace.isConnected) { 
      container.focus(); const hadPoints = Engine.settings.points.length > 0; await Engine.loadSettings();
      if (resizeObserver && !resizeObserver.takeRecords().some(record => record.target === workspace)) { // Only observe if not already observing this workspace
        resizeObserver.disconnect(); // Disconnect previous observations
        resizeObserver.observe(workspace);
        console.log("[ProjectView] ResizeObserver observing workspace.");
      }
      if (Engine.settings.points.length === 0) { const rect = workspace.getBoundingClientRect(); Engine.resetPoints(rect.width, rect.height); }
      updateTransform(); if (!hadPoints && Engine.settings.points.length > 0) state.triggerNotify();
    } 
  }, 0);
  return container;
}
