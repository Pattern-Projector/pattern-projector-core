import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/edit/engine";
import type { AlterWizardMode } from "@/views/edit/alter-panel";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";

export interface EditToolbarActions {
  onToolChange: (tool: Engine.EditSettings["activeTool"]) => void;
  onOpenAlter: (mode: AlterWizardMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onFitToScreen: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onRotate: () => void;
  onRefresh: () => void;
  onRefreshCanvas: () => void;
}

export function renderEditToolbar(actions: EditToolbarActions): { mainToolbar: HTMLElement, subToolbar: HTMLElement | null } {
  const wrapper = el("div", {
    class: "edit-toolbar-wrapper",
    style: "display: flex; flex-direction: column; width: 100%;",
  });

  const container = el("div", {
    class: "edit-top-toolbar",
    style: "display: flex; justify-content: center; gap: 0.5rem; align-items: center; padding: 4px 8px; border-bottom: 1px solid var(--border-color); width: 100%;",
  });

  // Tools
  const toolsGroup = el("div", {
    class: "edit-tools-group",
    style: "display: flex; gap: 4px; border-right: 1px solid var(--border-color); padding-right: 0.5rem; align-items: center;",
  });

  const drawTools: Array<{ id: Engine.EditSettings["activeTool"]; icon: string; title: string }> = [
    { id: "select", icon: "near_me", title: "Select Tool (V)" },
    { id: "trace", icon: "edit", title: "Pen / Trace Tool (P)" },
    { id: "notch", icon: "content_cut", title: "Notch Tool" },
    { id: "grainline", icon: "straighten", title: "Grainline Tool" },
    { id: "text", icon: "text_fields", title: "Text Label" },
    { id: "stamp", icon: "bookmark", title: "Stamp" },
    { id: "seam_allowance", icon: "border_outer", title: "Seam Allowance" },
  ];

  drawTools.forEach((tool) => {
    toolsGroup.appendChild(
      el("button", {
        class: `btn-ghost icon-only ${Engine.settings.activeTool === tool.id ? "active" : ""}`,
        title: tool.title,
        onclick: () => {
          Engine.settings.activeTool = tool.id;
          Engine.settings.isAddingPoint = false;
          Engine.settings.currentTracePoints = [];
          actions.onToolChange(tool.id);
        },
      }, [el("span", { class: "material-symbols-rounded" }, [tool.icon])])
    );
  });

  // Layout mode tools
  const layoutButtons = [
    el("button", {
      class: "btn-ghost icon-only",
      title: "Flip Horizontal",
      onclick: actions.onFlipH,
    }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Flip Vertical",
      onclick: actions.onFlipV,
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg)" }, ["flip"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Rotate 90°",
      onclick: actions.onRotate,
    }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
  ];
  layoutButtons.forEach((btn) => toolsGroup.appendChild(btn));
  container.appendChild(toolsGroup);

