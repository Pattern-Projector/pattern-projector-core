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
  }
  
  let isPanning = false;
  let startPan = { x: 0, y: 0 };

  const container = el("div", { class: "view-calibrate" });
  
  const patternLayer = el("div", { class: "pattern-layer" });
  const workspace = el("div", { 
    class: "calibrate-workspace",
    onpointerdown: (e: PointerEvent) => {
      isPanning = true;
      startPan = { x: e.clientX - Engine.settings.panX, y: e.clientY - Engine.settings.panY };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!isPanning) return;
      Engine.settings.panX = e.clientX - startPan.x;
      Engine.settings.panY = e.clientY - startPan.y;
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
    const s = Engine.settings;
    patternLayer.style.transform = `
      translate(calc(-50% + ${s.panX}px), calc(-50% + ${s.panY}px)) 
      rotate(${s.rotation}deg) 
      scale(${s.zoom}) 
      scaleX(${s.flipH ? -1 : 1}) 
      scaleY(${s.flipV ? -1 : 1})
    `;
  };

  // Load pattern from Prep Engine if available
  if (PrepEngine.currentPageSVGs.length > 0) {
    // Stitched view usually renders as a single SVG or a collection
    // For now, we'll placeholder the rendering logic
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