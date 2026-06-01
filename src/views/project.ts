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

  // Initialize default 18x24 grid dimensions and points to fill the screen
  if (Engine.settings.points.length === 0) {
    const headerHeight = (document.querySelector(".app-header") as HTMLElement)?.offsetHeight || 60;
    const toolbarHeight = 56;
    const availableWidth = window.innerWidth;
    const availableHeight = window.innerHeight - headerHeight - toolbarHeight;
    const isLandscape = availableWidth > availableHeight;

    // Set target dimensions based on orientation
    Engine.settings.width = isLandscape ? 24 : 18;
    Engine.settings.height = isLandscape ? 18 : 24;

    // Initialize points to fill 90% of the available space
    const marginX = availableWidth * 0.05;
    const marginY = availableHeight * 0.05;
    Engine.settings.points = [
      { x: marginX, y: marginY },
      { x: availableWidth - marginX, y: marginY },
      { x: availableWidth - marginX, y: availableHeight - marginY },
      { x: marginX, y: availableHeight - marginY },
    ];

    if (Engine.settings.calibrationMode !== "custom_grid") {
      Engine.settings.points.push(
        Engine.getPointInQuad(
          Engine.settings.points,
          Engine.settings.handleUnitsX / Engine.settings.width,
          Engine.settings.handleUnitsY / Engine.settings.height
        )
      );
    }
  }
  
  let isPanning = false;
  let startPan = { x: 0, y: 0 };

  const container = el("div", { class: "view-project" });
  
  const patternLayer = el("div", { class: "pattern-layer" });
  const magContent = el("div", { class: "magnifier-content pattern-layer" });
  const magnifier = el("div", { class: "magnifier" }, [magContent]);
  const viewportRect = el("div", { class: "viewport-rect" });

  const recenter = () => {
    const s = Engine.settings;
    s.rotation = 0;
    s.flipH = false;
    s.flipV = false;
    s.zoom = 1;

    const rect = workspace.getBoundingClientRect();
    if (!rect.width || s.points.length < 4) return;

    // pCenter is the screen position of the mat center
    const pCenter = Engine.getPointInQuad(s.points, 0.5, 0.5);
    const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
    const ppi = pixelWidth / s.width || 1;

    // We want the mat center (pCenter) to appear at workspace center (rect center).
    // In our transform, panX * ppi is the translation applied after calibration.
    // If panX=0, mat center is at pCenter.
    // To move pCenter to rect.width/2, we need translation = rect.width/2 - pCenter.x.
    s.panX = (rect.width / 2 - pCenter.x) / ppi;
    s.panY = (rect.height / 2 - pCenter.y) / ppi;

    updateTransform();
    refreshView();
  };

  const workspace = el("div", { 
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""}`,
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;

      // Handle zooming back in when in zoomed-out mode
      if (s.isZoomedOut) {
        const rect = workspace.getBoundingClientRect();
        const fitScale = getFitScale();
        const cx = s.width / 2;
        const cy = s.height / 2;
        const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
        const ppi = pixelWidth / s.width || 1;

        // Calculate click relative to mat center in mat units (inches/cm)
        const dx = (e.clientX - rect.left - rect.width / 2) / fitScale;
        const dy = (e.clientY - rect.top - rect.height / 2) / fitScale;

        const matX = cx + dx;
        const matY = cy + dy;

        // Project that mat point into screen space (relative to workspace, no pan/zoom)
        const q = Engine.getPointInQuad(s.points, matX / s.width, matY / s.height);

        // Update pan such that the clicked point 'q' ends up at workspace center in normal view
        s.panX = (rect.width / 2 - s.savedZoom * q.x) / ppi;
        s.panY = (rect.height / 2 - s.savedZoom * q.y) / ppi;
        s.isZoomedOut = false;
        s.zoom = s.savedZoom;

        refreshView();
        return;
      }

      // If we are magnifying, we disable panning to avoid conflicting actions
      if (s.isMagnifying) return;

      isPanning = true;
      const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
      const ppi = pixelWidth / s.width || 1;
      
      // Panning logic matches outermost translate(panX * ppi, panY * ppi)
      startPan = { x: e.clientX - s.panX * ppi, y: e.clientY - s.panY * ppi };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (isPanning) {
        const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
        const ppi = pixelWidth / s.width || 1;
        s.panX = (e.clientX - startPan.x) / ppi;
        s.panY = (e.clientY - startPan.y) / ppi;
        updateTransform();
      }

      if (s.isMagnifying && !s.isZoomedOut) {
        magnifier.style.display = "block";
        magnifier.style.left = `${e.clientX - 125}px`;
        magnifier.style.top = `${e.clientY - 125}px`;

        // Calculate local cursor position relative to the workspace
        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;
        
        // We calculate the magnifier transform separately to avoid recursive scale issues
        const calMatrix = Engine.getMatrix3d(s.points, s.width, s.height);
        const cx = s.width / 2;
        const cy = s.height / 2;
        const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
        const ppi = pixelWidth / s.width || 1;
        const unitScale = s.unit === "in" ? 1 : 2.54;
        const isSVG = state.currentFileName.toLowerCase().endsWith(".svg");
        const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;

        // Normalize content size to CSS pixels (96 DPI) to match browser expectations
        const pdfW = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
        const pdfH = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
        magContent.style.width = `${pdfW * PDF_TO_CSS_UNITS}px`;
        magContent.style.height = `${pdfH * PDF_TO_CSS_UNITS}px`;
        
        const patternBase = `
          translate(${cx}px, ${cy}px) rotate(${s.rotation}deg)
          scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})
          translate(${-cx}px, ${-cy}px) scale(${unitScale / 96})
        `;

        if (calMatrix !== "none") {
          // Update magnifier to use the same stable transform order
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) translate(${s.panX * ppi}px, ${s.panY * ppi}px) scale(${s.zoom}) ${calMatrix} ${patternBase}`;
        }
      } else {
        magnifier.style.display = "none";
      }
    },
    onpointerup: () => { isPanning = false; },
    onpointerleave: () => {
      magnifier.style.display = "none";
    },
    onwheel: (e: WheelEvent) => {
      e.preventDefault();
    }
  }, [patternLayer, viewportRect, magnifier]);

  const getFitScale = () => {
    const s = Engine.settings;
    const rect = workspace.getBoundingClientRect();
    if (!rect.width || !rect.height) return 1;

    const padding = 100;
    const scale = Math.min((rect.width - padding) / s.width, (rect.height - padding) / s.height);
    return Math.max(0.01, scale);
  };

  const updateTransform = () => {
    const s = Engine.settings;
    const rect = workspace.getBoundingClientRect();
    if (!rect.width || s.points.length < 4) return;

    // Always keep workspace visible, but dim the pattern during calibration
    workspace.style.visibility = "visible";
    patternLayer.style.opacity = s.isCalibrating ? "0.4" : "1.0";
    
    const ppi = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) / s.width || 1;
    const cx = s.width / 2;
    const cy = s.height / 2;
    
    const calMatrix = Engine.getMatrix3d(s.points, s.width, s.height);
    const validCal = calMatrix === "none" ? "" : calMatrix;

    let uiTransform = "";
    if (s.isZoomedOut) {
      const fitScale = getFitScale();
      // Center the mat and scale it to fit the window
      uiTransform = `translate(${rect.width / 2}px, ${rect.height / 2}px) scale(${fitScale}) translate(${-cx}px, ${-cy}px)`;

      // Viewport outline represents the screen size projected onto the mat at current fitScale
      // savedZoom is multiplier on top of PPI
      const outlineW = (rect.width * fitScale) / (ppi * s.savedZoom);
      const outlineH = (rect.height * fitScale) / (ppi * s.savedZoom);

      viewportRect.style.display = "block";
      viewportRect.style.width = `${outlineW}px`;
      viewportRect.style.height = `${outlineH}px`;

      viewportRect.style.left = `${rect.width / 2 - (s.savedPanX * fitScale) - outlineW / 2}px`;
      viewportRect.style.top = `${rect.height / 2 - (s.savedPanY * fitScale) - outlineH / 2}px`;
    } else {
      viewportRect.style.display = "none";
    }
    
    const panX = s.isZoomedOut ? 0 : s.panX;
    const panY = s.isZoomedOut ? 0 : s.panY;
    const zoom = s.isZoomedOut ? 1 : s.zoom;
    
    const unitScale = s.unit === "in" ? 1 : 2.54;
    const isSVG = state.currentFileName.toLowerCase().endsWith(".svg");
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;

    const pdfW = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
    const pdfH = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
    patternLayer.style.width = `${pdfW * PDF_TO_CSS_UNITS}px`;
    patternLayer.style.height = `${pdfH * PDF_TO_CSS_UNITS}px`;

    const patternBaseTransform = `
      translate(${cx}px, ${cy}px)
      rotate(${s.rotation}deg)
      scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})
      translate(${-cx}px, ${-cy}px)
      scale(${unitScale / 96}) /* Convert CSS Pixels to Mat Units */
    `;

    patternLayer.style.transformOrigin = "0 0";
    if (s.isZoomedOut) {
      patternLayer.style.transform = `${uiTransform} translate(${panX}px, ${panY}px) scale(${zoom}) ${patternBaseTransform}`;
    } else {
      // Apply Pan and Zoom AFTER (to the left of) the perspective matrix.
      // This fixes the "disappearing lines" bug by keeping intermediate coordinates small for the browser.
      patternLayer.style.transform = `translate(${panX * ppi}px, ${panY * ppi}px) scale(${zoom}) ${validCal} ${patternBaseTransform}`;
    }
  };

  // Robust check to see if we have actual pattern data to display
  const hasRealContent = () => PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

  // Ensure pattern rendering starts and results are handled
  const initPattern = async () => {
    console.log("[Project] initPattern: starting...", { file: state.currentFileName, rendering: renderingFile, hasContent: hasRealContent(), hasBuffer: !!PrepEngine.currentPdfBuffer });
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";

    const getEnabledLayers = () => PrepEngine.cachedPrepData?.layers
      ? PrepEngine.cachedPrepData.layers.filter((l: any) => l.visible !== false).map((l: any) => l.id)
      : null;
    const getDisabledStyles = () => PrepEngine.cachedPrepData?.lineStyles
      ? PrepEngine.cachedPrepData.lineStyles.filter((s: any) => s.visible === false).map((s: any) => s.id)
      : [];

    // Re-initialize listener every time to ensure results from background tasks 
    // are handled in the current view even if they were started in a previous render.
    PrepEngine.initEngine((data: any) => {
      console.log("[Project] Worker message received:", data.type);
      if (data.type === "RESULT") {
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]);
        renderingFile = ""; // Clear the flag when content is ready
        refreshView();
      } else if (data.type === "ERROR") {
        renderingFile = "";
        refreshView();
      } else if (data.type === "METADATA") {
        // Metadata received, now request rendering
        console.log("[Project] Metadata received, requesting RENDER task");
        PrepEngine.postToWorker({
          type: "RENDER", 
          pageRange: "1-", 
          renderIndividual: true,
          pdfBuffer: PrepEngine.currentPdfBuffer,
          mimeType: mime,
          enabledLayers: getEnabledLayers(),
          disabledStyleIds: getDisabledStyles()
        });
      }
    });

    // If we already have content, just render it and we're done.
    // This check needs to happen *before* the renderingFile guard
    // so that if content becomes available during a re-render, it shows up.
    if (hasRealContent()) {
      renderingFile = "";
      return;
    }

    // If a file is already being processed, don't initiate a new request.
    // The worker listener will handle updating the view when it's done.
    if (renderingFile === state.currentFileName) {
      return;
    }

    // Mark this file as currently being processed.
    renderingFile = state.currentFileName;

    // If we don't have content yet and it's an SVG, load it directly
    if (!hasRealContent() && state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      console.log("[Project] initPattern: handling SVG loading path.");
      renderingFile = state.currentFileName;
      const text = await state.fileData.text();

      // Try to extract dimensions from the SVG to avoid the default 1000px scale
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, "image/svg+xml");
      const svgEl = doc.querySelector("svg");
      
      if (!PrepEngine.cachedPrepData || PrepEngine.cachedPrepData.fileName !== state.currentFileName) {
        PrepEngine.preRenderPDF(state.fileData as File); // Initialize cache (clears existing content)
      }

      if (svgEl && PrepEngine.cachedPrepData) {
        const viewBox = svgEl.viewBox.baseVal;
        PrepEngine.cachedPrepData.dimensions = { width: viewBox.width || 1000, height: viewBox.height || 1000 };
      }

      PrepEngine.updateCurrentSVGs([text]);
      patternLayer.innerHTML = text;
      (magnifier.firstChild as HTMLElement).innerHTML = text;
      updateTransform();
      refreshView(); // Trigger a re-render so the "Processing" message disappears
      return;
    }

    if (!hasRealContent() && state.fileData && !PrepEngine.currentPdfBuffer) {
      console.log("[Project] initPattern: no buffer, requesting metadata from worker.");
      renderingFile = state.currentFileName;
      const buf = await state.fileData.arrayBuffer();
      PrepEngine.setPdfBuffer(buf);
      PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (!hasRealContent() && PrepEngine.currentPdfBuffer) {
      console.log("[Project] initPattern: buffer exists, checking metadata status...");
      renderingFile = state.currentFileName;
      // Ensure metadata is available before rendering. If we haven't processed metadata yet,
      // start there to ensure the worker has loaded the document and we have dimensions.
      if (!PrepEngine.cachedPrepData?.pageCount) {
        // Request metadata if not available, this will trigger a RENDER request once metadata is received.
        console.log("[Project] initPattern: pageCount missing, requesting metadata first.");
        PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      } else {
        // Metadata is available, directly request rendering.
        console.log("[Project] initPattern: metadata found, requesting full RENDER.");
        PrepEngine.postToWorker({ 
          type: "RENDER", 
          pageRange: "1-", 
          renderIndividual: true,
          pdfBuffer: PrepEngine.currentPdfBuffer,
          mimeType: mime,
          enabledLayers: getEnabledLayers(),
          disabledStyleIds: getDisabledStyles()
        });
      }
    }
  };
  initPattern();

  if (hasRealContent()) {
    const patternContent = PrepEngine.currentPageSVGs.join("");
    patternLayer.innerHTML = patternContent;
    magContent.innerHTML = patternContent;
  } else if (state.fileData) {
    patternLayer.innerHTML = `
      <div style="width: 100vw; height: 100vh; display: grid; place-content: center; color: var(--text-muted); font-size: 1.2rem; text-align: center;">
        <div class="material-symbols-rounded spinning" style="font-size: 3rem; margin-bottom: 1rem;">progress_activity</div>
        ${t("Core.loading")}
      </div>
    `;
    magContent.innerHTML = "";
  } else {
    patternLayer.textContent = t("PdfViewer.noData");
    magContent.innerHTML = "";
  }

  const toolbar = renderProjectToolbar(Engine.settings, {
    updateTransform,
    refreshView,
    recenter,
    resetSession: Engine.resetSession,
    fitToScreen: () => {
      Engine.settings.zoom = 1;
      Engine.settings.panX = 0; Engine.settings.panY = 0;
      updateTransform();
    }
  });

  container.append(toolbar);
  container.append(el("div", { class: "project-main-area", style: "display: flex; flex-direction: column; flex: 1; position: relative; overflow: hidden;" }, [
    workspace,
    // Always render the grid, but use overlay mode when not calibrating to help compare scale
    renderCalibrateGrid(Engine.settings, { 
      onUpdate: refreshView,
      isOverlay: !Engine.settings.isCalibrating,
      theme: document.documentElement.dataset.theme as any || "light"
    })
  ]));

  // Use ResizeObserver to ensure transform is accurate once workspace has dimensions
  const ro = new ResizeObserver(() => updateTransform());
  setTimeout(() => {
    if (workspace.isConnected) {
      updateTransform();
      ro.observe(workspace);
    }
  }, 0);

  return container;
}