import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { state } from "@/state";
import { TraceSettings } from "@/views/trace/engine";
import * as Engine from "@/views/trace/engine";
import { renderToolbar } from "@/components/toolbar";
import { showExportModal } from "@/components/export-modal";
import { findConnectedPath, offsetPath, parseDistanceToPixels, splitLineAtT } from "./math";
import { renderTraceSetupMenu } from "./toolbar-setup";
import { renderTraceDrawingMenu } from "./toolbar-drawing";

export interface TraceActions {
  refresh: () => void;
  refreshCanvas: () => void;
  resetCorners: () => void;
  fitToScreen: () => void;
  export: (format: "pdf" | "svg", fileName: string, loadAfterExport: boolean) => void;
  rotate: () => void;
  undo: () => void;
  redo: () => void;
}

export function renderTraceToolbar(mode: "setup" | "trace", isImage: boolean, settings: TraceSettings, actions: TraceActions, onModeToggle: () => void) {
  const applySeamAllowance = () => {
    if (settings.selectedLineIndex >= 0 || settings.selectedPathId) {
      const lineIdx = settings.selectedLineIndex >= 0 ? settings.selectedLineIndex : settings.lines.findIndex(l => l.pathId === settings.selectedPathId);
      if (lineIdx >= 0) {
        const { path, isClosed } = findConnectedPath(settings.lines, lineIdx);
        if (path.length > 0) {
          const distStr = settings.seamAllowanceDistance.trim();
          const hasExplicitUnit = /[a-zA-Z]$/.test(distStr);
          const finalDistStr = hasExplicitUnit ? distStr : distStr + settings.seamAllowanceUnit;
          const distancePx = parseDistanceToPixels(finalDistStr, settings);
          if (distancePx > 0) {
            const newLines = offsetPath(path, distancePx, isClosed);
            const newPathId = Engine.generatePathId();
            newLines.forEach(l => l.pathId = newPathId);
            Engine.recordSnapshot();
            settings.lines.push(...newLines);
            Engine.saveSettings();
            actions.refresh();
          }
        }
      }
    } else {
      window.alert("Please select a line first, or simply click on a line on the canvas to apply the seam allowance.");
    }
  };

  const globalActions: HTMLElement[] = [];

  if (mode === "setup" || isImage) {
    globalActions.push(
      el("button", { 
        class: "btn-primary", 
        onclick: onModeToggle,
      }, [
        mode === "setup" ? "Trace Pattern" : "Calibrate Pattern"
      ])
    );
  }

  if (mode === "trace") {
    globalActions.push(
      el("button", { 
        class: "btn-primary icon-only", 
        title: t("SaveMenu.save") || "Export",
        onclick: () => showExportModal({
          formats: ["pdf", "svg"],
          defaultFormat: "svg",
          defaultNameSuffix: "-traced",
          onExport: (format, fileName, extraData) => actions.export(format, fileName, extraData.loadAfterExport)
        }) 
      }, [
        el("span", { class: "material-symbols-rounded" }, ["download"])
      ])
    );
  }

  if (mode === "setup") {
    const content = renderTraceSetupMenu(settings, actions, isImage);
    return renderToolbar(content, globalActions);
  }

  const { headerTools, subtoolbar } = renderTraceDrawingMenu(actions, applySeamAllowance);
  state.headerToolbar = el("div", { class: "toolbar-header-promotion" }, headerTools);
  state.headerActions = globalActions;

  if (subtoolbar && subtoolbar.length > 0) {
    const scrollContainer = el("div", { class: "toolbar-menu-content trace-subtoolbar" }, subtoolbar);
    return el("div", { class: "app-toolbar" }, [
      el("div", { class: "toolbar-section" }, [scrollContainer])
    ]);
  }
  return el("div", { class: "app-toolbar" });
}
