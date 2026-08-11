import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { TraceSettings } from "@/views/trace-engine";
import * as Engine from "@/views/trace-engine";
import { renderToolbar } from "@/components/toolbar";
import * as CalibrateGrid from "@/components/calibrate-grid";

export interface TraceActions {
  refresh: () => void;
  exportSVG: () => void;
  resetCorners: () => void;
}

/**
 * Orchestrates the rendering of the trace toolbar based on current mode.
 */
export function renderTraceToolbar(mode: "setup" | "trace", isImage: boolean, settings: TraceSettings, actions: TraceActions, onModeToggle: () => void) {
  const content = mode === "setup" 
    ? renderTraceSetupMenu(settings, actions) 
    : renderTraceDrawingMenu(actions);
    
  const globalActions: HTMLElement[] = [];
  if (isImage) {
    globalActions.push(el("button", { 
      class: "btn-primary", 
      onclick: onModeToggle,
      style: "margin-right: 0.5rem;"
    }, [
      mode === "setup" ? "Trace Pattern" : "Setup Image"
    ]));
  }
  
  return renderToolbar(content, globalActions);
}

export function renderTraceSetupMenu(settings: TraceSettings, actions: TraceActions) {
  return CalibrateGrid.renderCalibrateControls(settings, actions.refresh, actions.resetCorners, actions.refresh, true);
}

export function renderTraceDrawingMenu(actions: TraceActions) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, ["Tools"]),
      el("div", { style: "display: flex; gap: 0.5rem;" }, [
        el("button", { 
          class: `btn-ghost ${Engine.settings.isTracing ? "active" : ""}`, 
          onclick: () => { Engine.settings.isTracing = true; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Trace Loupe Tool" }, ["edit"])
        ]),
        el("button", { 
          class: `btn-ghost ${!Engine.settings.isTracing ? "active" : ""}`, 
          onclick: () => { Engine.settings.isTracing = false; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Select Tool" }, ["near_me"])
        ])
      ])
    ]),
    el("div", { class: "control-group" }, [
      el("label", {}, ["Path"]),
      el("button", { class: "btn-primary", onclick: actions.exportSVG }, [
        el("span", { class: "material-symbols-rounded" }, ["download"]),
        "Save SVG"
      ])
    ])
  ];
}