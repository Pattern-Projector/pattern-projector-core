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
  recenter: () => void;
  fitToScreen: () => void;
}

export function renderProjectToolbar(s: Engine.ProjectSettings, actions: ProjectActions) {
  const content = s.isCalibrating 
    ? CalibrateGrid.renderCalibrateControls(s, actions.refreshView, actions.resetSession, Engine.saveSettings)
    : [
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.rotate90"),
      onclick: () => { 
        const oldPanX = s.panX;
        s.panX = -s.panY;
        s.panY = oldPanX;
        s.rotation = (s.rotation + 90) % 360; 
        actions.updateTransform(); 
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipHorizontal"),
      onclick: () => { 
        if (s.rotation % 180 === 90) s.flipV = !s.flipV;
        else s.flipH = !s.flipH;
        s.panX = -s.panX;
        actions.updateTransform(); 
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipVertical"),
      onclick: () => { 
        if (s.rotation % 180 === 90) s.flipH = !s.flipH;
        else s.flipV = !s.flipV;
        s.panY = -s.panY;
        actions.updateTransform(); 
      } 
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg)" }, ["flip"])]),
    el("button", { 
      class: `btn-ghost ${s.isMagnifying ? "active" : ""}`, 
      title: t("Header.magnify"),
      onclick: () => { 
        s.isMagnifying = !s.isMagnifying; 
        if (s.isMagnifying) s.isZoomedOut = false;
        actions.refreshView(); 
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_in"])]),
    el("button", { 
      class: `btn-ghost ${s.isZoomedOut ? "active" : ""}`, 
      title: t("Header.zoomOut"),
      onclick: () => { 
        s.isZoomedOut = !s.isZoomedOut; 
        if (s.isZoomedOut) {
          s.isMagnifying = false;
          s.savedZoom = s.zoom;
          s.savedPanX = s.panX;
          s.savedPanY = s.panY;
        }
        actions.refreshView(); 
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_out"])]),
  ];

  const globalActions = s.isCalibrating ? [
    el("button", { class: "btn-primary", onclick: () => { s.isCalibrating = false; actions.refreshView(); } }, [t("Header.project")])
  ] : [
    el("button", { 
      class: "btn-primary icon-only",
      title: t("Header.recenter"),
      onclick: () => { actions.recenter(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"])])
  ];

  return renderToolbar(content, globalActions);
}