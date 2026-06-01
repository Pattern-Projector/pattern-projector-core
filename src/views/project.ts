import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import "@/views/project.css";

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

  const workspace = el("div", { 
    class: "project-workspace",
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;

      // Handle zooming back in when in zoomed-out mode
      if (s.isZoomedOut) {
        const rect = workspace.getBoundingClientRect();
        const fitScale = getFitScale();
        
        // Calculate click relative to center of workspace
        const clickX = e.clientX - rect.left - rect.width / 2;
        const clickY = e.clientY - rect.top - rect.height / 2;

        // Convert screen-space offset back to mat units (inches/cm)
        // We set panX/panY such that the clicked point becomes the new center
        s.panX = -clickX / fitScale;
        s.panY = -clickY / fitScale;
        
        s.isZoomedOut = false;
        s.zoom = s.savedZoom;
        
        updateTransform();
        refreshView();
        return;
      }

      // If we are magnifying, we disable panning to avoid conflicting actions
      if (s.isMagnifying) return;

      isPanning = true;
      const pixelWidth = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y);
      const ppi = pixelWidth / s.width || 1;
      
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
        s.panX = (e.clientX - startPan.x) / (ppi * s.zoom);
        s.panY = (e.clientY - startPan.y) / (ppi * s.zoom);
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
        const userTransform = `
          translate(${s.panX}px, ${s.panY}px) scale(${s.zoom})
          translate(${cx}px, ${cy}px) rotate(${s.rotation}deg)
          scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})
          translate(${-cx}px, ${-cy}px) scale(${1/72})
        `;

        if (calMatrix !== "none") {
          magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${calMatrix} ${userTransform}`;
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

    const userTransform = `
      translate(${panX}px, ${panY}px)
      scale(${zoom})
      translate(${cx}px, ${cy}px)
      rotate(${s.rotation}deg)
      scaleX(${s.flipH ? -1 : 1})
      scaleY(${s.flipV ? -1 : 1})
      translate(${-cx}px, ${-cy}px)
      scale(${1/72}) /* Convert PT to Inches */
    `;

    patternLayer.style.transformOrigin = "0 0";
    patternLayer.style.transform = s.isZoomedOut 
      ? `${uiTransform} ${userTransform}`
      : `${validCal} ${userTransform}`;
  };

  // Ensure pattern rendering starts and results are handled
  const initPattern = async () => {
    if (PrepEngine.currentPageSVGs.length === 0 && state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      const text = await state.fileData.text();
      PrepEngine.updateCurrentSVGs([text]);
      patternLayer.innerHTML = text;
      (magnifier.firstChild as HTMLElement).innerHTML = text;
      updateTransform();
      return;
    }

    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";

    PrepEngine.initEngine((data: any) => {
      if (data.type === "RESULT") {
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]);
        const content = (data.svgs || [data.svg]).join("");
        patternLayer.innerHTML = content;
        magContent.innerHTML = content;
        updateTransform();
        state.triggerNotify();
      } else if (data.type === "METADATA") {
        PrepEngine.postToWorker({ 
          type: "RENDER", 
          pageRange: "1-", 
          renderIndividual: true,
          pdfBuffer: PrepEngine.currentPdfBuffer,
          mimeType: mime
        });
      }
    });

    if (PrepEngine.currentPageSVGs.length === 0 && state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer();
      PrepEngine.setPdfBuffer(buf);
      PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPageSVGs.length === 0 && PrepEngine.currentPdfBuffer) {
      PrepEngine.postToWorker({ 
        type: "RENDER", 
        pageRange: "1-", 
        renderIndividual: true,
        pdfBuffer: PrepEngine.currentPdfBuffer,
        mimeType: mime
      });
    }
  };
  initPattern();

  const patternContent = PrepEngine.currentPageSVGs.join("");
  if (patternContent) {
    patternLayer.innerHTML = patternContent;
    magContent.innerHTML = patternContent;
  } else if (state.fileData) {
    patternLayer.textContent = "Processing pattern for projection...";
    magContent.innerHTML = "";
  } else {
    patternLayer.textContent = t("PdfViewer.noData");
    magContent.innerHTML = "";
  }

  const toolbar = renderProjectToolbar(Engine.settings, {
    updateTransform,
    refreshView,
    resetSession: Engine.resetSession,
    fitToScreen: () => {
      Engine.settings.zoom = 1;
      Engine.settings.panX = 0; Engine.settings.panY = 0;
      updateTransform();
    }
  });

  container.append(toolbar);

  if (Engine.settings.isCalibrating) {
    container.append(renderCalibrateGrid(Engine.settings, { 
      onUpdate: refreshView
    }));
  } else {
    container.append(workspace);
  }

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