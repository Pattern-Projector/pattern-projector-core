import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { TraceSettings } from "@/views/trace-engine";
import * as Engine from "@/views/trace-engine";
import { renderToolbar } from "@/components/toolbar";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { showExportModal } from "@/components/export-modal";
import * as CalibrateGrid from "@/components/calibrate-grid";
import { findConnectedPath, offsetPath, parseDistanceToPixels, splitLineAtT } from "./trace-math";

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

/**
 * Orchestrates the rendering of the trace toolbar based on current mode.
 */
export function renderTraceToolbar(mode: "setup" | "trace", isImage: boolean, settings: TraceSettings, actions: TraceActions, onModeToggle: () => void) {
  const applySeamAllowance = () => {
    if (settings.selectedLineIndex >= 0 || settings.selectedPathId) {
      const lineIdx = settings.selectedLineIndex >= 0 ? settings.selectedLineIndex : settings.lines.findIndex(l => l.pathId === settings.selectedPathId);
      if (lineIdx >= 0) {
        const { path, isClosed } = findConnectedPath(settings.lines, lineIdx);
        if (path.length > 0) {
          // Only append unit if distance string is purely numeric or fractions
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
      // Create a temporary flash message or simple alert? Alert is fine.
      window.alert("Please select a line first, or simply click on a line on the canvas to apply the seam allowance.");
    }
  };

  const content = mode === "setup" 
    ? renderTraceSetupMenu(settings, actions, isImage) 
    : renderTraceDrawingMenu(actions, applySeamAllowance);
    
  const globalActions: HTMLElement[] = [
    el("button", { 
      class: "btn-primary", 
      onclick: onModeToggle,
      style: "margin-right: 0.5rem;"
    }, [
      mode === "setup" ? "Trace Pattern" : "Calibrate Pattern"
    ])
  ];
  
  return renderToolbar(content, globalActions);
}

export function renderTraceSetupMenu(settings: TraceSettings, actions: TraceActions, isImage?: boolean) {
  const controls = CalibrateGrid.renderCalibrateControls(settings, actions.refresh, actions.resetCorners, () => {
    Engine.saveSettings();
    actions.refresh();
  }, true);
  controls.unshift(
    el("button", {
      class: "btn-ghost icon-only",
      title: t("Header.rotate90") || "Rotate 90",
      onclick: () => actions.rotate()
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])])
  );
  return controls;
}

