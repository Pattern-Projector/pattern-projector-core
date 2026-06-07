import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import "@/views/project.css";

let renderingFile = "";

export function renderProjectView() {
  const refreshView = () => state.triggerNotify();

  let isPanning = false;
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
  const patternLayer = el("div", { class: "pattern-layer", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const magnifier = el("div", { class: "magnifier" }, [magContent]);
  const viewportRect = el("div", { class: "viewport-rect" });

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
        
        // 1. Calculate displacement from pattern center in 96 DPI pattern pixels
        const px = (e.clientX - rect.left - rect.width / 2) / fitScale;
        const py = (e.clientY - rect.top - (rect.height / 2 + 40)) / fitScale;
        
        // 2. Convert pixel displacement to mat units (inches/cm)
        const unitFactor = s.unit === "in" ? 1 : 2.54;
        const pxToUnits = unitFactor / 96;
        
        // 3. Create the transformation matrix used to map pattern local coordinates to mat-relative coordinates.
        // We follow the same Affine order as getProjectorMatrix: Zoom * Rotate * Flip * Units
        const rad = (s.rotation * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);

        const mZoom: Engine.Matrix3x3 = [s.savedZoom, 0, 0, 0, s.savedZoom, 0, 0, 0, 1];
        const mRotate: Engine.Matrix3x3 = [cos, -sin, 0, sin, cos, 0, 0, 0, 1];
        const mFlip: Engine.Matrix3x3 = [s.flipH ? -1 : 1, 0, 0, 0, s.flipV ? -1 : 1, 0, 0, 0, 1];
        const mUnits: Engine.Matrix3x3 = [pxToUnits, 0, 0, 0, pxToUnits, 0, 0, 0, 1];

        const transform = Engine.mmul(mZoom, Engine.mmul(mRotate, Engine.mmul(mFlip, mUnits)));
        const displacement = Engine.transformPoint({ x: px, y: py }, transform);

        // 4. Set the pan to the negative displacement to shift the clicked point into the mat center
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

        const isSVG = (state.currentFileName || "").toLowerCase().endsWith(".svg");
        const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
        const { totalW, totalH } = getStitchedDimensions();
        const localX = e.clientX - rect.left, localY = e.clientY - rect.top;

        const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS);
        if (finalMatrix !== "none") {
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${finalMatrix}`;
        }
      } else { magnifier.style.display = "none"; }
    },
    onpointerup: () => { isPanning = false; },
    onpointercancel: () => { isPanning = false; },
    onlostpointercapture: () => { isPanning = false; },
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

  const updateTransform = () => {
    const s = Engine.settings;
    const rect = workspace.getBoundingClientRect();
    if (!rect.width || s.points.length < 4) return;

    patternLayer.style.display = s.isCalibrating ? "none" : "block";
    gridOverlay.style.display = s.isCalibrating ? "block" : "none";

    const { totalW, totalH, isSVG } = getStitchedDimensions();
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    
    if (s.isZoomedOut) {
      gridLines.style.display = "none";
      calWrapper.style.transform = "none";
      
      const patternW_px = totalW * PDF_TO_CSS_UNITS;
      const patternH_px = totalH * PDF_TO_CSS_UNITS;
      // Scale to fit the screen with significant padding for the toolbar and margins
      const fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
      
      // Apply a simple fit-to-screen transform with no perspective warp
      patternLayer.style.transform = `translate(${rect.width / 2}px, ${rect.height / 2 + 40}px) scale(${fitScale}) translate(${-patternW_px / 2}px, ${-patternH_px / 2}px)`;

      // Calculate the Mat Boundary (viewport) relative to the flat pattern map
      const unitFactor = s.unit === "in" ? 1 : 2.54;
      const pxToUnits = unitFactor / 96;
      
      // 1. Dimensions of the mat in the map's screen pixels
      const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom;
      const matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;

      // 2. Mat center displacement from pattern center in unit space.
      // We reverse the projection engine's transformation order (Pan -> Zoom -> Rotate -> Flip)
      // to find where the mat landing relative to the pattern origin.
      const rad = (-s.rotation * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
      let rx = ux * cos - uy * sin;
      let ry = ux * sin + uy * cos;
      if (s.flipH) rx = -rx;
      if (s.flipV) ry = -ry;

      viewportRect.style.display = "block";
      viewportRect.style.width = `${matW_screen}px`;
      viewportRect.style.height = `${matH_screen}px`;
      viewportRect.style.left = "0"; viewportRect.style.top = "0";
      // 3. Map the unit displacement to screen pixels and apply the mat orientation
      const cx = rect.width / 2 + (rx / pxToUnits) * fitScale;
      const cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
      viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;

      return;
    }

    const calMatrix3x3 = Engine.getPerspectiveMatrix(s.points, s.width, s.height, false);
    const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, PDF_TO_CSS_UNITS, true);

    const shouldShowOverlays = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;

    if (shouldShowOverlays) {
      const theme = document.documentElement.dataset.theme;
      const gridColor = theme === "green" ? "#00ff00" : "currentColor";
      const accentColor = "#FF4500"; // Matching old PP orange for special lines

      const majorLine = 5;
      const outset = 0;
      let paths = "";
      
      const matW = s.width;
      const matH = s.height;

      // 1. Perspective Grid
      if (s.showGrid || s.isCalibrating) {
        for (let i = 1; i < matW; i++) {
          const isMajor = i % majorLine === 0;
          const [p1, p2] = Engine.transformSimpleLine([{ x: i, y: -outset }, { x: i, y: matH + outset }], calMatrix3x3);
          paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="currentColor" stroke-width="${isMajor ? 2 : 1}" shape-rendering="crispEdges" />`;
        }
        for (let i = 1; i < matH; i++) {
          const y = matH - i;
          const isMajor = i % majorLine === 0;
          const [p1, p2] = Engine.transformSimpleLine([{ x: -outset, y: y }, { x: matW + outset, y: y }], calMatrix3x3);
          paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="currentColor" stroke-width="${isMajor ? 2 : 1}" shape-rendering="crispEdges" />`;
        }
      }

      // 2. Border Outline
      if (s.showBorder || s.isCalibrating) {
        const c = s.points;
        paths += `<path d="M${c[0].x},${c[0].y} L${c[1].x},${c[1].y} L${c[2].x},${c[2].y} L${c[3].x},${c[3].y} Z" fill="none" stroke="${gridColor}" stroke-width="3" />`;
      }

      // 3. Paper Sheet (centered on mat)
      if (s.showPaper) {
        const [pW, pH] = s.unit === "cm" ? [29.7, 21] : [11, 8.5];
        const offX = (matW - pW) / 2, offY = (matH - pH) / 2;
        const corners = [{ x: offX, y: offY }, { x: offX + pW, y: offY }, { x: offX + pW, y: offY + pH }, { x: offX, y: offY + pH }];
        const tc = corners.map(p => Engine.transformPoint(p, calMatrix3x3));
        paths += `<path d="M${tc[0].x},${tc[0].y} L${tc[1].x},${tc[1].y} L${tc[2].x},${tc[2].y} L${tc[3].x},${tc[3].y} Z" fill="none" stroke="${gridColor}" stroke-width="2" stroke-dasharray="8,4" />`;
      }

      // 4. Flip Center Lines
      if (s.showFlipLines) {
        const vLine = Engine.transformSimpleLine([{ x: matW / 2, y: 0 }, { x: matW / 2, y: matH }], calMatrix3x3);
        const hLine = Engine.transformSimpleLine([{ x: 0, y: matH / 2 }, { x: matW, y: matH / 2 }], calMatrix3x3);
        paths += `<line x1="${vLine[0].x}" y1="${vLine[0].y}" x2="${vLine[1].x}" y2="${vLine[1].y}" stroke="${accentColor}" stroke-width="2" />`;
        paths += `<line x1="${hLine[0].x}" y1="${hLine[0].y}" x2="${hLine[1].x}" y2="${hLine[1].y}" stroke="${accentColor}" stroke-width="2" />`;
      }

      // 5. Wrong Side (Mirrored) Dots
      // Pattern Projector convention: if pattern is mirrored (H XOR V), show dots.
      if (s.showWrongSide && (s.flipH !== s.flipV)) {
        const dotId = "wrong-side-dots";
        paths += `
          <defs>
            <pattern id="${dotId}" width="72" height="72" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="2" fill="${accentColor}" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#${dotId})" opacity="0.4" />
        `;
      }

      if (s.isCalibrating && s.calibrationMode !== "custom_grid" && s.points.length === 5) {
        const pMarker = s.points[4];
        const isMarkerActive = s.activePointIndex === 4;
        const pTop = Engine.transformPoint({ x: s.handleUnitsX, y: 0 }, calMatrix3x3);
        const pLeft = Engine.transformPoint({ x: 0, y: s.handleUnitsY }, calMatrix3x3);

        paths += `<polyline points="${pTop.x},${pTop.y} ${pMarker.x},${pMarker.y} ${pLeft.x},${pLeft.y}" fill="none" stroke="${isMarkerActive ? "#9333ea" : "currentColor"}" stroke-width="4" stroke-linejoin="miter" stroke-opacity="1" />`;
      }

      gridLines.innerHTML = `<svg width="100%" height="100%" style="color: ${gridColor}; opacity: 1.0; overflow: visible; display: block; vertical-align: top;">${paths}</svg>`;
      gridLines.style.display = "block";
    } else {
      gridLines.style.display = "none";
    }
    
    calWrapper.style.transform = "none";
    gridLines.style.transform = "none";
    patternLayer.style.transform = finalMatrix;
  };

  const hasRealContent = () => PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

  const initPattern = async () => {
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";
    const getEnabledLayers = () => PrepEngine.cachedPrepData?.layers ? PrepEngine.cachedPrepData.layers.filter((l: any) => l.visible !== false).map((l: any) => l.id) : null;
    const getDisabledStyles = () => PrepEngine.cachedPrepData?.lineStyles ? PrepEngine.cachedPrepData.lineStyles.filter((s: any) => s.visible === false).map((s: any) => s.id) : [];

    PrepEngine.initEngine((data: any) => {
      if (data.type === "RESULT") { PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); renderingFile = ""; refreshView(); }
      else if (data.type === "ERROR") { renderingFile = ""; refreshView(); }
      else if (data.type === "METADATA") { refreshView(); PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() }); }
    });

    if (hasRealContent() || renderingFile === state.currentFileName) return;
    renderingFile = state.currentFileName;

    if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      const text = await state.fileData.text();
      PrepEngine.resetSession(state.currentFileName);
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: null });
      const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
      if (svgEl && PrepEngine.cachedPrepData) PrepEngine.cachedPrepData.dimensions = { width: svgEl.viewBox.baseVal.width || 1000, height: svgEl.viewBox.baseVal.height || 1000 };
      PrepEngine.updateCurrentSVGs([text]); patternLayer.innerHTML = text; (magnifier.firstChild as HTMLElement).innerHTML = text;
      renderingFile = ""; updateTransform(); refreshView();
      return;
    }

    if (state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer(); PrepEngine.setPdfBuffer(buf); PrepEngine.resetSession(state.currentFileName); PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPdfBuffer) {
      if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      else PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() });
    }
  };
  initPattern();

  if (hasRealContent()) {
    const pdfW = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
    const pdfH = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
    const cols = PrepEngine.settings.currentLineCount;
    const margin = PrepEngine.settings.currentHorizontalMargin;
    
    // Use the engine's stitcher to get a single SVG element with pt dimensions
    const stitched = PrepEngine.stitchSVGs(PrepEngine.currentPageSVGs, cols, pdfW, pdfH, margin);
    patternLayer.innerHTML = stitched; 
    magContent.innerHTML = stitched;
  } else if (state.fileData) {
    patternLayer.innerHTML = `<div style="width:100vw;height:100vh;display:grid;place-content:center;color:var(--text-muted);font-size:1.2rem;text-align:center;"><div class="material-symbols-rounded spinning" style="font-size:3rem;margin-bottom:1rem;">progress_activity</div>${t("Core.loading")}</div>`;
    magContent.innerHTML = "";
  } else { patternLayer.textContent = t("PdfViewer.noData"); magContent.innerHTML = ""; }

  const toolbar = renderProjectToolbar(Engine.settings, { 
    updateTransform, 
    refreshView, 
    recenter, 
    rotate,
    flipH,
    flipV,
    toggleMagnify,
    toggleZoomOut,
    resetSession: Engine.resetSession, 
    fitToScreen: () => { Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); } 
  });
  toolbar.classList.add("calibrate-toolbar");

  const gridOverlay = el("div", { 
    class: "project-grid-overlay",
    style: Engine.settings.isCalibrating ? "pointer-events: auto" : "pointer-events: none"
  }, [
    renderCalibrateGrid(Engine.settings, { onUpdate: updateTransform, isOverlay: !Engine.settings.isCalibrating, theme: document.documentElement.dataset.theme as any || "light", hideGrid: true })
  ]);

  container.append(el("div", { class: "project-main-area" }, [
    workspace,
    gridOverlay,
    gridLines
  ]));
  container.append(toolbar);

  const ro = new ResizeObserver(() => updateTransform());
  setTimeout(async () => { 
    if (workspace.isConnected) { 
      container.focus();
      const hadPoints = Engine.settings.points.length > 0;
      await Engine.loadSettings();
      ro.observe(workspace);
      if (Engine.settings.points.length === 0) {
        const rect = workspace.getBoundingClientRect();
        Engine.resetPoints(rect.width, rect.height);
      }
      updateTransform();
      if (!hadPoints && Engine.settings.points.length > 0) {
        state.triggerNotify();
      }
    } 
  }, 0);
  return container;
}
