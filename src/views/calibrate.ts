import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/projection-engine";
import * as PrepEngine from "@/views/prep-engine";
import * as Calibration from "@/views/calibration";
import * as CalibrationEngine from "@/views/calibration-engine";
import { renderStepper } from "@/components/stepper";
import { renderProjectionToolbar, renderCalibrationToolbar } from "@/views/calibrate-toolbar";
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
  const workspace = el("div", { 
    class: "calibrate-workspace",
    onpointerdown: (e: PointerEvent) => {
      isPanning = true;
      const cs = CalibrationEngine.settings;
      const pixelWidth = Math.hypot(cs.points[1].x - cs.points[0].x, cs.points[1].y - cs.points[0].y);
      const ppi = pixelWidth / cs.width || 1;
      
      startPan = { x: e.clientX - Engine.settings.panX * ppi, y: e.clientY - Engine.settings.panY * ppi };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!isPanning) return;
      const cs = CalibrationEngine.settings;
      const pixelWidth = Math.hypot(cs.points[1].x - cs.points[0].x, cs.points[1].y - cs.points[0].y);
      const ppi = pixelWidth / cs.width || 1;

      Engine.settings.panX = (e.clientX - startPan.x) / ppi;
      Engine.settings.panY = (e.clientY - startPan.y) / ppi;
      updateTransform();
    },
    onpointerup: () => { isPanning = false; },
    onwheel: (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1.1 : 0.9;
      Engine.settings.zoom *= delta;
      updateTransform();
    }
  }, [patternLayer]);

  const updateTransform = () => {
    const ps = Engine.settings;
    const cs = CalibrationEngine.settings;
    
    // 1. Perspective correction from calibration
    const calMatrix = CalibrationEngine.getMatrix3d(cs.points, cs.width, cs.height);
    
    // 2. User interaction (Pan/Zoom/Rotate)
    // We convert everything to "inches" relative to the physical grid
    const userTransform = `
      translate(${ps.panX}px, ${ps.panY}px)
      scale(${ps.zoom})
      rotate(${ps.rotation}deg)
      scaleX(${ps.flipH ? -1 : 1})
      scaleY(${ps.flipV ? -1 : 1})
      scale(${1/72}) /* Convert PT to Inches */
    `;

    patternLayer.style.transformOrigin = "0 0";
    patternLayer.style.transform = `${calMatrix} ${userTransform}`;
  };

  // Ensure pattern rendering starts and results are handled
  const initPattern = async () => {
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";
    
    PrepEngine.initEngine((data: any) => {
      if (data.type === "RESULT") {
        PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]);
        refreshView();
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
    patternLayer.innerHTML = PrepEngine.currentPageSVGs.join("");
  } else if (state.fileData) {
    patternLayer.textContent = "Processing pattern for projection...";
  } else {
    patternLayer.textContent = t("PdfViewer.noData");
  }

  const toolbar = renderProjectionToolbar(
    Engine.settings,
    updateTransform,
    refreshView,
    Engine.resetSession
  );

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

  if (Engine.settings.isCalibrating) {
    container.append(calibrationToolbar, Calibration.renderCalibrationView(CalibrationEngine.settings, { onUpdate: refreshView }));
  } else {
    updateTransform();
    container.append(toolbar, workspace);
  }

  return container;
}