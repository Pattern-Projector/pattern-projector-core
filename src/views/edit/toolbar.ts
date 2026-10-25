import { state } from "@/state";
import { el, showToast } from "@/lib/dom";
import { t } from "@/lib/i18n";
import * as Engine from "@/views/edit/engine";
import { renderDropdown } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { createScrollFade } from "@/components/toolbar/scroll-fade";
import "@/components/toolbar/index.css";

export interface EditToolbarActions {
  onToolChange: (tool: Engine.EditSettings["activeTool"]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onFitToScreen: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onRotate: () => void;
  onRefresh: () => void;
  onRefreshCanvas: () => void;
  onExport: () => void;
  onSave?: () => void;
}

export function renderEditToolbar(actions: EditToolbarActions): { headerToolbar: HTMLElement, subToolbar: HTMLElement | null } {
  const container = el("div", {
    class: "rail-toolbar edit-header-toolbar",
    style: "display: flex; justify-content: center; gap: 0.5rem; align-items: center; width: 100%;",
  });

  // Tools
  const toolsGroup = el("div", {
    class: "edit-tools-group",
    style: "display: flex; flex-direction: column; gap: 4px; border-bottom: 1px solid var(--border-color); padding-bottom: 0.5rem; align-items: center;",
  });

  const selectionTools: Array<{ id: Engine.EditSettings["activeTool"]; icon: string; title: string }> = [
    { id: "select", icon: "near_me", title: "Move Tool (V)" },
    { id: "node", icon: "gesture", title: "Node Tool (A)" },
  ];

  const drawingTools: Array<{ id: Engine.EditSettings["activeTool"]; icon: string; title: string }> = [
    { id: "trace", icon: "edit", title: "Pen / Trace Tool (P)" },
    { id: "rectangle", icon: "crop_square", title: "Rectangle Tool (R)" },
    { id: "text", icon: "text_fields", title: "Text Label" },
    { id: "stamp", icon: "approval", title: "Stamp" },
  ];

  const patternTools: Array<{ id: Engine.EditSettings["activeTool"]; icon: string; title: string }> = [
    { id: "notch", icon: "content_cut", title: "Notch Tool" },
    { id: "seam_allowance", icon: "select_all", title: "Seam Allowance" },
    { id: "duplicate", icon: "content_copy", title: "Duplicate & Mirror (D)" },
    { id: "guideline", icon: "square_foot", title: "Guideline Tool (G)" },
  ];

  const layoutTools: Array<{ id: Engine.EditSettings["activeTool"]; icon: string; title: string }> = [
    { id: "layout", icon: "dashboard", title: "Fabric Layout & Move Pieces (L)" },
  ];

  const createToolButton = (tool: { id: Engine.EditSettings["activeTool"]; icon: string; title: string }) => {
    return el("button", {
      class: `btn-ghost icon-only ${Engine.settings.activeTool === tool.id ? "active" : ""}`,
      title: tool.title,
      onclick: () => {
        Engine.settings.activeTool = tool.id;
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        actions.onToolChange(tool.id);
      },
    }, [el("span", { class: "material-symbols-rounded" }, [tool.icon])]);
  };

  const createDivider = () => el("div", {
    class: "rail-toolbar-divider",
    style: "width: 24px; height: 1px; background-color: var(--border-color); margin: 2px 0;",
  });

  const toolCategories = [selectionTools, drawingTools, patternTools, layoutTools];
  toolCategories.forEach((group, index) => {
    if (index > 0) {
      toolsGroup.appendChild(createDivider());
    }
    group.forEach((tool) => toolsGroup.appendChild(createToolButton(tool)));
  });

  // Transform section
  toolsGroup.appendChild(createDivider());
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
    el("button", {
      class: "btn-ghost icon-only",
      title: "Fit to Screen",
      onclick: actions.onFitToScreen,
    }, [el("span", { class: "material-symbols-rounded" }, ["fit_screen"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Save (Ctrl+S)",
      onclick: () => {
        if (actions.onSave) actions.onSave();
        else actions.onExport();
      },
    }, [el("span", { class: "material-symbols-rounded" }, ["save"])]),
    el("button", {
      class: "btn-ghost icon-only",
      title: "Export",
      onclick: actions.onExport,
    }, [el("span", { class: "material-symbols-rounded" }, ["download"])]),
  ];
  layoutButtons.forEach((btn) => toolsGroup.appendChild(btn));
  container.appendChild(toolsGroup);

  state.headerToolbar = container;

  // Subtoolbar
  const subtoolbarItems: HTMLElement[] = [];

  if (Engine.settings.activeTool === "trace") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 6px; align-items: center;" }, [
        el("div", { style: "display: flex; gap: 2px; align-items: center;" }, [
          el("button", {
            class: `btn-ghost icon-only ${Engine.settings.traceArrowMode === "none" && !Engine.settings.traceIsGrainline ? "active" : ""}`,
            title: "Plain Line",
            onclick: () => {
              Engine.setTraceIsGrainline(false);
              Engine.setTraceArrowMode("none");
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["horizontal_rule"])]),
          el("button", {
            class: `btn-ghost icon-only ${Engine.settings.traceArrowMode === "end" && !Engine.settings.traceIsGrainline ? "active" : ""}`,
            title: "Arrow Line (Directional)",
            onclick: () => {
              Engine.setTraceIsGrainline(false);
              Engine.setTraceArrowMode("end");
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["arrow_forward"])]),
          el("button", {
            class: `btn-ghost icon-only ${Engine.settings.traceArrowMode === "both" && !Engine.settings.traceIsGrainline ? "active" : ""}`,
            title: "Double Arrow Line",
            onclick: () => {
              Engine.setTraceIsGrainline(false);
              Engine.setTraceArrowMode("both");
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["swap_horiz"])])
        ]),

        el("div", { style: "border-left: 1px solid var(--border-color); height: 20px; margin: 0 4px;" }),

        el("button", {
          class: `btn-ghost ${Engine.settings.traceIsGrainline ? "active" : ""}`,
          title: "Mark as Grainline (adds label & layout grain info)",
          style: "display: flex; align-items: center; gap: 4px;",
          onclick: () => {
            const next = !Engine.settings.traceIsGrainline;
            Engine.setTraceIsGrainline(next);
            if (next && Engine.settings.traceArrowMode === "none") {
              Engine.setTraceArrowMode("both");
            }
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["straighten"]),
          t("Core.grainline") || "Grainline"
        ]),

        ...(Engine.settings.traceIsGrainline ? [
          el("button", {
            class: "btn-ghost",
            title: "Align Group to Grainline",
            onclick: () => {
              Engine.alignGroupToGrainline();
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["straighten"]), "Align"])
        ] : []),

        el("div", { style: "border-left: 1px solid var(--border-color); height: 20px; margin: 0 4px;" }),

        el("button", { 
          class: `btn-ghost icon-only ${Engine.settings.isAddingPoint ? "active" : ""}`,
          title: "Add Point Along Path",
          disabled: !Engine.activeTracePath || Engine.activeTracePath.segments.length === 0,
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
          disabled: !Engine.activeTracePath || Engine.activeTracePath.segments.length === 0,
          onclick: () => {
            Engine.deleteLastTracePoint();
            Engine.settings.isAddingPoint = false;
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["backspace"])
        ]),
        ...(Engine.settings.currentTracePoints.length > 0 || (Engine.activeTracePath && Engine.activeTracePath.segments.length > 0) ? [
          el("button", { 
            class: "btn-ghost",
            title: "Finish Line (Enter / Esc)",
            style: "font-weight: 500; display: flex; align-items: center; gap: 4px;",
            onclick: () => {
              Engine.finishActiveTrace();
              Engine.settings.isAddingPoint = false;
              Engine.settings.currentTracePathId = undefined;
              Engine.saveSettings();
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["done"]),
            "Finish Line"
          ]),
          el("button", { 
            class: "btn-ghost icon-only",
            title: "Cancel Trace",
            onclick: () => {
              Engine.cancelActiveTrace();
              Engine.settings.isAddingPoint = false;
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

  if (Engine.settings.activeTool === "rectangle") {
    const s = Engine.settings;
    const selectedRect = Engine.getSelectedRectangleItem();
    const wVal = parseFloat(s.rectangleWidth) || 4;
    const hVal = parseFloat(s.rectangleHeight) || 4;
    const unit = s.rectangleUnit || "in";

    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 8px; align-items: center;" }, [
        el("div", { style: "display: flex; align-items: center; gap: 4px;" }, [
          el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, ["W:"]),
          renderStepper(
            wVal,
            0.1,
            null,
            (val) => {
              Engine.updateSelectedRectangleDimensions(val.toFixed(2), undefined);
              actions.onRefresh();
              actions.onRefreshCanvas();
            },
            unit === "in" ? 0.5 : 1,
            false,
            (val) => (Math.round(val * 100) / 100).toString()
          ),
        ]),

        el("div", { style: "display: flex; align-items: center; gap: 4px;" }, [
          el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, ["H:"]),
          renderStepper(
            hVal,
            0.1,
            null,
            (val) => {
              Engine.updateSelectedRectangleDimensions(undefined, val.toFixed(2));
              actions.onRefresh();
              actions.onRefreshCanvas();
            },
            unit === "in" ? 0.5 : 1,
            true,
            (val) => (Math.round(val * 100) / 100).toString()
          ),
        ]),

        el("button", {
          type: "button",
          style: "font-weight: 600; padding: 0 0.5rem; height: 100%; border: none; background: none; cursor: pointer; color: var(--primary-contrast);",
          title: "Click to toggle between in and cm",
          onclick: () => {
            Engine.toggleRectangleUnit();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [unit]),

        el("button", {
          class: "btn-primary",
          style: "height: 32px; padding: 0 0.75rem; display: flex; align-items: center; gap: 4px; font-size: 0.82rem;",
          title: selectedRect ? "Update Rectangle" : "Create Rectangle",
          onclick: () => {
            if (selectedRect) {
              Engine.updateSelectedRectangleDimensions(s.rectangleWidth, s.rectangleHeight);
            } else {
              Engine.createRectangle();
            }
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, [selectedRect ? "check" : "add_box"]),
          selectedRect ? "Update" : "Add Rectangle"
        ]),

        ...(selectedRect ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Rectangle",
            onclick: () => {
              Engine.deleteSelectedRectangle();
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

  if (Engine.settings.activeTool === "node") {
    const selectedPaperItems = Engine.paperScope?.project?.selectedItems.filter(
      (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
    ) || [];
    const hasLineSelection = !!Engine.selectedPathForHandles || selectedPaperItems.some(
      (item) => item.className === 'Path' || item.className === 'CompoundPath'
    );

    const selectedNodes = Engine.getSelectedSegmentsForHandles();
    const canDeleteNode = selectedNodes.length > 0 && ((Engine.selectedPathForHandles?.segments.length || 0) > 2);

    // Node select tool toggle (pointer, lasso, box)
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; border-right: 1px solid var(--border-color); padding-right: 8px;" }, [
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.nodeSelectTool === "pointer" ? "active" : ""}`,
          title: "Pointer Click/Drag Nodes",
          onclick: () => {
            Engine.settings.nodeSelectTool = "pointer";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["arrow_selector_tool"])]),
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.nodeSelectTool === "lasso" ? "active" : ""}`,
          title: "Lasso Select Nodes",
          onclick: () => {
            Engine.settings.nodeSelectTool = "lasso";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["gesture"])]),
        el("button", {
          class: `btn-ghost icon-only ${Engine.settings.nodeSelectTool === "box" ? "active" : ""}`,
          title: "Box Select Nodes",
          onclick: () => {
            Engine.settings.nodeSelectTool = "box";
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [el("span", { class: "material-symbols-rounded" }, ["highlight_alt"])])
      ])
    );

    // Add point and delete node(s)
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; border-right: 1px solid var(--border-color); padding-right: 8px;" }, [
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
        el("button", {
          class: "btn-ghost danger icon-only",
          title: "Delete Selected Node(s)",
          disabled: !canDeleteNode,
          onclick: () => {
            if (!canDeleteNode) return;
            Engine.deleteSelectedNodes();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["delete"])
        ])
      ])
    );

    // Node position X/Y inputs with math evaluation & unit dropdown
    const unit = Engine.settings.nodeUnit || "in";
    const hasNodeSelection = selectedNodes.length > 0;
    let avgPt = { x: 0, y: 0 };
    let currentX = 0;
    let currentY = 0;

    if (hasNodeSelection) {
      avgPt = {
        x: selectedNodes.reduce((sum, s) => sum + s.point.x, 0) / selectedNodes.length,
        y: selectedNodes.reduce((sum, s) => sum + s.point.y, 0) / selectedNodes.length,
      };
      currentX = Number(Engine.projectToUnit(avgPt.x, unit).toFixed(2));
      currentY = Number(Engine.projectToUnit(avgPt.y, unit).toFixed(2));
    }

    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 6px; align-items: center;" }, [
        el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, ["X:"]),
        el("div", { class: "stepper" }, [
          el("input", {
            type: "text",
            class: "stepper-input",
            value: hasNodeSelection ? String(currentX) : "",
            placeholder: "-",
            disabled: !hasNodeSelection,
            style: "width: 65px; text-align: center; padding: 0 0.4rem;",
            onchange: (e: any) => {
              if (!hasNodeSelection) return;
              const val = Engine.evaluateMathExpression(e.target.value);
              if (val !== null) {
                const targetPx = Engine.unitToProject(val, unit);
                const deltaX = targetPx - avgPt.x;
                Engine.moveSelectedNodes(deltaX, 0);
                actions.onRefresh();
                actions.onRefreshCanvas();
              } else {
                e.target.value = String(currentX);
              }
            },
            onkeydown: (e: KeyboardEvent) => {
              if (e.key === "Enter") {
                (e.target as HTMLInputElement).blur();
              }
            }
          })
        ]),
        el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, ["Y:"]),
        el("div", { class: "stepper" }, [
          el("input", {
            type: "text",
            class: "stepper-input",
            value: hasNodeSelection ? String(currentY) : "",
            placeholder: "-",
            disabled: !hasNodeSelection,
            style: "width: 65px; text-align: center; padding: 0 0.4rem;",
            onchange: (e: any) => {
              if (!hasNodeSelection) return;
              const val = Engine.evaluateMathExpression(e.target.value);
              if (val !== null) {
                const targetPx = Engine.unitToProject(val, unit);
                const deltaY = targetPx - avgPt.y;
                Engine.moveSelectedNodes(0, deltaY);
                actions.onRefresh();
                actions.onRefreshCanvas();
              } else {
                e.target.value = String(currentY);
              }
            },
            onkeydown: (e: KeyboardEvent) => {
              if (e.key === "Enter") {
                (e.target as HTMLInputElement).blur();
              }
            }
          })
        ]),
        renderDropdown(
          [
            { label: "in", value: "in" },
            { label: "cm", value: "cm" },
            { label: "px", value: "px" },
            { label: "pt", value: "pt" },
          ],
          unit,
          (val: string) => {
            Engine.settings.nodeUnit = val as any;
            Engine.saveSettings();
            actions.onRefresh();
          }
        )
      ])
    );
  }

  if (Engine.settings.activeTool === "select") {
    const selectedPaperItems = Engine.paperScope?.project?.selectedItems.filter(
      (item) => item.name !== 'fabricBoundary' && !item.data?.isHelper
    ) || [];
    const hasSelection = selectedPaperItems.length > 0;

    // Tool toggle (pointer, lasso, box)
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
        (() => {
          const activeLayer = Engine.getActiveLayer();
          const existingLayers = Engine.paperScope?.project?.layers.filter(
            (l) => l.name !== "Background" && l !== activeLayer
          ) || [];

          const dd = renderDropdown(
            [
              { label: "New Group", value: "new" },
              ...existingLayers.map((l) => ({ label: l.name, value: l.name }))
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
          if (!hasSelection) {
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
            Engine.deleteSelected();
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
    const isSegment = Engine.selectedSeamSegmentIndex >= 0 && Engine.activeSeamAllowancePath;
    let currentVal = Engine.settings.seamAllowanceDistance || "0.5";
    if (isSegment && Engine.activeSeamAllowancePath?.data?.segmentOverrides) {
      const segVal = Engine.activeSeamAllowancePath.data.segmentOverrides[Engine.selectedSeamSegmentIndex];
      if (segVal !== undefined) {
        currentVal = String(segVal);
      }
    }

    subtoolbarItems.push(
      el("div", { class: "toolbar-group" }, [
        el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, [
          isSegment ? `Segment ${Engine.selectedSeamSegmentIndex + 1}:` : "All sides:"
        ]),
        el("div", { class: "stepper" }, [
          el("input", { 
            type: "text", 
            class: "stepper-input",
            value: currentVal,
            style: "width: 60px; text-align: center; padding: 0 0.5rem;",
            autocomplete: "off",
            onchange: (e: any) => { 
              const val = e.target.value;
              if (isSegment) {
                Engine.updateSelectedSeamAllowanceSegment(val);
              } else {
                Engine.settings.seamAllowanceDistance = val; 
                Engine.applySeamAllowanceToSelection();
              }
              Engine.saveSettings();
              actions.onRefresh();
              actions.onRefreshCanvas();
            },
            onkeydown: (e: KeyboardEvent) => {
              if (e.key === "Enter") {
                const val = (e.target as HTMLInputElement).value;
                if (isSegment) {
                  Engine.updateSelectedSeamAllowanceSegment(val);
                } else {
                  Engine.settings.seamAllowanceDistance = val;
                  Engine.applySeamAllowanceToSelection();
                }
                Engine.saveSettings();
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            }
          })
        ]),
        el("button", {
          type: "button",
          style: "font-weight: 600; padding: 0 0.5rem; height: 100%; border: none; background: none; cursor: pointer; color: var(--primary-contrast);",
          title: "Click to toggle between in and cm",
          onclick: () => {
            Engine.settings.seamAllowanceUnit = Engine.settings.seamAllowanceUnit === "in" ? "cm" : "in";
            if (isSegment) {
              Engine.updateSelectedSeamAllowanceSegment(currentVal);
            } else {
              Engine.applySeamAllowanceToSelection();
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [Engine.settings.seamAllowanceUnit || "in"]),
        ...(isSegment ? [
          el("button", {
            class: "btn-ghost",
            title: "Deselect segment (switch to all sides)",
            onclick: () => {
              Engine.setActiveSeamAllowancePath(Engine.activeSeamAllowancePath, -1);
              actions.onRefresh();
              actions.onRefreshCanvas();
            }
          }, [
            el("span", { class: "material-symbols-rounded" }, ["all_out"])
          ])
        ] : [
          ...(Engine.activeSeamAllowancePath ? [
            el("button", {
              class: "btn-ghost danger icon-only",
              title: "Delete Seam Allowance",
              onclick: () => {
                Engine.deleteActiveSeamAllowance();
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            }, [
              el("span", { class: "material-symbols-rounded" }, ["delete"])
            ])
          ] : [])
        ])
      ])
    );
  }

  if (Engine.settings.activeTool === "notch") {
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 8px; align-items: center;" }, [
        el("span", { style: "font-size: 0.85rem; font-weight: 500; color: var(--text-color);" }, ["Notch Count:"]),
        renderStepper(
          Engine.settings.notchType,
          1,
          5,
          (val) => {
            Engine.settings.notchType = Math.max(1, Math.min(5, Math.round(val)));
            Engine.saveSettings();
          },
          1,
          false,
          (val) => Math.round(val).toString()
        )
      ])
    );
  }

  if (Engine.settings.activeTool === "guideline") {
    const s = Engine.settings;
    const selectedIdx = s.selectedGuidelineIndex;
    const selectedGl = (selectedIdx >= 0 && selectedIdx < s.guidelines.length)
      ? s.guidelines[selectedIdx]
      : null;

    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 6px; align-items: center;" }, [
        el("div", { class: "toolbar-text", style: "font-size: 0.82rem; color: var(--text-muted); font-weight: 500;" }, [
          `${s.guidelines.length} ${s.guidelines.length === 1 ? "line" : "lines"}`
        ]),
        ...(selectedGl ? [
          (() => {
            const distanceInput = el("input", {
              type: "text",
              value: selectedGl.distance,
              placeholder: "--",
              style: "width: 52px; text-align: center;",
              class: "stepper-input",
              onchange: (e: Event) => {
                const val = (e.target as HTMLInputElement).value;
                Engine.updateSelectedGuidelineDistance(val);
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            }) as HTMLInputElement;

            const unitButton = el("button", {
              type: "button",
              style: "font-weight: 600; padding: 0 0.5rem; height: 100%; border: none; background: none; cursor: pointer; color: var(--primary-contrast);",
              title: "Toggle unit (in / cm)",
              onclick: () => {
                selectedGl.unit = selectedGl.unit === "in" ? "cm" : "in";
                Engine.updateSelectedGuidelineDistance(selectedGl.distance);
                Engine.saveSettings();
                actions.onRefresh();
                actions.onRefreshCanvas();
              }
            }, [selectedGl.unit]);

            const p0 = new Engine.paperScope!.Point(selectedGl.points[0].x, selectedGl.points[0].y);
            const p1 = new Engine.paperScope!.Point(selectedGl.points[1].x, selectedGl.points[1].y);
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            let a = (Math.atan2(-dy, dx) * 180) / Math.PI;
            if (a < 0) a += 360;
            if (a === 360) a = 0;
            const angleVal = Math.round(a).toString();

            const angleInput = el("input", {
              type: "text",
              value: angleVal,
              placeholder: "--",
              style: "width: 45px; text-align: center;",
              class: "stepper-input",
              onchange: (e: Event) => {
                const val = parseFloat((e.target as HTMLInputElement).value);
                if (!isNaN(val)) {
                  Engine.updateSelectedGuidelineAngle(val);
                  actions.onRefresh();
                  actions.onRefreshCanvas();
                }
              }
            }) as HTMLInputElement;

            return el("div", { style: "display: flex; gap: 6px; align-items: center;" }, [
              el("div", { class: "stepper", style: "display: flex; align-items: center;" }, [
                distanceInput,
                unitButton
              ]),
              el("div", { class: "stepper", style: "display: flex; align-items: center;" }, [
                angleInput,
                el("span", { style: "padding: 0 0.5rem 0 0.2rem; font-weight: 600; color: var(--primary-contrast);" }, ["°"])
              ]),
              el("button", {
                class: "btn-ghost icon-only",
                title: "Flip Arrow Direction",
                onclick: () => {
                  Engine.flipSelectedGuidelineArrow();
                  actions.onRefresh();
                  actions.onRefreshCanvas();
                }
              }, [el("span", { class: "material-symbols-rounded" }, ["swap_horiz"])]),
              el("button", {
                class: "btn-ghost danger icon-only",
                title: "Delete Line",
                onclick: () => {
                  Engine.deleteSelectedGuideline();
                  actions.onRefresh();
                  actions.onRefreshCanvas();
                }
              }, [el("span", { class: "material-symbols-rounded" }, ["delete"])])
            ]);
          })()
        ] : [])
      ])
    );
  }

function getSelectedTextItem(): paper.PointText | null {
  if (!Engine.paperScope) return null;
  for (const item of Engine.paperScope.project.selectedItems) {
    if (item.className === 'PointText' && !item.data?.isHelper) {
      return item as paper.PointText;
    }
  }
  return null;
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
              const selected = getSelectedTextItem();
              if (selected) {
                selected.content = e.target.value;
                actions.onRefreshCanvas();
              }
              Engine.saveSettings();
            }
          })
        ]),
        renderStepper(Engine.settings.textFontSize, 8, 144, (val) => {
          Engine.settings.textFontSize = val;
          const selected = getSelectedTextItem();
          if (selected) {
            selected.fontSize = val;
            actions.onRefreshCanvas();
          }
          Engine.saveSettings();
        }, 1),
        el("button", {
          class: "btn-ghost",
          onclick: () => {
            Engine.pushHistory();
            Engine.settings.textRotation = (Engine.settings.textRotation + 90) % 360;
            const selected = getSelectedTextItem();
            if (selected) {
              selected.rotate(90, selected.point);
            }
            Engine.saveSettings();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["rotate_90_degrees_cw"])
        ]),
        ...(getSelectedTextItem() ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.pushHistory();
              const selected = getSelectedTextItem();
              if (selected) {
                selected.remove();
              }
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
    const stampOptions = [
      { val: "svg-buttonhole", title: "Button Hole" },
      { val: "close", title: "X (Close)", icon: "close" },
      { val: "add", title: "+ (Add)", icon: "add" },
      { val: "radio_button_unchecked", title: "Circle", icon: "radio_button_unchecked" },
      { val: "add_circle", title: "Circle with +", icon: "add_circle" },
      { val: "star", title: "Star", icon: "star" },
      { val: "import_svg", title: "Import SVG", icon: "upload_file" }
    ];

    const stampButtons = stampOptions.map(opt => {
      const isActive = opt.val === "import_svg"
        ? Engine.settings.currentStampIcon === "svg-custom"
        : opt.val === Engine.settings.currentStampIcon;

      return el("button", {
        class: `btn-ghost icon-only ${isActive ? "active" : ""}`,
        title: opt.title,
        draggable: "true",
        ondragstart: (e: DragEvent) => {
          const iconVal = opt.val === "import_svg" ? "svg-custom" : opt.val;
          e.dataTransfer?.setData("text/plain", iconVal);
          Engine.settings.currentStampIcon = iconVal;
          actions.onRefresh();
        },
        onclick: () => {
          if (opt.val === "import_svg") {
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
                  Engine.saveSettings();
                  actions.onRefresh();
                  actions.onRefreshCanvas();
                };
                reader.readAsText(file);
              }
            };
            input.click();
          } else {
            Engine.settings.currentStampIcon = opt.val;
            Engine.saveSettings();
            actions.onRefresh();
          }
        }
      }, [
        opt.val === "svg-buttonhole"
          ? el("svg", { viewBox: "-12 -12 24 24", style: "width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2;" }, [
              el("line", { x1: "0", y1: "-10", x2: "0", y2: "10" }),
              el("line", { x1: "-5", y1: "-10", x2: "5", y2: "-10" }),
              el("line", { x1: "-5", y1: "10", x2: "5", y2: "10" })
            ])
          : el("span", { class: "material-symbols-rounded" }, [opt.icon!])
      ]);
    });

    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 4px; align-items: center;" }, [
        ...stampButtons,
        ...(Engine.getSelectedStampItem() ? [
          el("button", {
            class: "btn-ghost danger icon-only",
            title: "Delete Selected",
            onclick: () => {
              Engine.pushHistory();
              const stampItem = Engine.getSelectedStampItem();
              if (stampItem) {
                stampItem.remove();
                Engine.setActiveStampItem(null);
                Engine.clearLayoutSelectionBoxes();
              }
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

  if (Engine.settings.activeTool === "duplicate") {
    const currentMode = Engine.settings.duplicateMode || "duplicate";
    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 4px; align-items: center;" }, [
        el("button", {
          class: `btn-ghost ${currentMode === "duplicate" ? "active" : ""}`,
          title: "Copy / Paste Duplicate (Ctrl+D)",
          onclick: () => {
            Engine.settings.duplicateMode = "duplicate";
            Engine.duplicateSelection();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["control_point_duplicate"]),
          "Duplicate"
        ]),
        el("button", {
          class: `btn-ghost ${currentMode === "linked_mirror" ? "active" : ""}`,
          title: "Linked Mirror (Flip & Live-Sync edits)",
          onclick: () => {
            Engine.settings.duplicateMode = "linked_mirror";
            Engine.createLinkedMirror();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["frame_source"]),
          "Linked Mirror"
        ]),
        el("button", {
          class: `btn-ghost ${currentMode === "unfold" || currentMode === "mirror_line" ? "active" : ""}`,
          title: "Unfold (Click a line segment to unfold pattern piece)",
          onclick: () => {
            Engine.settings.duplicateMode = "unfold";
            actions.onRefresh();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["unfold_more"]),
          "Unfold"
        ])
      ])
    );
  }

  if (Engine.settings.activeTool === "layout") {
    const fab = Engine.settings.fabricDimensions;
    const crossAxis = fab.crossGrainAxis || "width";
    const isDirectional = !!fab.directional;
    const isMulti = !!Engine.settings.layoutMultiSelect;

    const widthInput = el("input", {
      type: "text",
      class: "stepper-input",
      value: String(fab.width ?? 0),
      title: "Fabric Width",
      style: "width: 52px; text-align: center; padding: 0 0.25rem;",
      onchange: (e: Event) => {
        const val = parseFloat((e.target as HTMLInputElement).value);
        if (!isNaN(val) && val >= 0) {
          Engine.pushHistory();
          Engine.settings.fabricDimensions.width = val;
          Engine.saveSettings();
          actions.onToolChange("layout");
        }
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === "Enter") {
          (e.target as HTMLInputElement).blur();
        }
      }
    }) as HTMLInputElement;

    const lengthInput = el("input", {
      type: "text",
      class: "stepper-input",
      value: String(fab.length ?? 0),
      title: "Fabric Length",
      style: "width: 52px; text-align: center; padding: 0 0.25rem;",
      onchange: (e: Event) => {
        const val = parseFloat((e.target as HTMLInputElement).value);
        if (!isNaN(val) && val >= 0) {
          Engine.pushHistory();
          Engine.settings.fabricDimensions.length = val;
          Engine.saveSettings();
          actions.onToolChange("layout");
        }
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === "Enter") {
          (e.target as HTMLInputElement).blur();
        }
      }
    }) as HTMLInputElement;

    const unitBtn = el("button", {
      type: "button",
      style: "font-weight: 600; padding: 0 0.5rem; height: 100%; border: none; background: none; cursor: pointer; color: var(--primary-contrast);",
      title: "Toggle fabric unit (in / cm)",
      onclick: () => {
        Engine.pushHistory();
        const oldUnit = fab.unit || "in";
        const newUnit = oldUnit === "in" ? "cm" : "in";
        const factor = newUnit === "cm" ? 2.54 : 1 / 2.54;
        fab.width = Math.round(fab.width * factor * 10) / 10;
        fab.length = Math.round(fab.length * factor * 10) / 10;
        if (fab.gap !== undefined) {
          fab.gap = Math.round(fab.gap * factor * 100) / 100;
        }
        fab.unit = newUnit;
        Engine.saveSettings();
        actions.onToolChange("layout");
      }
    }, [fab.unit || "in"]);

    subtoolbarItems.push(
      el("div", { class: "toolbar-group", style: "display: flex; gap: 6px; align-items: center; flex-wrap: nowrap;" }, [
        el("button", {
          class: `btn-ghost ${isMulti ? "active" : ""}`,
          title: "Touch Multi-Select: Tap pieces on canvas to add/remove from selection",
          onclick: () => {
            Engine.settings.layoutMultiSelect = !Engine.settings.layoutMultiSelect;
            Engine.saveSettings();
            actions.onRefresh();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["checklist"]),
          "Multi-Select"
        ]),

        el("div", { style: "display: flex; align-items: center; gap: 4px; border-left: 1px solid var(--border-color); padding-left: 8px;" }, [
          el("span", { style: "font-size: 0.78rem; color: var(--text-muted); font-weight: 600;" }, ["W:"]),
          el("div", { class: "stepper" }, [widthInput]),
          el("span", { style: "font-size: 0.78rem; color: var(--text-muted); font-weight: 600;" }, ["L:"]),
          el("div", { class: "stepper", style: "display: flex; align-items: center;" }, [
            lengthInput,
            unitBtn
          ]),
        ]),

        el("button", {
          class: "btn-ghost",
          title: "Choose which fabric dimension is the Cross-Grain (selvedge-to-selvedge width)",
          onclick: () => {
            Engine.pushHistory();
            fab.crossGrainAxis = crossAxis === "width" ? "length" : "width";
            Engine.saveSettings();
            actions.onToolChange("layout");
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["swap_horiz"]),
          crossAxis === "width" ? "Cross-Grain: Width" : "Cross-Grain: Length"
        ]),

        el("button", {
          class: `btn-ghost ${isDirectional ? "active" : ""}`,
          title: "Directional / Nap: Force all pieces to keep top-to-bottom orientation (no 180° flip)",
          onclick: () => {
            Engine.pushHistory();
            fab.directional = !isDirectional;
            Engine.saveSettings();
            actions.onToolChange("layout");
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["south"]),
          "Directional / Nap"
        ]),

        el("button", {
          class: "btn-ghost",
          title: "Rotate selected piece(s) to align parallel with fabric grainline (and top-to-bottom for single arrows)",
          onclick: () => {
            Engine.snapSelectedPiecesToGrain();
            actions.onRefresh();
            actions.onRefreshCanvas();
          }
        }, [
          el("span", { class: "material-symbols-rounded" }, ["straighten"]),
          "Snap to Grain"
        ]),

        el("button", {
          class: "btn-primary",
          style: "height: 32px; padding: 0 0.75rem; display: flex; align-items: center; gap: 4px; font-size: 0.82rem;",
          title: "Automatically pack all visible, unlocked pieces inside the fabric rectangle without flipping and respecting grainlines/arrows",
          onclick: () => {
            const res = Engine.autofitPieces();
            actions.onRefresh();
            actions.onRefreshCanvas();
            if (res.unplacedNames.length > 0) {
              showToast(`Placed ${res.placedCount} piece(s). Doesn't fit: ${res.unplacedNames.join(", ")}`);
            } else if (res.placedCount > 0) {
              const u = fab.unit || "in";
              const ppi = u === "in" ? 96 : 96 / 2.54;
              const usedL = (res.usedLengthPx / ppi).toFixed(1);
              showToast(`Autofit ${res.placedCount} piece(s) (Used length: ${usedL} ${u})`);
            }
          }
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["auto_awesome_mosaic"]),
          "Autofit"
        ])
      ])
    );
  }



  let subToolbar: HTMLElement | null = null;
  if (subtoolbarItems.length > 0) {
    subToolbar = el("div", {
      class: "edit-sub-toolbar toolbar-menu-content",
    }, subtoolbarItems);
    createScrollFade(subToolbar, "x");
  }

  return { headerToolbar: container, subToolbar };
}
