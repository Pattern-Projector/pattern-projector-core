import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { TraceSettings } from "@/views/trace-engine";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";

export interface TraceActions {
  refresh: () => void;
  exportSVG: () => void;
  resetCorners: () => void;
}

/**
 * Orchestrates the rendering of the trace toolbar based on current mode.
 */
export function renderTraceToolbar(mode: "setup" | "trace", settings: TraceSettings, actions: TraceActions, onTabChange: (id: string) => void) {
  const tabs: ToolbarTab[] = [
    { id: "setup", label: "1. Image Setup", icon: "settings_overscan", active: mode === "setup", onclick: () => onTabChange("setup") },
    { id: "trace", label: "2. Trace Pattern", icon: "draw", active: mode === "trace", onclick: () => onTabChange("trace") },
  ];
  const content = mode === "setup" 
    ? renderTraceSetupMenu(settings, actions) 
    : renderTraceDrawingMenu(actions);
  return renderTabbedToolbar(tabs, content);
}

export function renderTraceSetupMenu(settings: TraceSettings, actions: TraceActions) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, ["Perspective"]),
      el("button", { class: "btn-ghost", onclick: actions.resetCorners }, [
        el("span", { class: "material-symbols-rounded" }, ["crop_free"]),
        "Reset Corners"
      ])
    ]),
  ];
}

export function renderTraceDrawingMenu(actions: TraceActions) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, ["Tools"]),
      el("div", { style: "display: flex; gap: 0.5rem;" }, [
        el("button", { class: "btn-ghost active" }, [
          el("span", { class: "material-symbols-rounded" }, ["edit"])
        ]),
        el("button", { class: "btn-ghost" }, [
          el("span", { class: "material-symbols-rounded" }, ["near_me"])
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