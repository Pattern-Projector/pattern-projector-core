import { state, type ViewResult } from "@/state";
import { parseSvgLengthToPoints } from "@/lib/file-utils";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import { renderScaleMenu } from "@/components/scale-menu";
import { renderWarningBanner } from "@/components/warning-banner";
import { getIsInvalidatedCalibrationContext, getCalibrationContext } from "@/lib/calibration-context";
import { t } from "@/lib/i18n";

import { adjustMultilineTextSpacing } from "@/lib/svg-text-spacing";
import { setupProjectInteractions } from "./project-interaction";
import { renderLineSettings } from "@/components/line-settings";
import { renderGuidelineToolbar } from "@/components/guideline-toolbar";
import { renderGuidelinesOverlay, getTransformedLineAngle } from "@/components/guideline-overlay";
import { renderDraftingOverlay } from "@/components/drafting-overlay";
import { renderDraftingToolbar } from "@/components/drafting-toolbar";

import "@/views/project.css";

// Track the last view to detect fresh navigation into the project view
let lastView = "";
let lastFileName = "";

state.onViewChange((v) => {
  if (v !== "project") {
    lastView = "";
  }
});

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
  drawRequestRef: number | null;
  cachedPages: { el: SVGGElement, x: number, y: number, w: number, h: number }[];
  dragLineIndex: number;
  dragHandleIndex: number;
  dragRectIndex: number;
  dragRectHandleIndex: number;
  isShiftKey: boolean;
  isDrawingNewLine: boolean;
}

