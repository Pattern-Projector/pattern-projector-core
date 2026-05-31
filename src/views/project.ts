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
  const magnifier = el("div", { class: "magnifier" }, [
    el("div", { class: "magnifier-content" })
  ]);
  const viewportRect = el("div", { class: "viewport-rect" });

  const workspace = el("div", { 
    class: "calibrate-workspace",
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      isPanning = true;
      const pixelWidth = Math.hypot(Engine.settings.points[1].x - Engine.settings.points[0].x, Engine.settings.points[1].y - Engine.settings.points[0].y);
      const ppi = pixelWidth / Engine.settings.width || 1;
      
      startPan = { x: e.clientX - Engine.settings.panX * ppi, y: e.clientY - Engine.settings.panY * ppi };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!isPanning || !e.isPrimary) return;
      if (isPanning) {
        const pixelWidth = Math.hypot(Engine.settings.points[1].x - Engine.settings.points[0].x, Engine.settings.points[1].y - Engine.settings.points[0].y);
        const ppi = pixelWidth / Engine.settings.width || 1;
        Engine.settings.panX = (e.clientX - startPan.x) / ppi;
        Engine.settings.panY = (e.clientY - startPan.y) / ppi;
        updateTransform();
      }

      if (Engine.settings.isMagnifying && !Engine.settings.isZoomedOut) {
        magnifier.style.display = "block";
        magnifier.style.left = `${e.clientX - 125}px`;
        magnifier.style.top = `${e.clientY - 125}px`;
        const magContent = magnifier.firstChild as HTMLElement;
        magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-e.clientX}px, ${-e.clientY}px) ${patternLayer.style.transform}`;
      } else {
        magnifier.style.display = "none";
      }
    },
    onpointerup: () => { isPanning = false; },
    onwheel: (e: WheelEvent) => {
      e.preventDefault();
    }
  }, [patternLayer, viewportRect, magnifier]);

  const updateTransform = () => {
    const s = Engine.settings;
    
    // 1. Perspective correction from calibration
    const calMatrix = Engine.getMatrix3d(s.points, s.width, s.height);
    
    // 2. User interaction (Pan/Zoom/Rotate around center)
    // Note: We use 'px' as a unitless placeholder that the matrix treats as 1 inch
    const cx = s.width / 2;
    const cy = s.height / 2;
    const userTransform = `
      translate(${s.panX}px, ${s.panY}px)
      scale(${s.zoom})
      translate(${cx}px, ${cy}px)
      rotate(${s.rotation}deg)
      scaleX(${s.flipH ? -1 : 1})
      scaleY(${s.flipV ? -1 : 1})
      translate(${-cx}px, ${-cy}px)
      scale(${1/72}) /* Convert PT to Inches */
    `;

    patternLayer.style.transformOrigin = "0 0";
    patternLayer.style.transform = `${calMatrix} ${userTransform}`;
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
        (magnifier.firstChild as HTMLElement).innerHTML = content;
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
    (magnifier.firstChild as HTMLElement).innerHTML = patternContent;
  } else if (state.fileData) {
    patternLayer.textContent = "Processing pattern for projection...";
    (magnifier.firstChild as HTMLElement).innerHTML = "";
  } else {
    patternLayer.textContent = t("PdfViewer.noData");
    (magnifier.firstChild as HTMLElement).innerHTML = "";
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
    container.append(renderCalibrateGrid(Engine.settings, { onUpdate: refreshView }));
  } else {
    updateTransform();
    container.append(workspace);
  }
  return container;
}