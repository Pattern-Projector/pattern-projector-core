import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/arrange-engine";
import { state } from "@/state";
import { renderToolbar } from "@/components/toolbar";
import { showExportModal } from "@/components/export-modal";

export interface ArrangeActions {
  refresh: () => void;
  fitToScreen: () => void;
  export: (format: "pdf" | "svg", fileName: string, loadAfterExport: boolean) => void;
}

export function renderArrangeToolbar(actions: ArrangeActions) {
  const activeLayer = Engine.getActiveLayer();
  const hasSelection = !!activeLayer;

  const toolsGroup = el("div", { class: "toolbar-group" }, [
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "move" ? "active" : ""}`,
      title: "Move Tool",
      onclick: () => { Engine.settings.mode = "move"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["near_me"])]),
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "lasso" ? "active" : ""}`,
      title: "Lasso Cut",
      onclick: () => { Engine.settings.mode = "lasso"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["lasso_select"])]),
    el("button", { 
      class: `btn-ghost ${Engine.settings.mode === "grainline" ? "active" : ""}`,
      title: "Draw Grainline",
      onclick: () => { Engine.settings.mode = "grainline"; actions.refresh(); }
    }, [el("span", { class: "material-symbols-rounded" }, ["straighten"])])
  ]);

  const transformGroup = el("div", { class: "toolbar-group" }, [
    el("button", { 
      class: "btn-ghost", 
      disabled: !hasSelection,
      title: "Rotate 90°",
      onclick: () => {
        if (activeLayer) {
          activeLayer.transform.r = (activeLayer.transform.r + 90) % 360;
          actions.refresh();
        }
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
    el("button", { 
      class: "btn-ghost", 
      disabled: !hasSelection,
      title: "Flip Horizontal",
      onclick: () => {
        if (activeLayer) {
          activeLayer.transform.scaleX *= -1;
          actions.refresh();
        }
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    el("button", { 
      class: "btn-ghost", 
      disabled: !hasSelection,
      title: "Flip Vertical",
      onclick: () => {
        if (activeLayer) {
          activeLayer.transform.scaleY *= -1;
          actions.refresh();
        }
      }
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg);" }, ["flip"])]),
    el("button", {
      class: "btn-ghost",
      title: t("Core.fitToScreen") || "Fit to Screen",
      onclick: () => actions.fitToScreen()
    }, [el("span", { class: "material-symbols-rounded" }, ["fit_screen"])])
  ]);

  const content = [toolsGroup, transformGroup];
  
  const globalActions = [
    el("button", {
      class: "btn-primary icon-only",
      title: t("SaveMenu.save") || "Export",
      onclick: () => showExportModal({
        formats: ["pdf", "svg"],
        defaultFormat: "svg",
        defaultNameSuffix: "-arranged",
        onExport: (format, fileName, extraData) => actions.export(format, fileName, extraData.loadAfterExport)
      })
    }, [el("span", { class: "material-symbols-rounded" }, ["download"])])
  ];

  return renderToolbar(content, globalActions);
}