export function renderTraceDrawingMenu(actions: TraceActions, applySeamAllowance: () => void) {
  return [
    el("div", { class: "control-group" }, [
      el("label", {}, ["History"]),
      el("div", { style: "display: flex; gap: 0.5rem;" }, [
        el("button", {
          class: `btn-ghost icon-only ${!Engine.canUndo() ? "disabled" : ""}`,
          title: "Undo (⌘Z / Ctrl+Z)",
          disabled: !Engine.canUndo(),
          onclick: () => actions.undo()
        }, [el("span", { class: "material-symbols-rounded" }, ["undo"])]),
        el("button", {
          class: `btn-ghost icon-only ${!Engine.canRedo() ? "disabled" : ""}`,
          title: "Redo (⌘⇧Z / Ctrl+Y)",
          disabled: !Engine.canRedo(),
          onclick: () => actions.redo()
        }, [el("span", { class: "material-symbols-rounded" }, ["redo"])])
      ])
    ]),
    el("div", { class: "control-group" }, [
      el("label", {}, ["Tools"]),
      el("div", { style: "display: flex; gap: 0.5rem;" }, [
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "select" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "select"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Select / Pan Tool" }, ["near_me"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "trace" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "trace"; 
            Engine.settings.isAddingPoint = false; 
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Pen Tool" }, ["edit"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "notch" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "notch"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Notch Tool" }, ["cut"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "grainline" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "grainline"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Grainline Tool" }, ["arrow_forward"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "text" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "text"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Text Tool" }, ["title"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "stamp" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "stamp"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Stamp Tool" }, ["category"])
        ]),
        el("button", { 
          class: `btn-ghost ${Engine.settings.activeTool === "seam_allowance" ? "active" : ""}`, 
          onclick: () => { 
            Engine.settings.activeTool = "seam_allowance"; 
            Engine.settings.isAddingPoint = false;
            Engine.settings.currentTracePoints = [];
            actions.refresh(); 
          } 
        }, [
          el("span", { class: "material-symbols-rounded", title: "Seam Allowance Tool" }, ["border_outer"])
        ]),
        el("button", {
          class: "btn-ghost icon-only",
          title: t("Header.rotate90") || "Rotate 90",
          onclick: () => actions.rotate()
        }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
        el("button", {
          class: "btn-ghost icon-only",
          title: t("Core.fitToScreen") || "Fit to Screen",
          onclick: () => actions.fitToScreen()
        }, [el("span", { class: "material-symbols-rounded" }, ["fit_screen"])])
      ])
    ]),
    ...(Engine.settings.isSelectingFoldLine ? [
      el("div", { class: "control-group", style: "background: color-mix(in srgb, var(--primary) 15%, transparent); padding: 0.25rem 0.5rem; border-radius: var(--radius); border: 1px solid var(--primary);" }, [
        el("label", { style: "color: var(--primary); font-weight: 600;" }, ["Unfold Mode"]),
        el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
          el("span", { style: "font-size: 0.8rem;" }, ["Click a line to mirror about"]),
          el("button", {
            class: "btn-ghost icon-only",
            title: "Cancel",
            onclick: () => {
              Engine.settings.isSelectingFoldLine = false;
              actions.refresh();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["close"])])
        ])
      ])
    ] : []),
    ...(Engine.settings.activeTool === "trace" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Pen Options"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [
          el("button", { 
            class: `btn-ghost icon-only ${Engine.settings.isAddingPoint ? "active" : ""}`,
            title: "Add Point Along Path",
            disabled: Engine.settings.lines.length === 0,
            onclick: () => {
              Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["add_circle"])
          ]),
          el("button", { 
            class: "btn-ghost icon-only",
            title: "Delete Last Point",
            disabled: Engine.settings.currentTracePoints.length === 0 && Engine.settings.lines.length === 0,
            onclick: () => {
              Engine.recordSnapshot();
              Engine.settings.isAddingPoint = false;
              if (Engine.settings.currentTracePoints.length > 1) {
                Engine.settings.currentTracePoints.pop();
                Engine.settings.lines.pop();
                if (Engine.settings.currentTracePoints.length === 1 && Engine.settings.lines.length === 0) {
                  Engine.settings.currentTracePoints = [];
                }
              } else if (Engine.settings.currentTracePoints.length === 1) {
                Engine.settings.currentTracePoints.pop();
              } else if (Engine.settings.lines.length > 0) {
                Engine.settings.lines.pop();
                Engine.settings.currentTracePoints = [];
              }
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["backspace"])
          ]),
          ...(Engine.settings.currentTracePoints.length > 0 ? [
            el("button", { 
              class: "btn-ghost icon-only",
              title: "Finish Path (Enter / Esc)",
              onclick: () => {
                Engine.recordSnapshot();
                Engine.settings.isAddingPoint = false;
                Engine.settings.currentTracePoints = [];
                Engine.settings.currentTracePathId = undefined;
                Engine.saveSettings();
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["done"])
            ]),
            el("button", { 
              class: "btn-ghost icon-only",
              title: "Cancel Trace",
              onclick: () => {
                Engine.recordSnapshot();
                Engine.settings.isAddingPoint = false;
                const pointsToRemove = Engine.settings.currentTracePoints.length - 1;
                for (let i = 0; i < pointsToRemove; i++) {
                  Engine.settings.lines.pop();
                }
                Engine.settings.currentTracePoints = [];
                Engine.saveSettings();
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["close"])
            ])
          ] : [])
        ])
      ])
    ] : []),
    ...(Engine.settings.activeTool === "select" && (Engine.settings.selectedLineIndex >= 0 || Engine.settings.selectedTextIndex >= 0 || Engine.settings.selectedStampIndex >= 0) ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Selection"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [
          ...(Engine.settings.selectedLineIndex >= 0 ? [
            el("button", {
              class: `btn-ghost icon-only ${Engine.settings.isAddingPoint ? "active" : ""}`,
              title: "Add Point to Line",
              onclick: () => {
                Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
                Engine.saveSettings();
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["add_circle"])
            ]),
            el("button", {
              class: "btn-ghost",
              title: "Move Selected Path to a New Piece",
              onclick: () => {
                const pathId = Engine.settings.selectedPathId || (Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex]?.pathId : null);
                Engine.movePathToPiece(pathId, "new");
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded", style: "font-size: 16px; margin-right: 4px;" }, ["drive_file_move"]),
              "Move to New Piece"
            ]),
            ...(Engine.settings.pieces.length > 1 ? [
              renderDropdown(
                [
                  { label: "Move to Piece...", value: "" },
                  ...Engine.settings.pieces
                    .filter((p) => p.id !== Engine.settings.activePieceId)
                    .map((p) => ({ label: p.name, value: p.id }))
                ],
                "",
                (val: string) => {
                  if (val) {
                    const pathId = Engine.settings.selectedPathId || (Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex]?.pathId : null);
                    Engine.movePathToPiece(pathId, val);
                    actions.refresh();
                  }
                }
              )
            ] : [])
          ] : []),
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.recordSnapshot();
              Engine.settings.currentTracePoints = [];
              if (Engine.settings.selectedLineIndex >= 0 || Engine.settings.selectedPathId) {
                const pathId = Engine.settings.selectedPathId || (Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex]?.pathId : null);
                if (pathId) {
                  Engine.settings.lines = Engine.settings.lines.filter(l => l.pathId !== pathId);
                } else if (Engine.settings.selectedLineIndex >= 0) {
                  Engine.settings.lines.splice(Engine.settings.selectedLineIndex, 1);
                }
                Engine.settings.selectedLineIndex = -1;
                Engine.settings.selectedPathId = null;
              } else if (Engine.settings.selectedTextIndex >= 0) {
                const idx = Engine.settings.selectedTextIndex;
                Engine.settings.texts.splice(idx, 1);
                Engine.settings.selectedTextIndex = Engine.settings.texts.length > 0 ? Math.max(0, idx - 1) : -1;
              } else if (Engine.settings.selectedStampIndex >= 0) {
                const idx = Engine.settings.selectedStampIndex;
                Engine.settings.stamps.splice(idx, 1);
                Engine.settings.selectedStampIndex = Engine.settings.stamps.length > 0 ? Math.max(0, idx - 1) : -1;
              }
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["delete"])
          ])
        ])
      ])
    ] : []),
    ...(Engine.settings.activeTool === "seam_allowance" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Seam Allowance"]),
        el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
          el("div", { class: "stepper" }, [
            el("input", { 
              type: "text", 
              class: "stepper-input",
              value: Engine.settings.seamAllowanceDistance,
              style: "width: 60px; text-align: center; padding: 0 0.5rem;",
              autocomplete: "off",
              onchange: (e: any) => { 
                Engine.settings.seamAllowanceDistance = e.target.value; 
                applySeamAllowance();
                Engine.saveSettings();
                actions.refresh();
              },
              onkeydown: (e: KeyboardEvent) => {
                if (e.key === "Enter") {
                  Engine.settings.seamAllowanceDistance = (e.target as HTMLInputElement).value;
                  applySeamAllowance();
                  Engine.saveSettings();
                  actions.refresh();
                }
              }
            })
          ]),
          renderDropdown(
            [
              { label: "in", value: "in" },
              { label: "cm", value: "cm" }
            ],
            Engine.settings.seamAllowanceUnit || "in",
            (val: string) => {
              Engine.settings.seamAllowanceUnit = val as "in" | "cm";
              applySeamAllowance();
              Engine.saveSettings();
              actions.refresh();
            }
          )
        ])
      ])
    ] : []),
    ...(Engine.settings.activeTool === "notch" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Notches"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [1, 2, 3].map(n => 
          el("button", {
            class: `btn-ghost ${Engine.settings.notchType === n ? "active" : ""}`,
            onclick: () => { 
              Engine.settings.notchType = n as 1 | 2 | 3; 
              Engine.saveSettings();
              actions.refresh(); 
            }
          }, [`${n}`])
        ))
      ])
    ] : []),
    ...(Engine.settings.activeTool === "grainline" ? [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Grainline"]),
        el("div", { style: "display: flex; gap: 0.5rem; align-items: center;" }, [
          el("div", { class: "stepper" }, [
            el("input", {
              type: "text",
              class: "stepper-input",
              value: (Engine.settings.selectedLineIndex >= 0 && Engine.settings.lines[Engine.settings.selectedLineIndex]?.isGrainline)
                ? (Engine.settings.lines[Engine.settings.selectedLineIndex].grainlineLabel || "GRAINLINE")
                : "GRAINLINE",
              style: "width: 110px; text-align: left; padding: 0 0.5rem;",
              placeholder: "Label",
              autocomplete: "off",
              oninput: (e: any) => {
                if (Engine.settings.selectedLineIndex >= 0) {
                  const selected = Engine.settings.lines[Engine.settings.selectedLineIndex];
                  if (selected && selected.isGrainline) {
                    selected.grainlineLabel = e.target.value;
                    actions.refreshCanvas();
                  }
                }
                Engine.saveSettings();
              },
            }),
          ]),
          { val: "start", label: "Start" },
          { val: "end", label: "End" },
          { val: "both", label: "Both" }
        ].map(opt => 
          typeof opt === "object" && "val" in opt ? el("button", {
            class: `btn-ghost ${Engine.settings.grainlineArrows === opt.val ? "active" : ""}`,
            onclick: () => { 
              Engine.settings.grainlineArrows = opt.val as "start"|"end"|"both";
              if (Engine.settings.selectedLineIndex >= 0) {
                const selected = Engine.settings.lines[Engine.settings.selectedLineIndex];
                if (selected && selected.isGrainline) {
                  selected.grainlineArrows = opt.val as "start"|"end"|"both";
                }
              }
              Engine.saveSettings();
              actions.refresh(); 
            }
          }, [opt.label]) : opt as any
        )),
        el("button", {
          class: "btn-ghost",
          title: "Align Piece to Grainline",
          onclick: () => {
            if (Engine.settings.activePieceId) {
              Engine.alignPieceToGrainline(Engine.settings.activePieceId);
              actions.refresh();
            }
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["straighten"]), "Align"]),
        ...(Engine.settings.selectedLineIndex >= 0 && Engine.settings.lines[Engine.settings.selectedLineIndex]?.isGrainline ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.recordSnapshot();
              const idx = Engine.settings.selectedLineIndex;
              Engine.settings.lines.splice(idx, 1);
              Engine.settings.selectedLineIndex = -1;
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["delete"])
          ])
        ] : [])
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
                Engine.saveSettings();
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
            Engine.saveSettings();
          }, 1),
          el("button", {
            class: "btn-ghost",
            onclick: () => {
              Engine.recordSnapshot();
              Engine.settings.textRotation = (Engine.settings.textRotation + 90) % 360;
              if (Engine.settings.selectedTextIndex >= 0) {
                const selected = Engine.settings.texts[Engine.settings.selectedTextIndex];
                if (selected) {
                  selected.rotation = Engine.settings.textRotation;
                }
              }
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
          ]),
          ...(Engine.settings.selectedTextIndex >= 0 ? [
            el("button", {
              class: "btn-ghost danger icon-only",
              title: "Delete Selected",
              onclick: () => {
                Engine.recordSnapshot();
                const idx = Engine.settings.selectedTextIndex;
                Engine.settings.texts.splice(idx, 1);
                Engine.settings.selectedTextIndex = -1;
                Engine.saveSettings();
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["delete"])
            ])
          ] : [])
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
                    Engine.recordSnapshot();
                    Engine.settings.currentStampIcon = "svg-custom";
                    Engine.settings.importedSvgData = e3.target.result;
                    if (Engine.settings.selectedStampIndex >= 0) {
                      const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                      stamp.icon = "svg-custom";
                      stamp.svgData = e3.target.result;
                    }
                    Engine.saveSettings();
                    actions.refresh();
                  };
                  reader.readAsText(file);
                }
              };
              input.click();
            } else {
              Engine.recordSnapshot();
              Engine.settings.currentStampIcon = val === "custom_material" ? "" : val;
              if (Engine.settings.selectedStampIndex >= 0) {
                const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                stamp.icon = Engine.settings.currentStampIcon;
              }
              Engine.saveSettings();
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
                  Engine.saveSettings();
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
            Engine.saveSettings();
          }, 1),
          el("button", {
            class: "btn-ghost",
            onclick: () => {
              Engine.recordSnapshot();
              Engine.settings.stampRotation = (Engine.settings.stampRotation + 90) % 360;
              if (Engine.settings.selectedStampIndex >= 0) {
                const stamp = Engine.settings.stamps[Engine.settings.selectedStampIndex];
                if (stamp) {
                  stamp.rotation = Engine.settings.stampRotation;
                }
              }
              Engine.saveSettings();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
          ]),
          ...(Engine.settings.selectedStampIndex >= 0 ? [
            el("button", {
              class: "btn-ghost danger icon-only",
              title: "Delete Selected",
              onclick: () => {
                Engine.recordSnapshot();
                const idx = Engine.settings.selectedStampIndex;
                Engine.settings.stamps.splice(idx, 1);
                Engine.settings.selectedStampIndex = -1;
                Engine.saveSettings();
                actions.refresh();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["delete"])
            ])
          ] : [])
        ])
      ])
    ] : []),
    el("div", { class: "control-group" }, [
      el("label", {}, ["Path"]),
      el("button", { 
        class: "btn-primary", 
        onclick: () => showExportModal({
          formats: ["pdf", "svg"],
          defaultFormat: "svg",
          defaultNameSuffix: "-traced",
          onExport: (format, fileName, extraData) => actions.export(format, fileName, extraData.loadAfterExport)
        }) 
      }, [
        el("span", { class: "material-symbols-rounded" }, ["download"]),
        "Save"
      ])
    ])
  ];
}