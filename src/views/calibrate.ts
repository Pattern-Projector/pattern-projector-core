import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/projection-engine";
import * as PrepEngine from "@/views/prep-engine";
import * as Calibration from "@/views/calibration";
import * as CalibrationEngine from "@/views/calibration-engine";
import { renderStepper } from "@/components/stepper";
import { renderCalibrationToolbar } from "@/views/calibrate-toolbar";
import { renderProjectToolbar } from "@/views/project-toolbar";
import "@/views/calibrate.css";

export function renderCalibrateView() {
  const refreshView = () => state.triggerNotify();

  // Initialize default 18x24 grid dimensions and points to fill the screen
  if (CalibrationEngine.settings.points.length === 0) {
    const headerHeight = (document.querySelector(".app-header") as HTMLElement)?.offsetHeight || 60;
    const toolbarHeight = 56;
    const availableWidth = window.innerWidth;
    const availableHeight = window.innerHeight - headerHeight - toolbarHeight;
    const isLandscape = availableWidth > availableHeight;

    // Set target dimensions based on orientation
    CalibrationEngine.settings.width = isLandscape ? 24 : 18;
    CalibrationEngine.settings.height = isLandscape ? 18 : 24;

    // Initialize points to fill 90% of the available space
    const marginX = availableWidth * 0.05;
    const marginY = availableHeight * 0.05;
    CalibrationEngine.settings.points = [
      { x: marginX, y: marginY },
      { x: availableWidth - marginX, y: marginY },
      { x: availableWidth - marginX, y: availableHeight - marginY },
      { x: marginX, y: availableHeight - marginY },
    ];

    if (CalibrationEngine.settings.calibrationMode !== "custom_grid") {
      CalibrationEngine.settings.points.push(
        CalibrationEngine.getPointInQuad(
          CalibrationEngine.settings.points,
          CalibrationEngine.settings.handleUnitsX / CalibrationEngine.settings.width,
          CalibrationEngine.settings.handleUnitsY / CalibrationEngine.settings.height
        )
      );
    }
  }
  
  let isPanning = false;
  let startPan = { x: 0, y: 0 };

  const container = el("div", { class: "view-calibrate" });
  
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
      const cs = CalibrationEngine.settings;
      const pixelWidth = Math.hypot(cs.points[1].x - cs.points[0].x, cs.points[1].y - cs.points[0].y);
      const ppi = pixelWidth / cs.width || 1;
      
      startPan = { x: e.clientX - Engine.settings.panX * ppi, y: e.clientY - Engine.settings.panY * ppi };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!isPanning || !e.isPrimary) return;
      const cs = CalibrationEngine.settings;

      if (isPanning) {
        const pixelWidth = Math.hypot(cs.points[1].x - cs.points[0].x, cs.points[1].y - cs.points[0].y);
        const ppi = pixelWidth / cs.width || 1;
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
    const ps = Engine.settings;
    const cs = CalibrationEngine.settings;
    
    // 1. Perspective correction from calibration
    const calMatrix = CalibrationEngine.getMatrix3d(cs.points, cs.width, cs.height);
    
    // 2. User interaction (Pan/Zoom/Rotate around center)
    // Note: We use 'px' as a unitless placeholder that the matrix treats as 1 unit (1 inch)
    const cx = cs.width / 2;
    const cy = cs.height / 2;
    const userTransform = `
      translate(${ps.panX}px, ${ps.panY}px)
      scale(${ps.zoom})
      translate(${cx}px, ${cy}px)
      rotate(${ps.rotation}deg)
      scaleX(${ps.flipH ? -1 : 1})
      scaleY(${ps.flipV ? -1 : 1})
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

  // Load pattern from Prep Engine if available
  if (PrepEngine.currentPageSVGs.length > 0) {
    const content = PrepEngine.currentPageSVGs.join("");
    patternLayer.innerHTML = content;
    (magnifier.firstChild as HTMLElement).innerHTML = content;
  } else if (state.fileData) {
    patternLayer.textContent = "Processing pattern for projection...";
  } else {
    patternLayer.textContent = t("PdfViewer.noData");
  }

  if (Engine.settings.isCalibrating) {
    const calibrationToolbar = renderCalibrationToolbar(
      CalibrationEngine.settings,
      Engine.settings,
      refreshView,
      CalibrationEngine.resetSettings,
      (val) => {
        CalibrationEngine.settings.handleUnitsX = val;
        CalibrationEngine.settings.handleUnitsY = val;
        if (CalibrationEngine.settings.points.length === 5) {
          const { u, v } = CalibrationEngine.getNormalizedCoords(CalibrationEngine.settings.points[4], CalibrationEngine.settings.points);
          CalibrationEngine.settings.width = Math.max(1, val / u);
          CalibrationEngine.settings.height = Math.max(1, val / v);
        }
        refreshView();
      }
    );
    container.append(calibrationToolbar, Calibration.renderCalibrationView(CalibrationEngine.settings, { onUpdate: refreshView }));
  } else {
    const toolbar = renderProjectToolbar(
      Engine.settings,
      {
        updateTransform,
        refreshView,
        resetSession: Engine.resetSession,
        fitToScreen: () => {
          Engine.settings.zoom = 1;
          Engine.settings.panX = 0;
          Engine.settings.panY = 0;
          updateTransform();
        }
      }
    );
    updateTransform();
    container.append(toolbar, workspace);
  }

  return container;
}