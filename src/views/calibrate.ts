import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/projection-engine";
import * as PrepEngine from "@/views/prep-engine";
import * as Calibration from "@/views/calibration";
import * as CalibrationEngine from "@/views/calibration-engine";
import { renderStepper } from "@/components/stepper";
import "@/views/calibrate.css";

export function renderCalibrateView() {
  const refreshView = () => state.triggerNotify();
  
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

  const toolbar = el("div", { class: "calibrate-toolbar" }, [
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.rotate90"),
      onclick: () => { Engine.settings.rotation = (Engine.settings.rotation + 90) % 360; updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipHorizontal"),
      onclick: () => { Engine.settings.flipH = !Engine.settings.flipH; updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.invertColor"),
      onclick: () => {
        const themes = ["light", "dark", "green"] as const;
        const currentTheme = (document.documentElement.dataset.theme as any) || "light";
        const nextTheme = themes[(themes.indexOf(currentTheme) + 1) % themes.length];
        document.documentElement.dataset.theme = nextTheme;
        localStorage.setItem("theme", nextTheme);
        // Global refresh to ensure all components (including header) stay in sync
        refreshView();
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["invert_colors"])]),
    
    el("div", { style: "flex: 1" }),

    el("button", { 
      class: "btn-primary", 
      onclick: () => { Engine.resetSession(); updateTransform(); } 
    }, [
      el("span", { class: "material-symbols-rounded" }, ["recenter"]), 
      t("Header.recenter")
    ])
  ]);

  const calibrationToolbar = el("div", { class: "calibrate-toolbar" }, [
    el("button", {
      class: "btn-ghost icon-only",
      title: t("Header.delete"),
      onclick: () => {
        CalibrationEngine.resetSettings();
        refreshView();
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["restart_alt"])]),
    Calibration.renderCalibrationModeSelector(CalibrationEngine.settings, refreshView),
    ...(CalibrationEngine.settings.calibrationMode === "custom_marker" ? [
      renderStepper(CalibrationEngine.settings.handleUnitsX, 1, 100, (val) => {
          CalibrationEngine.settings.handleUnitsX = val;
          CalibrationEngine.settings.handleUnitsY = val;
          if (CalibrationEngine.settings.points.length === 5) {
            const { u, v } = CalibrationEngine.getNormalizedCoords(CalibrationEngine.settings.points[4], CalibrationEngine.settings.points);
            CalibrationEngine.settings.width = Math.max(1, val / u);
            CalibrationEngine.settings.height = Math.max(1, val / v);
          }
          refreshView();
      }),
      Calibration.renderUnitSelector(CalibrationEngine.settings, refreshView),
    ] : []),
    ...(CalibrationEngine.settings.calibrationMode === "custom_grid" ? [
      Calibration.renderUnitSelector(CalibrationEngine.settings, refreshView),
    ] : []),
    el("div", { style: "flex: 1" }),
    el("button", {
      class: "btn-primary",
      onclick: () => {
        Engine.settings.isCalibrating = false;
        refreshView();
      },
    }, [t("Header.project")]),
  ]);

  if (Engine.settings.isCalibrating) {
    container.append(calibrationToolbar, Calibration.renderCalibrationView(CalibrationEngine.settings, { onUpdate: refreshView }));
  } else {
    updateTransform();
    container.append(toolbar, workspace);
  }

  return container;
}