  // Alter Utilities Group
  const utilitiesGroup = el("div", {
    class: "edit-utilities-group",
    style: "display: flex; gap: 4px; border-right: 1px solid var(--border-color); padding-right: 0.5rem; align-items: center;",
  }, [
    el("button", {
      class: "btn-ghost icon-only",
      title: "Slash & Spread Utility",
      onclick: () => actions.onOpenAlter("slash_spread"),
    }, [el("span", { class: "material-symbols-rounded" }, ["call_split"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Join Groups Utility",
      onclick: () => actions.onOpenAlter("join"),
    }, [el("span", { class: "material-symbols-rounded" }, ["join"])]),
  ]);
  container.appendChild(utilitiesGroup);

  // Undo / Redo / Fit Screen
  const actionsGroup = el("div", {
    class: "edit-actions-group",
    style: "display: flex; gap: 4px; align-items: center;",
  }, [
    el("button", {
      class: `btn-ghost icon-only ${!Engine.canUndo() ? "disabled" : ""}`,
      title: "Undo (⌘Z / Ctrl+Z)",
      disabled: !Engine.canUndo(),
      onclick: actions.onUndo,
    }, [el("span", { class: "material-symbols-rounded" }, ["undo"])]),
    el("button", {
      class: `btn-ghost icon-only ${!Engine.canRedo() ? "disabled" : ""}`,
      title: "Redo (⌘⇧Z / Ctrl+Y)",
      disabled: !Engine.canRedo(),
      onclick: actions.onRedo,
    }, [el("span", { class: "material-symbols-rounded" }, ["redo"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Fit to Screen",
      onclick: actions.onFitToScreen,
    }, [el("span", { class: "material-symbols-rounded" }, ["fit_screen"])]),
  ]);
  container.appendChild(actionsGroup);

  wrapper.appendChild(container);

  // Subtoolbar
  const subtoolbarItems: HTMLElement[] = [];
  const activeGroup = Engine.settings.groups.find(g => g.id === Engine.settings.activeGroupId);
  
  if (Engine.settings.isSelectingFoldLine) {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "background: color-mix(in srgb, var(--primary) 15%, transparent); padding: 0.25rem 0.5rem; border-radius: var(--radius); border: 1px solid var(--primary); display: flex; gap: 0.5rem; align-items: center;" }, [
        el("span", { style: "font-size: 0.8rem;" }, ["Click a line to mirror about"]),
        el("button", {
          class: "btn-ghost icon-only",
          title: "Cancel",
          onclick: () => {
            Engine.settings.isSelectingFoldLine = false;
            actions.onRefresh();
            actions.onRefreshCanvas();
}
        }, [el("span", { class: "material-symbols-rounded" }, ["close"])])
      ])
    );
  }

  if (Engine.settings.activeTool === "trace") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [
        el("button", { 
          class: `btn-ghost icon-only ${Engine.settings.isAddingPoint ? "active" : ""}`,
          title: "Add Point Along Path",
          disabled: !activeGroup || activeGroup.lines.length === 0,
          onclick: () => {
            Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
}
        }, [
          el("span", { class: "material-symbols-rounded" }, ["add_circle"])
        ]),
        el("button", { 
          class: "btn-ghost icon-only",
          title: "Delete Last Point",
          disabled: Engine.settings.currentTracePoints.length === 0 && (!activeGroup || activeGroup.lines.length === 0),
          onclick: () => {
            Engine.pushHistory();
            Engine.settings.isAddingPoint = false;
            if (Engine.settings.currentTracePoints.length > 1) {
              Engine.settings.currentTracePoints.pop();
              if (activeGroup) activeGroup.lines.pop();
              if (Engine.settings.currentTracePoints.length === 1 && (!activeGroup || activeGroup.lines.length === 0)) {
                Engine.settings.currentTracePoints = [];
              }
            } else if (Engine.settings.currentTracePoints.length === 1) {
              Engine.settings.currentTracePoints.pop();
            } else if (activeGroup && activeGroup.lines.length > 0) {
              activeGroup.lines.pop();
              Engine.settings.currentTracePoints = [];
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
}
        }, [
          el("span", { class: "material-symbols-rounded" }, ["backspace"])
        ]),
        ...(Engine.settings.currentTracePoints.length > 0 ? [
          el("button", { 
            class: "btn-ghost icon-only",
            title: "Finish Path (Enter / Esc)",
            onclick: () => {
              Engine.pushHistory();
              Engine.settings.isAddingPoint = false;
              Engine.settings.currentTracePoints = [];
              Engine.settings.currentTracePathId = undefined;
              Engine.saveSettings();
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }, [
            el("span", { class: "material-symbols-rounded" }, ["done"])
          ]),
          el("button", { 
            class: "btn-ghost icon-only",
            title: "Cancel Trace",
            onclick: () => {
              Engine.pushHistory();
              Engine.settings.isAddingPoint = false;
              const pointsToRemove = Engine.settings.currentTracePoints.length - 1;
              if (activeGroup) {
                for (let i = 0; i < pointsToRemove; i++) {
                  activeGroup.lines.pop();
                }
              }
              Engine.settings.currentTracePoints = [];
              Engine.saveSettings();
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }, [
            el("span", { class: "material-symbols-rounded" }, ["close"])
          ])
        ] : [])
      ])
    );
  }

  if (Engine.settings.activeTool === "select") {
    const hasSelection = Engine.settings.selectedLineIndex >= 0 || (Engine.settings.selectedLineIndices && Engine.settings.selectedLineIndices.length > 0) || (Engine.settings.selectedPathIds && Engine.settings.selectedPathIds.length > 0) || Engine.settings.selectedTextIndex >= 0 || Engine.settings.selectedStampIndex >= 0 || Engine.settings.selectedNotchIndex >= 0;
    const hasLineSelection = Engine.settings.selectedLineIndex >= 0 || (Engine.settings.selectedLineIndices && Engine.settings.selectedLineIndices.length > 0) || (Engine.settings.selectedPathIds && Engine.settings.selectedPathIds.length > 0);

    // Target toggle
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; border-right: 1px solid var(--border-color); padding-right: 8px;" }, [
        el("button", {
          class: `btn-ghost ${Engine.settings.selectTarget === "path" ? "active" : ""}`,
          title: "Select Entire Paths",
          onclick: () => {
            Engine.settings.selectTarget = "path";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["all_out"])]),
        el("button", {
          class: `btn-ghost ${Engine.settings.selectTarget === "segment" ? "active" : ""}`,
          title: "Select Individual Segments",
          onclick: () => {
            Engine.settings.selectTarget = "segment";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["timeline"])])
      ])
    );

    // Tool toggle
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; border-right: 1px solid var(--border-color); padding-right: 8px;" }, [
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.selectTool === "pointer" ? "active" : ""}`,
          title: "Pointer Click/Drag",
          onclick: () => {
            Engine.settings.selectTool = "pointer";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["arrow_selector_tool"])]),
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.selectTool === "lasso" ? "active" : ""}`,
          title: "Lasso Select",
          onclick: () => {
            Engine.settings.selectTool = "lasso";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["gesture"])]),
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.selectTool === "box" ? "active" : ""}`,
          title: "Box Select",
          onclick: () => {
            Engine.settings.selectTool = "box";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["highlight_alt"])])
      ])
    );

    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.isAddingPoint ? "active" : ""}`,
          title: "Add Point to Line",
          disabled: !hasLineSelection,
          onclick: () => {
            if (!hasLineSelection) return;
            Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["add_circle"])
        ]),
        (() => {
          const dd = renderDropdown(
            [
              { label: "New Group", value: "new" },
              ...Engine.settings.groups
                .filter((p) => p.id !== Engine.settings.activeGroupId)
                .map((p) => ({ label: p.name, value: p.id }))
            ],
            "Move to...",
            (val: string) => {
              if (val && val !== "Move to...") {
                Engine.moveSelectionToGroup(val);
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            }
          );
          if (!hasLineSelection) {
            dd.style.opacity = "0.5";
            dd.style.pointerEvents = "none";
          }
          return dd;
        })(),
        el("button", {
          class: "btn-ghost danger icon-only",
          title: "Delete Selected",
          disabled: !hasSelection,
          onclick: () => {
            if (!hasSelection) return;
            Engine.pushHistory();
            Engine.settings.currentTracePoints = [];
            if (activeGroup) {
              if (Engine.settings.selectedLineIndex >= 0 && Engine.settings.selectedNotchIndex >= 0) {
                const line = activeGroup.lines[Engine.settings.selectedLineIndex];
                if (line && line.notches) {
                  line.notches.splice(Engine.settings.selectedNotchIndex, 1);
                }
                Engine.settings.selectedNotchIndex = -1;
              } else if (Engine.settings.selectedPathIds && Engine.settings.selectedPathIds.length > 0) {
                activeGroup.lines = activeGroup.lines.filter(l => !l.pathId || !Engine.settings.selectedPathIds!.includes(l.pathId));
                Engine.settings.selectedLineIndex = -1;
                Engine.settings.selectedPathId = null;
                Engine.settings.selectedPathIds = [];
              } else if (Engine.settings.selectedPathId) {
                const pathId = Engine.settings.selectedPathId;
                activeGroup.lines = activeGroup.lines.filter(l => l.pathId !== pathId);
                Engine.settings.selectedLineIndex = -1;
                Engine.settings.selectedPathId = null;
                Engine.settings.selectedPathIds = [];
              } else if (Engine.settings.selectedLineIndices && Engine.settings.selectedLineIndices.length > 0) {
                const sortedIndices = [...Engine.settings.selectedLineIndices].sort((a, b) => b - a);
                for (const idx of sortedIndices) {
                  if (idx >= 0 && idx < activeGroup.lines.length) {
                    activeGroup.lines.splice(idx, 1);
                  }
                }
                Engine.settings.selectedLineIndex = -1;
                Engine.settings.selectedPathId = null;
                Engine.settings.selectedLineIndices = [];
              } else if (Engine.settings.selectedLineIndex >= 0) {
                activeGroup.lines.splice(Engine.settings.selectedLineIndex, 1);
                Engine.settings.selectedLineIndex = -1;
                Engine.settings.selectedPathId = null;
              } else if (Engine.settings.selectedTextIndex >= 0) {
                const idx = Engine.settings.selectedTextIndex;
                activeGroup.texts.splice(idx, 1);
                Engine.settings.selectedTextIndex = -1;
              } else if (Engine.settings.selectedStampIndex >= 0) {
                const idx = Engine.settings.selectedStampIndex;
                activeGroup.stamps.splice(idx, 1);
                Engine.settings.selectedStampIndex = -1;
              }
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["delete"])
        ])
      ])
    );
  }


  if (Engine.settings.activeTool === "seam_allowance") {
    if (Engine.settings.previewSeamAllowancePathId) {
      // Interactive Mode
      const isSegmentSelected = Engine.settings.selectedLineIndex >= 0;
      let displayValue = Engine.settings.seamAllowanceDistance;
      if (isSegmentSelected && Engine.settings.previewSeamAllowanceDistances) {
        const segVal = Engine.settings.previewSeamAllowanceDistances[Engine.settings.selectedLineIndex];
        if (segVal !== undefined) {
          displayValue = String(segVal);
        }
      }

      subtoolbarItems.push(
        el("div", { class: "toolbar-group", style: "border: 1px solid var(--primary); padding: 0.25rem 0.5rem; background: color-mix(in srgb, var(--primary) 10%, transparent); display: flex; align-items: center; gap: 0.5rem;" }, [
          el("span", { style: "font-size: 0.85rem; font-weight: 500;" }, [isSegmentSelected ? "Segment:" : "All sides:"]),
          el("div", { class: "stepper" }, [
            el("input", { 
              type: "text", 
              class: "stepper-input",
              value: displayValue,
              style: "width: 60px; text-align: center; padding: 0 0.5rem;",
              autocomplete: "off",
              onchange: (e: any) => { 
                const val = e.target.value;
                if (isSegmentSelected) {
                  Engine.settings.previewSeamAllowanceDistances[Engine.settings.selectedLineIndex] = parseFloat(val);
                } else {
                  Engine.settings.seamAllowanceDistance = val; 
                  // Clear overrides if they change the main? No, just keep them.
                }
                Engine.saveSettings();
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            })
          ]),
          !isSegmentSelected ? renderDropdown(
            [
              { label: "in", value: "in" },
              { label: "cm", value: "cm" }
            ],
            Engine.settings.seamAllowanceUnit || "in",
            (val: string) => {
              Engine.settings.seamAllowanceUnit = val as "in" | "cm";
              Engine.saveSettings();
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          ) : el("span", { style: "font-size: 0.85rem; color: var(--text-muted);" }, ["px"]),
          el("div", { class: "divider", style: "height: 24px; margin: 0 4px;" }, []),
          el("button", {
            class: "btn-primary",
            style: "padding: 0 1rem;",
            onclick: () => {
              // Apply
              Promise.all([import("@/lib/math/geometry"), import("@/lib/math/intersection")]).then(([{ offsetPath, parseDistanceToPixels }, { findConnectedPath }]) => {
                const group = Engine.settings.groups.find(g => g.id === Engine.settings.activeGroupId);
                if (!group) return;
                
                const previewId = Engine.settings.previewSeamAllowancePathId;
                let pathLines = [];
                let firstIdx = -1;
                if (previewId.startsWith("line-")) {
                  firstIdx = parseInt(previewId.replace("line-", ""), 10);
                  if (firstIdx >= 0 && group.lines[firstIdx]) {
                    pathLines = findConnectedPath(group.lines, firstIdx).path;
                  }
                } else {
                  pathLines = group.lines.filter(l => l.pathId === previewId);
                  if (pathLines.length > 0) firstIdx = group.lines.indexOf(pathLines[0]);
                }
                
                if (pathLines.length > 0) {
                  const distances = pathLines.map((l) => {
                    const originalIndex = group.lines.indexOf(l);
                    if (Engine.settings.previewSeamAllowanceDistances && Engine.settings.previewSeamAllowanceDistances[originalIndex] !== undefined) {
                      return Engine.settings.previewSeamAllowanceDistances[originalIndex];
                    }
                    let distStr = Engine.settings.seamAllowanceDistance.trim();
                    if (!/[a-zA-Z]$/.test(distStr)) {
                      distStr += Engine.settings.seamAllowanceUnit;
                    }
                    return parseDistanceToPixels(distStr, Engine.settings as any);
                  });
                  
                  const isClosed = pathLines.length > 2 &&
                    Math.hypot(pathLines[0].x1 - pathLines[pathLines.length - 1].x2,
                               pathLines[0].y1 - pathLines[pathLines.length - 1].y2) < 1e-4;
                  
                  const newLines = offsetPath(pathLines, distances, isClosed);
                  const newPathId = Engine.generatePathId();
                  newLines.forEach(l => { l.pathId = newPathId; l.isSeamAllowance = true; });
                  
                  Engine.pushHistory();
                  group.lines.push(...newLines);
                  
                  Engine.settings.previewSeamAllowancePathId = null;
                  Engine.settings.previewSeamAllowanceDistances = {};
                  Engine.settings.selectedLineIndex = -1;
                  Engine.saveSettings();
                  actions.onRefresh();
                  actions.onRefreshCanvas();
                }
              });
            }
          }, ["Apply"]),
          el("button", {
            class: "btn-ghost",
            onclick: () => {
              Engine.settings.previewSeamAllowancePathId = null;
              Engine.settings.previewSeamAllowanceDistances = {};
              Engine.settings.selectedLineIndex = -1;
              Engine.saveSettings();
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, ["Cancel"])
        ])
      );
    } else {
      subtoolbarItems.push(
        el("div", { class: "toolbar-group" }, [
          el("span", { style: "font-size: 0.85rem; padding-left: 0.5rem;" }, ["Click a path to add seam allowance"]),
          el("div", { class: "divider", style: "height: 24px; margin: 0 4px;" }, []),
          el("div", { class: "stepper" }, [
            el("input", { 
              type: "text", 
              class: "stepper-input",
              title: "Default Distance",
              value: Engine.settings.seamAllowanceDistance,
              style: "width: 60px; text-align: center; padding: 0 0.5rem;",
              autocomplete: "off",
              onchange: (e: any) => { 
                Engine.settings.seamAllowanceDistance = e.target.value; 
                Engine.saveSettings();
                actions.onRefresh();
                actions.onRefreshCanvas();
              },
              onkeydown: (e: KeyboardEvent) => {
                if (e.key === "Enter") {
                  Engine.settings.seamAllowanceDistance = (e.target as HTMLInputElement).value;
                  Engine.saveSettings();
                  actions.onRefresh();
                  actions.onRefreshCanvas();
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
              Engine.saveSettings();
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          )
        ])
      );
    }
  }

  if (Engine.settings.activeTool === "notch") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [1, 2, 3].map(n => 
        el("button", {
          class: `btn-ghost ${Engine.settings.notchType === n ? "active" : ""}`,
          onclick: () => { 
            Engine.settings.notchType = n as 1 | 2 | 3; 
            Engine.saveSettings();
            actions.onRefresh(); 
          }
        }, [`${n}`])
      ))
    );
  }

  if (Engine.settings.activeTool === "grainline") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [
        el("div", { class: "stepper" }, [
          el("input", {
            type: "text",
            class: "stepper-input",
            value: (activeGroup && Engine.settings.selectedLineIndex >= 0 && activeGroup.lines[Engine.settings.selectedLineIndex]?.isGrainline)
              ? (activeGroup.lines[Engine.settings.selectedLineIndex].grainlineLabel || "GRAINLINE")
              : "GRAINLINE",
            style: "width: 110px; text-align: left; padding: 0 0.5rem;",
            placeholder: "Label",
            autocomplete: "off",
            oninput: (e: any) => {
              if (activeGroup && Engine.settings.selectedLineIndex >= 0) {
                const selected = activeGroup.lines[Engine.settings.selectedLineIndex];
                if (selected && selected.isGrainline) {
                  selected.grainlineLabel = e.target.value;
                  actions.onRefreshCanvas();
}
              }
              Engine.saveSettings();
            },
          }),
        ]),
        ...([
          { val: "start", label: "Start" },
          { val: "end", label: "End" },
          { val: "both", label: "Both" }
        ].map(opt => 
          el("button", {
            class: `btn-ghost ${Engine.settings.grainlineArrows === opt.val ? "active" : ""}`,
            onclick: () => { 
              Engine.settings.grainlineArrows = opt.val as "start"|"end"|"both";
              if (activeGroup && Engine.settings.selectedLineIndex >= 0) {
                const selected = activeGroup.lines[Engine.settings.selectedLineIndex];
                if (selected && selected.isGrainline) {
                  selected.grainlineArrows = opt.val as "start"|"end"|"both";
                }
              }
              Engine.saveSettings();
              actions.onRefresh(); 
            }
          }, [opt.label])
        )),
        el("button", {
          class: "btn-ghost",
          title: "Align Group to Grainline",
          onclick: () => {
            if (Engine.settings.activeGroupId) {
              Engine.alignGroupToGrainline(Engine.settings.activeGroupId);
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["straighten"]), "Align"]),
        ...(activeGroup && Engine.settings.selectedLineIndex >= 0 && activeGroup.lines[Engine.settings.selectedLineIndex]?.isGrainline ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.pushHistory();
              const idx = Engine.settings.selectedLineIndex;
              activeGroup.lines.splice(idx, 1);
              Engine.settings.selectedLineIndex = -1;
              Engine.saveSettings();
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }, [
            el("span", { class: "material-symbols-rounded" }, ["delete"])
          ])
        ] : [])
      ])
    );
  }

  if (Engine.settings.activeTool === "text") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [
        el("div", { class: "stepper" }, [
          el("input", { 
            type: "text", 
            class: "stepper-input",
            value: Engine.settings.currentText,
            style: "width: 120px; text-align: left; padding: 0 0.5rem;",
            autocomplete: "off",
            oninput: (e: any) => { 
              Engine.settings.currentText = e.target.value; 
              if (activeGroup && Engine.settings.selectedTextIndex >= 0) {
                const selected = activeGroup.texts[Engine.settings.selectedTextIndex];
                if (selected) {
                  selected.text = e.target.value;
                  actions.onRefreshCanvas();
}
              }
              Engine.saveSettings();
            }
          })
        ]),
        renderStepper(Engine.settings.textFontSize, 8, 144, (val) => {
          Engine.settings.textFontSize = val;
          if (activeGroup && Engine.settings.selectedTextIndex >= 0) {
            const selected = activeGroup.texts[Engine.settings.selectedTextIndex];
            if (selected) {
              selected.fontSize = val;
              actions.onRefreshCanvas();
}
          }
          Engine.saveSettings();
        }, 1),
        el("button", {
          class: "btn-ghost",
          onclick: () => {
            Engine.pushHistory();
            Engine.settings.textRotation = (Engine.settings.textRotation + 90) % 360;
            if (activeGroup && Engine.settings.selectedTextIndex >= 0) {
              const selected = activeGroup.texts[Engine.settings.selectedTextIndex];
              if (selected) {
                selected.rotation = Engine.settings.textRotation;
              }
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
}
        }, [
          el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
        ]),
        ...(activeGroup && Engine.settings.selectedTextIndex >= 0 ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.pushHistory();
              const idx = Engine.settings.selectedTextIndex;
              activeGroup.texts.splice(idx, 1);
              Engine.settings.selectedTextIndex = -1;
              Engine.saveSettings();
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }, [
            el("span", { class: "material-symbols-rounded" }, ["delete"])
          ])
        ] : [])
      ])
    );
  }

  if (Engine.settings.activeTool === "stamp") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 8px; align-items: center; padding: 4px 8px;" }, [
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
                  Engine.pushHistory();
                  Engine.settings.currentStampIcon = "svg-custom";
                  Engine.settings.importedSvgData = e3.target.result;
                  if (activeGroup && Engine.settings.selectedStampIndex >= 0) {
                    const stamp = activeGroup.stamps[Engine.settings.selectedStampIndex];
                    if (stamp) {
                      stamp.icon = "svg-custom";
                      stamp.svgData = e3.target.result;
                    }
                  }
                  Engine.saveSettings();
                  actions.onRefresh();
            actions.onRefreshCanvas();
};
                reader.readAsText(file);
              }
            };
            input.click();
          } else {
            Engine.pushHistory();
            Engine.settings.currentStampIcon = val === "custom_material" ? "" : val;
            if (activeGroup && Engine.settings.selectedStampIndex >= 0) {
              const stamp = activeGroup.stamps[Engine.settings.selectedStampIndex];
              if (stamp) {
                stamp.icon = Engine.settings.currentStampIcon;
              }
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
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
                if (activeGroup && Engine.settings.selectedStampIndex >= 0) {
                  const stamp = activeGroup.stamps[Engine.settings.selectedStampIndex];
                  if (stamp) {
                    stamp.icon = e.target.value;
                    actions.onRefreshCanvas();
}
                }
                Engine.saveSettings();
              }
            })
          ])
        ] : []),

        renderStepper(Engine.settings.stampSize, 8, 144, (val) => {
          Engine.settings.stampSize = val;
          if (activeGroup && Engine.settings.selectedStampIndex >= 0) {
            const stamp = activeGroup.stamps[Engine.settings.selectedStampIndex];
            if (stamp) {
              stamp.size = val;
              actions.onRefreshCanvas();
}
          }
          Engine.saveSettings();
        }, 1),
        el("button", {
          class: "btn-ghost",
          onclick: () => {
            Engine.pushHistory();
            Engine.settings.stampRotation = (Engine.settings.stampRotation + 90) % 360;
            if (activeGroup && Engine.settings.selectedStampIndex >= 0) {
              const stamp = activeGroup.stamps[Engine.settings.selectedStampIndex];
              if (stamp) {
                stamp.rotation = Engine.settings.stampRotation;
              }
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
}
        }, [
          el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
        ]),
        ...(activeGroup && Engine.settings.selectedStampIndex >= 0 ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.pushHistory();
              const idx = Engine.settings.selectedStampIndex;
              activeGroup.stamps.splice(idx, 1);
              Engine.settings.selectedStampIndex = -1;
              Engine.saveSettings();
              actions.onRefresh();
            actions.onRefreshCanvas();
}
          }, [
            el("span", { class: "material-symbols-rounded" }, ["delete"])
          ])
        ] : [])
      ])
    );
  }

  let subToolbar: HTMLElement | null = null;
  if (subtoolbarItems.length > 0) {
    subToolbar = el("div", {
      class: "edit-sub-toolbar",
      style: "display: flex; justify-content: center; gap: 0.5rem; align-items: center; padding: 4px 8px; background: var(--bg-subpanel); overflow-x: auto; border-bottom: 1px solid var(--border-color); width: 100%;",
    }, subtoolbarItems);
  }

  return { mainToolbar: wrapper, subToolbar };
}
