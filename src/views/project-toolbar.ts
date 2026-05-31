import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderToolbar } from "@/components/toolbar";
import { ProjectionSettings } from "@/views/projection-engine";

export interface ProjectActions {
  updateTransform: () => void;
  refreshView: () => void;
  resetSession: () => void;
  fitToScreen: () => void;
}

export function renderProjectToolbar(s: ProjectionSettings, actions: ProjectActions) {
  const content = [
    // Rotate 90 degrees
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.rotate90"),
      onclick: () => { s.rotation = (s.rotation + 90) % 360; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    
    // Flip Horizontal
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipHorizontal"),
      onclick: () => { s.flipH = !s.flipH; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),

    // Flip Vertical
    el("button", { 
      class: "btn-ghost", 
      title: t("Header.flipVertical"),
      onclick: () => { s.flipV = !s.flipV; actions.updateTransform(); } 
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg)" }, ["flip"])]),
    
    // Magnify (M)
    el("button", { 
      class: `btn-ghost ${s.isMagnifying ? "active" : ""}`, 
      title: t("Header.magnify"),
      onclick: () => { 
        s.isMagnifying = !s.isMagnifying; 
        if (s.isMagnifying) s.isZoomedOut = false;
        actions.refreshView(); 
      } 
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_in"])]),

    // Zoom Out (Z) / Fit to Screen
    el("button", { 
      class: `btn-ghost ${s.isZoomedOut ? "active" : ""}`, 
      title: t("Header.zoomOut"),
      onclick: () => { 
        s.isZoomedOut = !s.isZoomedOut; 
        if (s.isZoomedOut) s.isMagnifying = false;
        actions.refreshView(); 
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["zoom_out"])]),
  ];

  const globalActions = [
    el("button", { 
      class: "btn-primary icon-only",
      title: t("Header.recenter"),
      onclick: () => { actions.resetSession(); actions.updateTransform(); } 
    }, [
      el("span", { class: "material-symbols-rounded" }, ["center_focus_strong"]),
    ])
  ];

  return renderToolbar(content, globalActions);
}