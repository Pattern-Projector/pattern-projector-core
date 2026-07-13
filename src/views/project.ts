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

export function renderProjectView() {
  const isFreshEntry = lastView !== "project";
  // Default to calibration mode whenever we "get to" this view from another view
  lastView = "project";

  const refreshView = () => state.triggerNotify();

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

  const toggleGuideline = () => {
    const s = Engine.settings;
    refreshView();
  };

  const toggleDraft = () => {
    const s = Engine.settings;
    refreshView();
  }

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
    if (key === "l") toggleLineTool();
    if (key === "m") toggleMagnify();
    if (key === "z") toggleZoomOut();
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;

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
    console.log("[ProjectView] renderLineSettings called.")
    console.log(s.showLineSettings)
    if (!s.showLineSettings || s.isCalibrating) return el("div", { style: "display: none" });
    return el("div", { class: "line-settings-toolbar" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Stroke"]),
        renderStepper(s.lineWeight, 1, 10, (val) => {
          s.lineWeight = val;
          updateTransform();
          Engine.saveSettings();
        })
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
    // Ensure currentUpdateTransform always points to the latest updateTransform function
    currentUpdateTransform = updateTransform;
    const s = Engine.settings; // Get latest settings
    const rect = workspace.getBoundingClientRect();
    // Guard against zero dimensions to prevent the perspective matrix from collapsing to identity
    if (rect.width <= 0 || rect.height <= 0 || s.points.length < 4) return;

    updateFilters(); // Update filters for theme changes
    if (erodeMorphologyEl) {
      erodeMorphologyEl.setAttribute("radius", String(isPanning ? 0 : Math.max(0, s.lineWeight - 1)));
    }
    console.log("[ProjectView] updateTransform called. Workspace dimensions:", rect.width, rect.height, "isCalibrating:", s.isCalibrating);
    patternLayer.style.display = s.isCalibrating ? "none" : "block";
    
    const showGridOverlay = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;
    gridOverlay.style.display = showGridOverlay ? "block" : "none";
    
    const theme = document.documentElement.dataset.theme || "light";
    const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);

    patternLayer.style.setProperty("--line-weight", `${s.lineWeight}px`);
    patternLayer.style.setProperty("--quality-filter", isPanning ? "none" : Engine.getQualityFilter(s.lineWeight - 1, s.isMagnifying));
    patternLayer.style.filter = Engine.getThemeFilter(recolourHex); // Apply theme filter
    magContent.style.setProperty("--line-weight", `${s.lineWeight}px`);
    magContent.style.filter = Engine.getThemeFilter(recolourHex); // Magnifier only needs theme filter, not quality filter
    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    
    if (s.isZoomedOut) {
      calWrapper.style.transform = "none";
      const patternW_px = totalW * PDF_TO_CSS_UNITS;
      const patternH_px = totalH * PDF_TO_CSS_UNITS;
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
      patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;

      const unitFactor = s.unit === "in" ? 1 : 2.54, pxToUnits = unitFactor / 96;
      const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom, matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;
      const rad = (-s.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
      let rx = ux * cos - uy * sin, ry = ux * sin + uy * cos; // Rotate pan coordinates
      if (s.flipH) rx = -rx; if (s.flipV) ry = -ry;

      viewportRect.style.display = "block";
      viewportRect.style.width = `${matW_screen}px`; viewportRect.style.height = `${matH_screen}px`;
      const cx = rect.width / 2 + (rx / pxToUnits) * fitScale, cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
      viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;
      return;
    }

    const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS, true);
    
    
    calWrapper.style.transform = "none"; patternLayer.style.transform = finalMatrix;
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

    // Initialize worker and set the message handler for this view
    PrepEngine.initEngine((data: any) => { // Use initEngine to set the primary handler for this view
      if (data.type === "RESULT") { 
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); 
        renderingFile = ""; 
        
        const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
        const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
        const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin);
        patternLayer.innerHTML = stitchedSvg;
        if (magnifier.firstChild) (magnifier.firstChild as HTMLElement).innerHTML = stitchedSvg;
        
        updateTransform(); 
      }
      else if (data.type === "METADATA") { 
        // Metadata is a significant change (page count/dimensions), so we refresh the view structure once
        refreshView(); 
        const isMultiPage = data.pageCount > 1;
        const range = isMultiPage ? "1" : "1-";
        PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() }); 
      }
    });
    
    if (hasRealContent() || renderingFile === state.currentFileName) {
      if (hasRealContent()) {
        const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
        if (isMultiPage) {
          renderingFile = state.currentFileName;
          PrepEngine.postToWorker({ type: "RENDER", pageRange: "1", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() });
        } else {
          const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
          const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
          const stitchedSvg = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, PrepEngine.settings.currentLineCount, pageWidth, pageHeight, PrepEngine.settings.currentHorizontalMargin);
          patternLayer.innerHTML = stitchedSvg;
          (magnifier.firstChild as HTMLElement).innerHTML = stitchedSvg;
          updateTransform();
        }
      }
      return;
    }
    renderingFile = state.currentFileName;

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
      renderingFile = ""; updateTransform(); refreshView();
    } else if (state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer(); PrepEngine.setPdfBuffer(buf); PrepEngine.resetSession(state.currentFileName); PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPdfBuffer) {
      if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      else {
        const isMultiPage = PrepEngine.cachedPrepData.pageCount > 1;
        const range = isMultiPage ? "1" : "1-";
        PrepEngine.postToWorker({ type: "RENDER", pageRange: range, renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() });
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
    toggleLineSettings: () => { console.log("toggle line settings"); Engine.settings.showLineSettings = !Engine.settings.showLineSettings; refreshView(); },
    resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); },
    startProjecting: () => {
      const isMultiPage = PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 1;
      if (isMultiPage && warnedFile !== state.currentFileName) {
        warnedFile = state.currentFileName;
        showOnePageModal();
      } else {
        Engine.settings.isCalibrating = false;
        refreshView();
      }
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
  const mainArea = el("div", { class: "project-main-area" }, [workspace, gridOverlay, renderLineSettings()]);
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
