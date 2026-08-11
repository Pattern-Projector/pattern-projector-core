import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { TraceSettings } from "@/views/trace-engine";
import * as Engine from "@/views/trace-engine";
import { renderToolbar } from "@/components/toolbar";
import { renderDropdown } from "@/components/dropdown";
import * as CalibrateGrid from "@/components/calibrate-grid";
import { renderStepper } from "@/components/stepper";

export interface TraceActions {
  refresh: () => void;
  refreshCanvas: () => void;
  resetCorners: () => void;
  exportSVG: () => void;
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
          class: `btn-ghost ${Engine.settings.activeTool === "select" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "select"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Select / Pan Tool" }, ["near_me"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "trace" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "trace"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Trace Loupe Tool" }, ["edit"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "notch" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "notch"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Notch Tool" }, ["cut"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "grainline" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "grainline"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Grainline Tool" }, ["arrow_forward"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "text" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "text"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Text Tool" }, ["title"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "stamp" ? "active" : ""}`, 
          onclick: () => { Engine.settings.activeTool = "stamp"; actions.refresh(); } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Stamp Tool" }, ["category"])
        ])
      ])
    ]),
    ...(Engine.settings.activeTool === "notch" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Notches"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [1, 2, 3].map(n => 
          el("button", {
            class: `btn-ghost ${Engine.settings.notchType === n ? "active" : ""}`,
            onclick: () => { Engine.settings.notchType = n as 1 | 2 | 3; actions.refresh(); }
          }, [`${n}`])
        ))
      ])
    ] : []),
    ...(Engine.settings.activeTool === "grainline" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Arrows"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [
          { val: "start", label: "Start" },
          { val: "end", label: "End" },
          { val: "both", label: "Both" }
        ].map(opt => 
          el("button", {
            class: `btn-ghost ${Engine.settings.grainlineArrows === opt.val ? "active" : ""}`,
            onclick: () => { 
              Engine.settings.grainlineArrows = opt.val as "start"|"end"|"both";
              if (Engine.settings.selectedLineIndex >= 0) {
                const selected = Engine.settings.lines[Engine.settings.selectedLineIndex];
                if (selected && selected.isGrainline) {
                  selected.grainlineArrows = opt.val as "start"|"end"|"both";
                }
              }
              actions.refresh(); 
            }
          }, [opt.label])
        ))
      ])
    ] : []),
    ...(Engine.settings.activeTool === "text" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Text Options"]),
        el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
          el("div", { class: "stepper" }, [
            el("input", { 
              type: "text", 
              class: "stepper-input",
              value: Engine.settings.currentText,
              style: "width: 120px; text-align: left; padding: 0 0.5rem;",
              autocomplete: "off",
              oninput: (e: any) => { 
                Engine.settings.currentText = e.target.value; 
                if (Engine.settings.selectedTextIndex >= 0) {
                  const selected = Engine.settings.texts[Engine.settings.selectedTextIndex];
                  if (selected) {
                    selected.text = e.target.value;
                    actions.refreshCanvas();
                  }
                }
              }
            })
          ]),
          renderStepper(Engine.settings.textFontSize, 8, 144, (val) => {
            Engine.settings.textFontSize = val;
            if (Engine.settings.selectedTextIndex >= 0) {
              const selected = Engine.settings.texts[Engine.settings.selectedTextIndex];
              if (selected) {
                selected.fontSize = val;
                actions.refreshCanvas();
              }
            }
          }, 1),
          el("button", {
            class: "btn-ghost",
            onclick: () => {
              Engine.settings.textRotation = (Engine.settings.textRotation + 90) % 360;
              if (Engine.settings.selectedTextIndex >= 0) {
                const selected = Engine.settings.texts[Engine.settings.selectedTextIndex];
                if (selected) {
                  selected.rotation = Engine.settings.textRotation;
                }
              }
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
          ])
        ])
      ])
    ] : []),
    ...(Engine.settings.activeTool === "stamp" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Stamp Options"]),
        el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
          renderDropdown([
            { val: "svg-buttonhole", title: "Button Hole" },
            { val: "close", title: "X (Close)", icon: "close" },
            { val: "add", title: "+ (Add)", icon: "add" },
            { val: "radio_button_unchecked", title: "Circle", icon: "radio_button_unchecked" },
            { val: "add_circle", title: "Circle with +", icon: "add_circle" },
            { val: "star", title: "Star", icon: "star" },
            { val: "custom_material", title: "Custom Material Symbol", icon: "font_download" },
            { val: "import_svg", title: "Import SVG", icon: "upload_file" }
          ].map(opt => {
            const isStandard = ["svg-buttonhole", "close", "add", "radio_button_unchecked", "add_circle", "star", "svg-custom"].includes(Engine.settings.currentStampIcon);
            const isActive = 
              opt.val === Engine.settings.currentStampIcon || 
              (opt.val === "custom_material" && !isStandard) ||
              (opt.val === "import_svg" && Engine.settings.currentStampIcon === "svg-custom");

            return {
              value: opt.val,
              title: opt.title,
              label: () => el("div", { style: "display: flex; align-items: center; justify-content: center; width: 100%; height: 100%;" }, [
                opt.val === "svg-buttonhole" 
                  ? el("svg", { viewBox: "-12 -12 24 24", style: "width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2;" }, [
                      el("line", { x1: "0", y1: "-10", x2: "0", y2: "10" }),
                      el("line", { x1: "-5", y1: "-10", x2: "5", y2: "-10" }),
                      el("line", { x1: "-5", y1: "10", x2: "5", y2: "10" })
                    ])
                  : el("span", { class: "material-symbols-rounded" }, [opt.icon!])
              ])
            };
          }), Engine.settings.currentStampIcon, (val) => {
            if (val === "import_svg") {
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = '.svg';
              input.onchange = (e2: any) => {
                const file = e2.target.files[0];
                if (file) {
                  const reader = new FileReader();
                  reader.onload = (e3: any) => {
                    Engine.settings.currentStampIcon = "svg-custom";
                    Engine.settings.importedSvgData = e3.target.result;
                    if (Engine.settings.selectedStampIndex >= 0) {
                      const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                      stamp.icon = "svg-custom";
                      stamp.svgData = e3.target.result;
                    }
                    actions.refresh();
                  };
                  reader.readAsText(file);
                }
              };
              input.click();
            } else {
              Engine.settings.currentStampIcon = val === "custom_material" ? "" : val;
              if (Engine.settings.selectedStampIndex >= 0) {
                const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                stamp.icon = Engine.settings.currentStampIcon;
              }
              actions.refresh();
            }
          }, undefined, "display: grid; grid-template-columns: repeat(4, 1fr); min-width: auto; padding: 0.5rem; gap: 0.25rem;"),
          
          ...(Engine.settings.currentStampIcon !== "svg-buttonhole" && Engine.settings.currentStampIcon !== "close" && Engine.settings.currentStampIcon !== "add" && Engine.settings.currentStampIcon !== "radio_button_unchecked" && Engine.settings.currentStampIcon !== "add_circle" && Engine.settings.currentStampIcon !== "star" && Engine.settings.currentStampIcon !== "svg-custom" ? [
            el("div", { class: "stepper" }, [
              el("input", {
                type: "text",
                class: "stepper-input",
                value: Engine.settings.currentStampIcon,
                style: "width: 120px; text-align: left; padding: 0 0.5rem;",
                placeholder: "Material Icon name",
                autocomplete: "off",
                oninput: (e: any) => {
                  Engine.settings.currentStampIcon = e.target.value;
                  if (Engine.settings.selectedStampIndex >= 0) {
                    const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                    stamp.icon = e.target.value;
                    actions.refreshCanvas();
                  }
                }
              })
            ])
          ] : []),

          renderStepper(Engine.settings.stampSize, 8, 144, (val) => {
            Engine.settings.stampSize = val;
            if (Engine.settings.selectedStampIndex >= 0) {
              const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
              if (stamp) {
                stamp.size = val;
                actions.refreshCanvas();
              }
            }
          }, 1),
          el("button", {
            class: "btn-ghost",
            onclick: () => {
              Engine.settings.stampRotation = (Engine.settings.stampRotation + 90) % 360;
              if (Engine.settings.selectedStampIndex >= 0) {
                const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                if (stamp) {
                  stamp.rotation = Engine.settings.stampRotation;
                }
              }
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
          ])
        ])
      ])
    ] : []),
    el("div", { class: "control-group" }, [
      el("label", {}, ["Path"]),
      el("button", { class: "btn-primary", onclick: actions.exportSVG }, [
        el("span", { class: "material-symbols-rounded" }, ["download"]),
        "Save SVG"
      ])
    ])
  ];
}