export function renderProjectView(): ViewResult {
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
    drawRequestRef: null,
    cachedPages: [],
    dragLineIndex: -1,
    dragHandleIndex: -1,
    dragRectIndex: -1,
    dragRectHandleIndex: -1,
    isShiftKey: false,
    isDrawingNewLine: false
  };
  const isFreshEntry = lastView !== "project" || lastFileName !== state.currentFileName;
  // Default to calibration mode whenever we "get to" this view from another view
  lastView = "project";
  lastFileName = state.currentFileName;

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
  

  const calWrapper = el("div", { class: "calibration-offset", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const patternLayer = el("div", { class: "pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: ${Engine.settings.isCalibrating ? "none" : "block"};` });
  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);
  const viewportRect = el("div", { class: "viewport-rect", style: "display: none;" });
  const guidelinesSvg = el("svg", { class: "guidelines-overlay" }) as SVGElement;
  const draftingSvg = el("svg", { class: "drafting-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 14;" }) as SVGElement;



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
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""} ${Engine.settings.isMagnifying ? "magnifying" : ""} ${Engine.settings.showGuideline && !Engine.settings.isDrawing && Engine.settings.isWaitingToDrawNewLine ? "guideline-active" : ""} ${Engine.settings.showDraftingToolbar && !Engine.settings.isDrawing && Engine.settings.isWaitingToDrawNewRectangle ? "drafting-active" : ""} ${Engine.settings.isDrawing ? "drawing" : ""}`
  }, [calWrapper, viewportRect, magnifier, draftingSvg, guidelinesSvg]);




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
    Engine.broadcastSettings();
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
    if (magContent.style.display !== (s.isCalibrating ? "none" : "block")) {
      magContent.style.display = s.isCalibrating ? "none" : "block";
    }
    
    const showGridOverlay = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;
    const newGridDisplay = showGridOverlay ? "block" : "none";
    if (gridOverlay.style.display !== newGridDisplay) {
      gridOverlay.style.display = newGridDisplay;
    }
    
    const theme = document.documentElement.dataset.theme || "light";
    const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    
    const patternW_px = totalW * Engine.PDF_TO_CSS_UNITS;
    const patternH_px = totalH * Engine.PDF_TO_CSS_UNITS;
    
    let fitScale = 1;
    if (s.isZoomedOut) {
      fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
    }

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
    
    if (s.isZoomedOut) {
      calWrapper.style.transform = "none";
      patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;
      patternLayer.style.width = `${patternW_px}px`;
      patternLayer.style.height = `${patternH_px}px`;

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
      isSVG: getStitchedDimensions().isSVG,
      themeFilter: newThemeFilter
    };
    const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
    guidelinesSvg.style.display = overlayResult.display;
    guidelinesSvg.innerHTML = overlayResult.innerHTML;
    
    const draftResult = renderDraftingOverlay(Engine.settings, guidelineCtx);
    draftingSvg.style.display = draftResult.display;
    draftingSvg.innerHTML = draftResult.innerHTML;
      return;
    }

    const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, true);
    calWrapper.style.transform = "none";
    patternLayer.style.transform = finalMatrix;
    patternLayer.style.width = `${patternW_px}px`;
    patternLayer.style.height = `${patternH_px}px`;
    
    if (!s.isZoomedOut && vs.cachedPages.length > 0) {
      const invCalForCull = Engine.getPerspectiveMatrix(s.points, s.width, s.height, true);
      const matToPattern = Engine.getMatToPatternMatrix(s, totalW, totalH);
      
      const p1 = Engine.transformPoint(Engine.transformPoint({ x: rect.left, y: rect.top }, invCalForCull), matToPattern);
      const p2 = Engine.transformPoint(Engine.transformPoint({ x: rect.right, y: rect.top }, invCalForCull), matToPattern);
      const p3 = Engine.transformPoint(Engine.transformPoint({ x: rect.right, y: rect.bottom }, invCalForCull), matToPattern);
      const p4 = Engine.transformPoint(Engine.transformPoint({ x: rect.left, y: rect.bottom }, invCalForCull), matToPattern);
  
      const buffer = 10000; // Increased Overscan buffer to prevent cutoffs when rotated
      const minX = Math.min(p1.x, p2.x, p3.x, p4.x) / Engine.PDF_TO_CSS_UNITS - buffer;
      const maxX = Math.max(p1.x, p2.x, p3.x, p4.x) / Engine.PDF_TO_CSS_UNITS + buffer;
      const minY = Math.min(p1.y, p2.y, p3.y, p4.y) / Engine.PDF_TO_CSS_UNITS - buffer;
      const maxY = Math.max(p1.y, p2.y, p3.y, p4.y) / Engine.PDF_TO_CSS_UNITS + buffer;
  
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
      isSVG: getStitchedDimensions().isSVG,
      themeFilter: newThemeFilter
    };
    const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
    if (guidelinesSvg.style.display !== overlayResult.display) guidelinesSvg.style.display = overlayResult.display;
    if (guidelinesSvg.innerHTML !== overlayResult.innerHTML) guidelinesSvg.innerHTML = overlayResult.innerHTML;

    const draftResult = renderDraftingOverlay(Engine.settings, guidelineCtx);
    if (draftingSvg.style.display !== draftResult.display) draftingSvg.style.display = draftResult.display;
    if (draftingSvg.innerHTML !== draftResult.innerHTML) draftingSvg.innerHTML = draftResult.innerHTML;
  };
  vs.currentUpdateTransform = updateTransform;

  const showAutoFullScreenModal = () => {
    if (localStorage.getItem("hasSeenAutoFullScreenModal")) return;
    localStorage.setItem("hasSeenAutoFullScreenModal", "true");

    const modalContent = el("div", { class: "modal-content" }, [
      el("h2", {}, [t("Core.autoFullScreenModalTitle") || "Calibrate in Full Screen"]),
      el("p", {}, [t("Core.autoFullScreenModalMessage") || "For the largest projection area, you should calibrate and project in full screen. Remember: you must calibrate in full screen if you want to project in full screen! Auto full screen is on by default and can be toggled in the top toolbar."]),
      el("div", { class: "modal-actions" }, [
        el("button", { class: "btn-ghost", onclick: () => {
          Engine.settings.autoFullScreen = false;
          Engine.saveSettings();
          state.triggerNotify();
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          overlay.remove();
        } }, [t("Core.autoFullScreenModalTurnOff") || "Turn Off"]),
        el("button", { class: "btn-primary", onclick: () => {
          overlay.remove();
        } }, [t("Core.autoFullScreenModalKeepOn") || "Keep On"])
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
          Engine.settings.savedCalibrationContext = getCalibrationContext(document.fullscreenElement !== null);
          Engine.saveSettings();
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

  const hasRealContent = () => PrepEngine.cachedPrepData?.fileName === state.currentFileName && PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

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

    try {
      if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
        const text = await state.fileData.text();
        PrepEngine.resetSession(state.currentFileName);
        PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 800 }, svgs: [text], viewTransform: null });
        const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
        if (svgEl && PrepEngine.cachedPrepData) {
          const vb = svgEl.viewBox.baseVal;
          let w = vb.width || 1000;
          let h = vb.height || 800;
          w = parseSvgLengthToPoints(svgEl.getAttribute("width"), w * (72 / 96));
          h = parseSvgLengthToPoints(svgEl.getAttribute("height"), h * (72 / 96));
          PrepEngine.cachedPrepData.dimensions = { width: w, height: h };
        }
        PrepEngine.updateCurrentSVGs([text]); patternLayer.innerHTML = text; (magnifier.firstChild as HTMLElement).innerHTML = text; // Update content immediately for SVG
        updateCachedPages();
        adjustMultilineTextSpacing(patternLayer, PrepEngine.cachedPrepData?.lineStyles || []);
        if (magnifier.firstChild) adjustMultilineTextSpacing(magnifier.firstChild as HTMLElement, PrepEngine.cachedPrepData?.lineStyles || []);
        vs.renderingFile = ""; updateTransform(); refreshView();
      } else if (state.fileData && (!PrepEngine.currentPdfBuffer || PrepEngine.cachedPrepData?.fileName !== state.currentFileName)) {
        const buf = await state.fileData.arrayBuffer(); 
        PrepEngine.resetSession(state.currentFileName);
        PrepEngine.setPdfBuffer(buf); 
        PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: buf, layers: null, pageCount: 0, lineStyles: null, dimensions: null, svgs: null, viewTransform: null });
        PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
      } else if (PrepEngine.currentPdfBuffer && PrepEngine.cachedPrepData?.fileName === state.currentFileName) {
        if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
        else {
          const isMultiPage = PrepEngine.cachedPrepData.pageCount > 1;
          const range = isMultiPage ? "1" : "1-";
          PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles(), styleOverrides: getStyleOverrides() });
        }
      }
    } catch (e: any) {
      if (e instanceof DOMException && e.name === "AbortError" || e?.message?.includes("aborted")) {
        console.warn("File reading aborted:", e);
        vs.renderingFile = "";
      } else {
        throw e;
      }
    }
  };
  initPattern();

  const calibrateGridNode = renderCalibrateGrid(Engine.settings, { 
    onUpdate: updateTransform, 
    isOverlay: !Engine.settings.isCalibrating, 
    theme: document.documentElement.dataset.theme as any || "light",
    isLoaded: () => Engine.settingsLoaded,
    onSave: () => Engine.saveSettings(),
    onResetPoints: (w, h, s) => Engine.resetPoints(w, h, s as any)
  });
  const gridOverlay = el("div", { class: "project-grid-overlay", style: `display: block; pointer-events: ${Engine.settings.isCalibrating ? "auto" : "none"};` }, [
    calibrateGridNode
  ]);
  
  const interactions = setupProjectInteractions({
    elements: { container, workspace, magnifier, magContent, guidelinesSvg, draftingSvg },
    state: vs,
    callbacks: { updateTransform, refreshView, getStitchedDimensions }
  });
  const unsubViewChange = state.onViewChange(() => {
    vs.currentUpdateTransform?.();
  });

  const toolbar = renderProjectToolbar(Engine.settings, { 
    updateTransform, refreshView, recenter: interactions.recenter, rotate: interactions.rotate, flipH: interactions.flipH, flipV: interactions.flipV, toggleMagnify: interactions.toggleMagnify, toggleZoomOut: interactions.toggleZoomOut,
    toggleLineSettings: () => { 
      Engine.settings.showLineSettings = !Engine.settings.showLineSettings;
      if (Engine.settings.showLineSettings) {
        Engine.settings.showGuideline = false;
        Engine.settings.showDraftingToolbar = false;
      }
      refreshView(); 
    },
    resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.showGuideline = false; Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); refreshView(); },
    startProjecting: () => {
      const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
      if (isMultiPage && vs.warnedFile !== state.currentFileName) {
        vs.warnedFile = state.currentFileName;
        showOnePageModal();
      } else {
        Engine.settings.isCalibrating = false;
        Engine.settings.savedCalibrationContext = getCalibrationContext(document.fullscreenElement !== null);
        Engine.saveSettings();
        refreshView();
      }
    },
    toggleDraftingToolbar: interactions.toggleDraftingToolbar,
    toggleGuideline: interactions.toggleGuideline,
    deleteLine: interactions.deleteLine,
    alignToCenter: interactions.alignToCenter,
    flipAlong: interactions.flipAlong,
    translatePatternByLine: interactions.translatePatternByLine,
    updateLineDistance: interactions.updateLineDistance,
    updateLineAngle: interactions.updateLineAngle,
    exportSVG: () => {
      let svgContent = patternLayer.innerHTML;
      if (!svgContent) return;

      if (Engine.settings.rectangles.length > 0 || Engine.settings.draftingLines.length > 0 || Engine.settings.draftingTexts.length > 0) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(svgContent, "image/svg+xml");
        const svgEl = doc.querySelector("svg");
        if (svgEl) {
          Engine.settings.rectangles.forEach((rect) => {
            const rectEl = document.createElementNS("http://www.w3.org/2000/svg", "rect");
            rectEl.setAttribute("x", rect.x.toString());
            rectEl.setAttribute("y", rect.y.toString());
            rectEl.setAttribute("width", rect.w.toString());
            rectEl.setAttribute("height", rect.h.toString());
            rectEl.setAttribute("fill", "none");
            rectEl.setAttribute("stroke", "#000");
            rectEl.setAttribute("stroke-width", "4");
            rectEl.setAttribute("vector-effect", "non-scaling-stroke");
            svgEl.appendChild(rectEl);
          });
          Engine.settings.draftingLines.forEach((line) => {
            const pathEl = document.createElementNS("http://www.w3.org/2000/svg", "path");
            const cx = line.cx !== undefined ? line.cx : (line.x1 + line.x2) / 2;
            const cy = line.cy !== undefined ? line.cy : (line.y1 + line.y2) / 2;
            const d = `M ${line.x1} ${line.y1} Q ${cx} ${cy} ${line.x2} ${line.y2}`;
            pathEl.setAttribute("d", d);
            pathEl.setAttribute("fill", "none");
            pathEl.setAttribute("stroke", "#000");
            pathEl.setAttribute("stroke-width", (line.lineWeight || 2).toString());
            pathEl.setAttribute("vector-effect", "non-scaling-stroke");
            svgEl.appendChild(pathEl);
          });
          Engine.settings.draftingTexts.forEach((textObj) => {
            const textEl = document.createElementNS("http://www.w3.org/2000/svg", "text");
            textEl.setAttribute("x", textObj.x.toString());
            textEl.setAttribute("y", textObj.y.toString());
            textEl.setAttribute("font-size", textObj.fontSize.toString());
            textEl.setAttribute("font-family", "sans-serif");
            textEl.setAttribute("fill", "#000");
            const lines = textObj.text.split("\n");
            lines.forEach((l, i) => {
              const tspan = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
              tspan.setAttribute("x", textObj.x.toString());
              if (i > 0) tspan.setAttribute("dy", "1.2em");
              tspan.textContent = l;
              textEl.appendChild(tspan);
            });
            svgEl.appendChild(textEl);
          });
          const serializer = new XMLSerializer();
          svgContent = serializer.serializeToString(svgEl);
        }
      }

      const blob = new Blob([svgContent], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = (state.currentFileName.replace(/\.[^.]+$/, "") || "pattern") + "-drafted.svg";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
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
  const lineSettingsElement = renderLineSettings(Engine.settings, {
      onUpdateTransform: () => {
        if (vs.currentUpdateTransform) vs.currentUpdateTransform();
      },
      onSaveSettings: Engine.saveSettings
    });
    
  const guidelineToolbarElement = renderGuidelineToolbar(Engine.settings, {
      onDeleteLine: interactions.deleteLine,
      onAlignToCenter: interactions.alignToCenter,
      onFlipAlong: interactions.flipAlong,
      onTranslatePatternByLine: interactions.translatePatternByLine,
      onUpdateLineDistance: interactions.updateLineDistance,
      onUpdateLineAngle: interactions.updateLineAngle,
      getTransformedLineAngle: (line) => getTransformedLineAngle(line, Engine.settings, {
        isPanning: vs.isPanning,
        workspaceRect: workspace.getBoundingClientRect(),
        totalW: getStitchedDimensions().totalW,
        totalH: getStitchedDimensions().totalH,
        isSVG: getStitchedDimensions().isSVG
      })
    });
    
  const draftingToolbarElement = renderDraftingToolbar(Engine.settings, {
      onSetMode: interactions.setDraftingMode,
      onAddRectangleAtCenter: interactions.addRectangleAtCenter,
      onUpdateRectangleDimensions: interactions.updateRectangleDimensions,
      onUpdateRectangleUnit: interactions.updateRectangleUnit,
      onUpdateDraftingLineDimensions: interactions.updateDraftingLineDimensions,
      onUpdateDraftingLineUnit: interactions.updateDraftingLineUnit,
      onUpdateDraftingTextFontSize: interactions.updateDraftingTextFontSize,
      onUpdateDraftingTextContent: interactions.updateDraftingTextContent,
      onDeleteSelected: interactions.deleteSelected
    });

  const mainArea = el("div", { class: "project-main-area" }, [workspace, gridOverlay]);
  
  if (filtersSvg) {
    mainArea.prepend(filtersSvg); // Prepend to ensure filters are available before elements that use them
  }
  
  container.append(toolbar);
  container.append(lineSettingsElement);
  container.append(guidelineToolbarElement);
  container.append(draftingToolbarElement);
  container.append(mainArea);
  
  const s = Engine.settings;
  if (s.showScaleMenu && !s.isCalibrating) {
    container.append(renderScaleMenu(s, {
      onUpdateTransform: () => {
        updateTransform();
      },
      onSaveSettings: () => Engine.saveSettings(),
      onClose: () => {
        Engine.settings.showScaleMenu = false;
        state.triggerNotify();
      }
    }));
  }

  const isInvalidated = s.savedCalibrationContext !== null && getIsInvalidatedCalibrationContext(s.savedCalibrationContext, document.fullscreenElement !== null);
  const isImage = !!state.currentFileName.toLowerCase().match(/\.(png|jpe?g|webp)$/i);
  const isScaleChanged = s.patternScale !== 100;
  
  const shouldShowWarning = !s.isCalibrating && (isInvalidated || (!Engine.session.isScaleWarningDismissed && (isImage || isScaleChanged)));
  
  let warningMessage = "";
  if (isInvalidated) warningMessage = t("Core.warningScaleInvalidated") || "Scale is off (Calibration invalidated)";
  else if (isImage) warningMessage = t("Core.warningScaleImage") || "Check scale before cutting (Image file)";
  else if (isScaleChanged) warningMessage = `${t("Core.warningScaleChanged") || "Scale is off"} (${s.patternScale}%)`;
  
  if (shouldShowWarning) {
    mainArea.append(renderWarningBanner(warningMessage, true, () => {
      Engine.settings.showScaleMenu = true;
      state.triggerNotify();
    }));
  }

  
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
      
      const s = Engine.settings;
      const isInvalidated = s.savedCalibrationContext !== null && getIsInvalidatedCalibrationContext(s.savedCalibrationContext, document.fullscreenElement !== null);
      const wasInvalidated = container.querySelector('.warning-banner-container .warning-text')?.textContent?.includes('invalidated');
      console.log('Resize:', {isInvalidated, wasInvalidated, width, height});
      if (isInvalidated && !wasInvalidated && !s.isCalibrating) {
        state.triggerNotify();
      }
    });
  }

  // Use requestAnimationFrame followed by a tick to ensure the browser has finished
  // layout before we measure dimensions or load persistent settings.
  requestAnimationFrame(() => {
    if (workspace.isConnected) {
      container.focus();
      if (Engine.settings.isCalibrating) {
        showAutoFullScreenModal();
      }
      Engine.loadSettings().then(() => {
        if (isFreshEntry) {
          return Engine.loadPatternSettings(state.currentFileName);
        }
      }).then(() => {

        if (vs.resizeObserver) {
          vs.resizeObserver.disconnect();
          vs.resizeObserver.observe(workspace);
        }
        updateTransform(); // Ensure new nodes are transformed immediately
        (calibrateGridNode as any).updateHandlesVisibility?.();
      });
    }
  });

  return {
    element: container,
    destroy: () => {
      unsubViewChange();
      interactions.destroy();
      if (vs.resizeObserver) {
        vs.resizeObserver.disconnect();
        vs.resizeObserver = null;
      }
      if (vs.panRequestRef !== null) {
        cancelAnimationFrame(vs.panRequestRef);
        vs.panRequestRef = null;
      }
      if (vs.resizeDebounceTimer !== null) {
        clearTimeout(vs.resizeDebounceTimer);
        vs.resizeDebounceTimer = null;
      }
    },
  };
}
