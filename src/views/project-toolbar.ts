import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderToolbar } from "@/components/toolbar";
import { renderStepper } from "@/components/stepper";
import * as CalibrateGrid from "@/components/calibrate-grid";
import * as Engine from "@/views/project-engine";

export interface ProjectActions {
  updateTransform: () => void;
  refreshView: () => void;
  resetSession: () => void;
  fitToScreen: () => void;
}

export function renderProjectToolbar(s: Engine.ProjectSettings, actions: ProjectActions) {
  const content = s.isCalibrating ? [
    el("button", { class: "btn-ghost icon-only", onclick: () => { actions.resetSession(); actions.refreshView(); } }, [
      el("span", { class: "material-symbols-rounded" }, ["restart_alt"])
    ]),
    CalibrateGrid.renderCalibrateModeSelector(s, actions.refreshView),
    ...(s.calibrationMode === "custom_marker" ? [
      renderStepper(s.handleUnitsX, 1, 100, (val) => {
        s.handleUnitsX = val; s.handleUnitsY = val;
        if (s.points.length === 5) {
          const { u, v } = Engine.getNormalizedCoords(s.points[4], s.points);
          s.width = Math.max(1, val / u); s.height = Math.max(1, val / v);
        }
        actions.refreshView();
      }),
      CalibrateGrid.renderUnitSelector(s, actions.refreshView),
    ] : []),
    ...(s.calibrationMode === "custom_grid" ? [CalibrateGrid.renderUnitSelector(s, actions.refreshView)] : []),
  ] : [
    el("button", { 
      class: "btn-ghost", 
      onclick: () => { s.rotation = (s.rotation + 90) % 360; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    el("button", { 
      class: "btn-ghost", 
      onclick: () => { s.flipH = !s.flipH; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    el("button", { 
      class: "btn-ghost", 
      onclick: () => { s.flipV = !s.flipV; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg)" }, ["flip"])]),
    el("button", { 
      class: `btn-ghost ${s.isMagnifying ? "active" : ""}`, 
      onclick: () => { 
        s.isMagnifying = !s.isMagnifying; 
        if (s.isMagnifying) s.isZoomedOut = false;
        actions.refreshView(); 
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_in"])]),
    el("button", { 
      class: `btn-ghost ${s.isZoomedOut ? "active" : ""}`, 
      onclick: () => { 
        s.isZoomedOut = !s.isZoomedOut; 
        if (s.isZoomedOut) s.isMagnifying = false;
        actions.refreshView(); 
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_out"])]),
  ];

  const globalActions = s.isCalibrating ? [
    el("button", { class: "btn-primary", onclick: () => { s.isCalibrating = false; actions.refreshView(); } }, [t("Header.project")])
  ] : [
    el("button", { 
      class: "btn-primary icon-only",
      onclick: () => { actions.resetSession(); actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"])])
  ];

  return renderToolbar(content, globalActions);
}