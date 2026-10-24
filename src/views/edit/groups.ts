import { el } from "@/lib/dom";
import * as Engine from "@/views/edit/engine";
import * as AlterEngine from "@/views/edit/alter-engine";
import { renderStepper } from "@/components/stepper";
import { confirm } from "@/components/modal";
import { parseDistanceToPixels } from "@/lib/math/geometry";
import paper from "paper";

export interface GroupsPanelOptions {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  renderDrawings?: () => void;
}

export function renderGroupsPanel(opts?: GroupsPanelOptions): HTMLElement {
  const isCollapsed = opts?.isCollapsed ?? false;

  const actions = {
    refresh: () => {
      const nextPanel = renderGroupsPanel(opts);
      if (panel.isConnected && panel.parentNode) {
        panel.parentNode.replaceChild(nextPanel, panel);
      }
    }
  };

  let isImporting = false;
  const fileInput = el("input", {
    type: "file",
    accept: ".svg",
    style: "display: none",
    onchange: async (e: Event) => {
      if (isImporting) return;
      isImporting = true;
      const input = e.target as HTMLInputElement;
      if (!input.files || input.files.length === 0) {
        isImporting = false;
        return;
      }
      const file = input.files[0];

      try {
        const svgText = await file.text();
        if (!Engine.paperScope || !Engine.paperScope.project) return;

        const { svg: preparedSvg, wPx, hPx, viewBoxStr } = Engine.prepareSvgForPaperImport(svgText);
        const { inlineStyles } = await import("@/worker/svg-processor");
        const finalSvg = inlineStyles(preparedSvg);

        Engine.pushHistory();

        // Reuse an empty group if one exists, otherwise create a new Layer (Group in UI)
        const emptyLayer = Engine.paperScope.project.layers.find(
          l => l.name !== "Background" && l.children.filter(c => c.name !== "fabricBoundary" && !c.data?.isHelper).length === 0
        );
        const newLayer = emptyLayer || new Engine.paperScope.Layer();
        newLayer.name = file.name;
        newLayer.activate();

        Engine.paperScope.project.importSVG(finalSvg, {
          onLoad: (item: any) => {
            if (!item) return;

            let scaleX = 1;
            let scaleY = 1;
            if (wPx && item.bounds.width > 0) {
              scaleX = wPx / item.bounds.width;
            } else if (viewBoxStr) {
              const vb = viewBoxStr.split(/\s+/).map(parseFloat);
              if (vb.length === 4 && vb[2] > 0) {
                const intendedW = (vb[2] / 72) * 96;
                scaleX = intendedW / item.bounds.width;
              }
            }
            if (hPx && item.bounds.height > 0) {
              scaleY = hPx / item.bounds.height;
            } else if (viewBoxStr) {
              const vb = viewBoxStr.split(/\s+/).map(parseFloat);
              if (vb.length === 4 && vb[3] > 0) {
                const intendedH = (vb[3] / 72) * 96;
                scaleY = intendedH / item.bounds.height;
              }
            }
            const finalScale = Math.min(scaleX, scaleY);
            if (finalScale > 0 && Math.abs(finalScale - 1) > 0.001) {
              item.scale(finalScale, new Engine.paperScope!.Point(0, 0));
            }

            // Remove clipping masks
            const clipItems = item.getItems({ match: (i: paper.Item) => i.clipMask });
            clipItems.forEach((c: paper.Item) => {
              if (c.parent) {
                (c.parent as any).clipped = false;
              }
              c.remove();
            });

            // Normalize path strokes; remove invisible bounding/helper paths
            item.getItems({ match: (i: paper.Item) => true }).forEach((p: paper.Item) => {
              if (p.className === 'Path' || p.className === 'CompoundPath' || p.className === 'Shape') {
                if (!p.strokeColor && !p.fillColor) {
                  p.remove();
                  return;
                }
                p.strokeScaling = false;
                if (p.strokeColor) {
                  p.strokeWidth = 1;
                }
              }
            });

            // Center on fabric
            item.position = new Engine.paperScope!.Point(
              (Engine.settings.fabricDimensions.width * 96) / 2,
              (Engine.settings.fabricDimensions.length * 96) / 2
            );

            newLayer.name = file.name;
            Engine.settings.activeLayerName = newLayer.name;
            Engine.saveSettings();
            if (opts?.renderDrawings) opts.renderDrawings();
            Engine.paperScope!.view.update();
            actions.refresh();
          }
        });
      } catch (err) {
        console.error("[renderGroupsPanel] Failed to import SVG:", err);
      } finally {
        isImporting = false;
        input.value = "";
      }
    }
  });

  const collapseBtn = el("button", {
    class: "btn-icon-sm",
    title: isCollapsed ? "Show Groups" : "Hide Groups",
    onclick: (e: Event) => {
      e.stopPropagation();
      if (opts?.onToggleCollapse) opts.onToggleCollapse();
    },
    style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); padding: 0;"
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: `font-size: 18px; transition: transform 0.2s; ${isCollapsed ? "transform: rotate(180deg);" : ""}`
    }, ["chevron_right"])
  ]);

  if (isCollapsed) {
    const alterCollapsedBtn = el("button", {
      class: "btn-icon-sm",
      title: "Alterations",
      onclick: () => {
        if (opts?.onToggleCollapse) opts.onToggleCollapse();
        isActionMenuOpen = true;
      },
      style: "width: 24px; height: 24px; margin-top: auto; margin-bottom: 0.5rem; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["auto_fix_high"])
    ]);

    const collapsedPanel = el("div", {
      class: "arrange-groups-panel",
      style: `
        width: 100%; flex-shrink: 0;
        background: var(--bg-header); border-left: 1px solid var(--border-main);
        display: flex; flex-direction: column; align-items: center; z-index: 20;
        user-select: none; height: 100%; padding: 0.5rem 0; color: var(--text-main);
      `
    }, [
      collapseBtn,
      alterCollapsedBtn
    ]);
    return collapsedPanel;
  }

  const header = el("div", {
    style: `display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border-main);`
  }, [
    el("div", { style: "display: flex; align-items: center; gap: 0.25rem;" }, [
      collapseBtn,
      el("span", { style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Groups"])
    ]),
    el("div", { style: "display: flex; gap: 0.25rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        title: "Import SVG",
        onclick: () => fileInput.click(),
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["file_open"])]),
      el("button", {
        class: "btn-icon-sm",
        title: "Add Empty Group",
        onclick: () => {
          if (Engine.paperScope && Engine.paperScope.project) {
            Engine.pushHistory();
            const layer = new Engine.paperScope.Layer();
            layer.name = "Group " + Engine.paperScope.project.layers.length;
            Engine.settings.activeLayerName = layer.name;
            Engine.saveSettings();
            actions.refresh();
          }
        },
        style: "width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])]),
    ])
  ]);

  let groupRows: HTMLElement[] = [];
  
  if (Engine.paperScope && Engine.paperScope.project) {
    const layers = Engine.paperScope.project.layers.filter(l => l.name !== "Background");
    const reversedLayers = [...layers].reverse(); // display top-down
    const activeLayer = Engine.getActiveLayer();

    if (!Engine.settings.selectedLayerNames) {
      Engine.settings.selectedLayerNames = [];
    }

    const allChecked = layers.length > 0 && layers.every(l => Engine.settings.selectedLayerNames?.includes(l.name));
    const someChecked = layers.some(l => Engine.settings.selectedLayerNames?.includes(l.name));

    const selectAllCheckbox = el("input", {
      type: "checkbox",
      title: "Select All Groups",
      style: "cursor: pointer; width: 14px; height: 14px; accent-color: var(--primary);",
      onclick: (e: Event) => {
        e.stopPropagation();
        const checkbox = e.target as HTMLInputElement;
        if (checkbox.checked) {
          Engine.settings.selectedLayerNames = layers.map(l => l.name);
        } else {
          Engine.settings.selectedLayerNames = [];
        }
        Engine.saveSettings();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    }) as HTMLInputElement;
    selectAllCheckbox.checked = allChecked;
    selectAllCheckbox.indeterminate = !allChecked && someChecked;

    header.prepend(selectAllCheckbox);

    groupRows = reversedLayers.map((layer, idx) => {
      const isActive = layer === activeLayer;
      const isSelected = Engine.settings.selectedLayerNames?.includes(layer.name) ?? false;
      const isLocked = Engine.isLayerLocked(layer);
      const isVisible = Engine.isLayerVisible(layer);
      
      const startRenaming = (spanEl: HTMLElement) => {
        if (isLocked) return;
        const input = el("input", {
          type: "text",
          value: layer.name || `Group ${layers.length - 1 - idx}`,
          style: "flex: 1; min-width: 0; font-size: 0.75rem; padding: 2px 4px; border: 1px solid var(--primary); border-radius: var(--radius); background: var(--card-bg); color: var(--text-main); outline: none;",
          onclick: (e: Event) => e.stopPropagation()
        }) as HTMLInputElement;

        let finished = false;
        const commit = () => {
          if (finished) return;
          finished = true;
          const newName = input.value.trim();
          if (newName && newName !== layer.name) {
            Engine.pushHistory();
            const oldName = layer.name;
            layer.name = newName;
            if (isActive) {
              Engine.settings.activeLayerName = newName;
            }
            if (Engine.settings.selectedLayerNames) {
              Engine.settings.selectedLayerNames = Engine.settings.selectedLayerNames.map(n => n === oldName ? newName : n);
            }
            if (Engine.settings.lockedLayerNames) {
              Engine.settings.lockedLayerNames = Engine.settings.lockedLayerNames.map(n => n === oldName ? newName : n);
            }
            if (Engine.settings.hiddenLayerNames) {
              Engine.settings.hiddenLayerNames = Engine.settings.hiddenLayerNames.map(n => n === oldName ? newName : n);
            }
            Engine.saveSettings();
          }
          actions.refresh();
        };

        input.onblur = commit;
        input.onkeydown = (e: KeyboardEvent) => {
          if (e.key === "Enter") {
            commit();
          } else if (e.key === "Escape") {
            finished = true;
            actions.refresh();
          }
        };

        spanEl.replaceWith(input);
        input.focus();
        input.select();
      };

      const nameSpan = el("span", {
        style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; ${!isVisible ? "opacity: 0.4;" : isLocked ? "opacity: 0.75;" : ""}`
      }, [layer.name || `Group ${layers.length - 1 - idx}`]);

      // Double-click to rename
      nameSpan.ondblclick = (e: MouseEvent) => {
        e.stopPropagation();
        startRenaming(nameSpan);
      };

      // Long-press to rename
      let longPressTimer: any = null;
      nameSpan.onpointerdown = (e: PointerEvent) => {
        longPressTimer = setTimeout(() => {
          startRenaming(nameSpan);
        }, 500);
      };
      nameSpan.onpointerup = () => {
        if (longPressTimer) clearTimeout(longPressTimer);
      };
      nameSpan.onpointercancel = () => {
        if (longPressTimer) clearTimeout(longPressTimer);
      };

      const groupCheckbox = el("input", {
        type: "checkbox",
        title: isLocked ? "Group is locked" : "Select Group for Transform/Drag",
        disabled: isLocked,
        style: `cursor: ${isLocked ? "not-allowed" : "pointer"}; width: 14px; height: 14px; accent-color: var(--primary); opacity: ${isLocked ? "0.4" : "1"};`,
        onclick: (e: Event) => {
          e.stopPropagation();
          const checkbox = e.target as HTMLInputElement;
          if (!Engine.settings.selectedLayerNames) Engine.settings.selectedLayerNames = [];
          if (checkbox.checked) {
            if (!Engine.settings.selectedLayerNames.includes(layer.name)) {
              Engine.settings.selectedLayerNames.push(layer.name);
            }
          } else {
            Engine.settings.selectedLayerNames = Engine.settings.selectedLayerNames.filter(n => n !== layer.name);
          }
          Engine.saveSettings();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }) as HTMLInputElement;
      groupCheckbox.checked = isSelected;

      const activeBadge = el("span", {
        title: isActive ? "Active group (new items added here)" : "Click row to set active",
        style: `width: 6px; height: 6px; border-radius: 50%; background: ${isActive ? "var(--primary)" : "transparent"}; flex-shrink: 0;`
      });

      const row = el("div", {
        class: "group-row",
        style: `
          display: flex; align-items: center; gap: 0.375rem; padding: 0.375rem 0.5rem;
          cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
          transition: background 0.15s;
          ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : isSelected ? "background: color-mix(in srgb, var(--primary) 8%, transparent);" : ""}
        `,
        onclick: () => {
          Engine.pushHistory();
          layer.activate();
          Engine.settings.activeLayerName = layer.name;
          Engine.saveSettings();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [
        activeBadge,
        groupCheckbox,
        nameSpan,
        
        el("button", {
          style: `width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: ${isLocked ? "var(--primary)" : "var(--text-muted)"};`,
          title: isLocked ? "Unlock Group" : "Lock Group",
          onclick: (e: Event) => {
            e.stopPropagation();
            Engine.setLayerLocked(layer, !isLocked);
            actions.refresh();
            opts?.renderDrawings?.();
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, [isLocked ? "lock" : "lock_open"])]),

        el("button", {
          style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);",
          title: "Toggle Visibility",
          onclick: (e: Event) => {
            e.stopPropagation();
            Engine.setLayerVisible(layer, !isVisible);
            actions.refresh();
            opts?.renderDrawings?.();
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, [isVisible ? "visibility" : "visibility_off"])]),
        
        el("button", {
          style: `width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: ${isLocked ? "not-allowed" : "pointer"}; color: var(--text-muted); opacity: ${isLocked ? "0.3" : "1"};`,
          title: isLocked ? "Group is locked" : "Delete Group",
          disabled: isLocked,
          onclick: async (e: Event) => {
            if (isLocked) return;
            e.stopPropagation();
            if (await confirm("Delete this group?")) {
              Engine.pushHistory();
              layer.remove();
              Engine.saveSettings();
              actions.refresh();
            }
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["close"])])
      ]);
      
      return row;
    });
  }

  const alterationsSection = renderAlterationsSection(actions, opts);

  const panel = el("div", {
    class: "arrange-groups-panel",
    style: `
      width: 100%; flex-shrink: 0;
      background: var(--bg-header);
      display: flex; flex-direction: column; z-index: 20;
      user-select: none;
      height: 100%;
      color: var(--text-main);
    `
  }, [
    fileInput,
    header,
    el("div", {
      style: "flex: 1; overflow-y: auto; display: flex; flex-direction: column;"
    }, [
      el("div", {
        style: "padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;"
      }, groupRows),
      alterationsSection
    ])
  ]);

  return panel;
}

let isActionMenuOpen = false;

function renderAlterationsSection(
  actions: { refresh: () => void },
  opts?: GroupsPanelOptions
): HTMLElement {
  const mode = AlterEngine.alterState.mode;

  const alterHeader = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border-main);"
  }, [
    el("span", {
      style: "font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);"
    }, ["Alterations"]),
    el("button", {
      class: "btn-icon-sm",
      title: "Add Alteration",
      onclick: (e: Event) => {
        e.stopPropagation();
        isActionMenuOpen = !isActionMenuOpen;
        actions.refresh();
      },
      style: `width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: none; background: ${isActionMenuOpen ? "var(--bg-hover)" : "none"}; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);`
    }, [el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["add"])])
  ]);

  const container = el("div", {
    class: "alterations-sidebar-section",
    style: "border-top: 1px solid var(--border-main); background: var(--bg-header); display: flex; flex-direction: column;"
  }, [alterHeader]);

  if (isActionMenuOpen && mode === "none") {
    const actionMenu = el("div", {
      class: "alter-action-menu",
      style: "display: flex; flex-direction: column; gap: 0.375rem; padding: 0.5rem; background: var(--bg-hover); border-bottom: 1px solid var(--border-main);"
    }, [
      el("button", {
        class: "alter-action-item",
        style: "display: flex; align-items: flex-start; gap: 0.5rem; padding: 0.5rem; text-align: left; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); cursor: pointer; transition: background 0.15s; width: 100%;",
        onclick: () => {
          isActionMenuOpen = false;
          AlterEngine.startAlteration("slash_spread");
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [
        el("span", { class: "material-symbols-rounded", style: "color: var(--primary); font-size: 20px; flex-shrink: 0; margin-top: 2px;" }, ["call_split"]),
        el("div", { style: "display: flex; flex-direction: column; gap: 2px; overflow: hidden;" }, [
          el("strong", { style: "font-size: 0.8rem; color: var(--text-main);" }, ["Slash & Spread"]),
          el("span", { style: "font-size: 0.7rem; color: var(--text-muted); line-height: 1.3;" }, ["Split or alter a piece along a line to add or remove fullness"])
        ])
      ]),
      el("button", {
        class: "alter-action-item",
        style: "display: flex; align-items: flex-start; gap: 0.5rem; padding: 0.5rem; text-align: left; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); cursor: pointer; transition: background 0.15s; width: 100%;",
        onclick: () => {
          isActionMenuOpen = false;
          AlterEngine.startBustAdjustment();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [
        el("span", { class: "material-symbols-rounded", style: "color: var(--primary); font-size: 20px; flex-shrink: 0; margin-top: 2px;" }, ["tune"]),
        el("div", { style: "display: flex; flex-direction: column; gap: 2px; overflow: hidden;" }, [
          el("strong", { style: "font-size: 0.8rem; color: var(--text-main);" }, ["Bust Adjustment"]),
          el("span", { style: "font-size: 0.7rem; color: var(--text-muted); line-height: 1.3;" }, ["Adjust bust volume on dartless tops or dresses (SBA / FBA)"])
        ])
      ])
    ]);
    container.appendChild(actionMenu);
  } else if (mode === "slash_spread") {
    const hasSlashLine = AlterEngine.alterState.slashStart !== null && AlterEngine.alterState.slashEnd !== null;
    const wizardContent = el("div", {
      style: "padding: 0.5rem; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.75rem;"
    }, [
      el("div", { style: "display: flex; align-items: center; justify-content: space-between; font-weight: 600; color: var(--primary);" }, [
        el("span", {}, ["Slash & Spread"])
      ]),
      el("p", { style: "margin: 0; color: var(--text-muted); line-height: 1.3;" }, [
        hasSlashLine
          ? "Drag the slash line endpoints on canvas to adjust the line, or configure options below."
          : "Click and drag across the pattern piece on canvas to draw the slash line."
      ])
    ]);

    if (hasSlashLine) {
      const controls = el("div", { style: "display: flex; flex-direction: column; gap: 0.5rem;" });

      const btnStyle = "justify-content: center; height: 32px; font-size: 0.8rem; border: 1px solid var(--border-main); border-radius: 8px; background: var(--card-bg); color: var(--text-main); font-weight: 600;";

      // Cut vs Move Nodes (Split Line vs Stretch Nodes)
      const isMoveNodes = AlterEngine.alterState.slashMethod === "move_nodes";
      const methodBtn = el("button", {
        type: "button",
        class: "btn-ghost",
        style: `width: 100%; ${btnStyle}`,
        onclick: () => {
          AlterEngine.setSlashMethod(isMoveNodes ? "cut" : "move_nodes");
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [isMoveNodes ? "Stretch Nodes" : "Cut Line"]);

      // Stepper + Unit button
      const isCmSpread = AlterEngine.alterState.spreadUnit === "cm";
      const spreadStepAmount = isCmSpread ? 0.5 : 0.125;
      const formatSpreadVal = (val: number) => AlterEngine.formatFractionOrDecimal(val, AlterEngine.alterState.spreadUnit);
      const stepper = renderStepper(AlterEngine.alterState.spreadAmount, 0, 50, (val) => {
        AlterEngine.alterState.spreadAmount = val;
        AlterEngine.applySpread();
        opts?.renderDrawings?.();
      }, spreadStepAmount, false, formatSpreadVal);
      stepper.style.maxWidth = "130px";

      const unitBtn = el("button", {
        type: "button",
        class: "btn-ghost",
        style: `height: 38px; width: 44px; ${btnStyle}`,
        onclick: () => {
          AlterEngine.alterState.spreadUnit = AlterEngine.alterState.spreadUnit === "in" ? "cm" : "in";
          AlterEngine.applySpread();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [AlterEngine.alterState.spreadUnit]);

      // Angle direct input styled like project view
      const angleInput = el("input", {
        type: "text",
        value: AlterEngine.getSlashAngle().toString(),
        class: "technical-input angle-input",
        style: "width: 60px; height: 32px; text-align: center; font-size: 0.8rem; font-weight: 600;",
        oninput: (e: Event) => {
          const val = parseFloat((e.target as HTMLInputElement).value);
          if (!isNaN(val)) {
            AlterEngine.setSlashAngle(val);
            opts?.renderDrawings?.();
          }
        }
      }) as HTMLInputElement;

      const angleRow = el("div", {
        style: "display: flex; align-items: center; gap: 4px; width: 100%;"
      }, [
        angleInput,
        el("span", { style: "font-size: 0.8rem; color: var(--text-muted);" }, ["°"])
      ]);

      // Direction button: Spread vs Overlap
      const dirBtn = el("button", {
        type: "button",
        class: "btn-ghost",
        style: `flex: 1; ${btnStyle}`,
        onclick: () => {
          AlterEngine.alterState.spreadDirection = AlterEngine.alterState.spreadDirection === "add" ? "remove" : "add";
          AlterEngine.applySpread();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [AlterEngine.alterState.spreadDirection === "add" ? "Spread" : "Overlap"]);

      // Type button: Pivot vs Parallel
      const typeBtn = el("button", {
        type: "button",
        class: "btn-ghost",
        style: `flex: 1; ${btnStyle}`,
        onclick: () => {
          AlterEngine.alterState.spreadType = AlterEngine.alterState.spreadType === "pivot" ? "parallel" : "pivot";
          AlterEngine.applySpread();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, [AlterEngine.alterState.spreadType === "pivot" ? "Pivot" : "Parallel"]);

      controls.appendChild(methodBtn);
      controls.appendChild(el("div", { style: "display: flex; gap: 0.5rem; align-items: center; width: 100%;" }, [
        stepper,
        unitBtn
      ]));
      controls.appendChild(angleRow);
      controls.appendChild(el("div", { style: "display: flex; gap: 0.5rem; width: 100%;" }, [
        dirBtn,
        typeBtn
      ]));
      wizardContent.appendChild(controls);
    }

    const wizardActions = el("div", {
      style: "display: flex; justify-content: space-between; align-items: center; margin-top: 0.375rem; pt: 0.25rem;"
    }, [
      el("button", {
        class: "btn-ghost",
        style: "height: 32px; font-size: 0.8rem; padding: 0 0.75rem;",
        onclick: () => {
          AlterEngine.cancelAlteration();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, ["Cancel"]),
      ...(hasSlashLine ? [
        el("button", {
          class: "btn-primary",
          style: "height: 32px; font-size: 0.8rem; padding: 0 0.75rem;",
          onclick: () => {
            AlterEngine.commitAlteration();
            opts?.renderDrawings?.();
            actions.refresh();
          }
        }, ["Apply"])
      ] : [])
    ]);
    wizardContent.appendChild(wizardActions);
    container.appendChild(wizardContent);
  } else if (mode === "bust_adjustment") {
    const btnStyle = "justify-content: center; height: 32px; font-size: 0.8rem; border: 1px solid var(--border-main); border-radius: 8px; background: var(--card-bg); color: var(--text-main); font-weight: 600;";

    const wizardContent = el("div", {
      style: "padding: 0.5rem; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.75rem;"
    }, [
      el("div", { style: "display: flex; align-items: center; justify-content: space-between; font-weight: 600; color: var(--primary);" }, [
        el("span", {}, ["Bust Adjustment"]),
        el("div", { style: "display: flex; gap: 4px; align-items: center;" }, [
          el("button", {
            type: "button",
            class: "btn-ghost icon-only",
            title: "Flip Horizontal",
            onclick: () => {
              AlterEngine.flipBustTemplate();
              opts?.renderDrawings?.();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["flip"])]),
          el("button", {
            type: "button",
            class: "btn-ghost icon-only",
            title: "Flip Vertical",
            onclick: () => {
              AlterEngine.flipBustTemplateVertical();
              opts?.renderDrawings?.();
            }
          }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(90deg)" }, ["flip"])]),
          el("button", {
            type: "button",
            class: "btn-ghost icon-only",
            title: "Rotate 90°",
            onclick: () => {
              AlterEngine.rotateBustTemplate(90);
              opts?.renderDrawings?.();
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["rotate_right"])]),
          el("button", {
            type: "button",
            class: "btn-ghost icon-only",
            title: "Print & Copy Landmark Locations",
            onclick: () => {
              const locs = AlterEngine.getBustLandmarkLocations();
              if (locs) {
                const str = JSON.stringify(locs, null, 2);
                console.log("Bust Landmark Locations:\n" + str);
                navigator.clipboard?.writeText(str).catch(() => {});
              }
            }
          }, [el("span", { class: "material-symbols-rounded" }, ["data_object"])]),
        ])
      ])
    ]);

    const isCm = AlterEngine.alterState.spreadUnit === "cm";
    const unitLabel = isCm ? "cm" : "in";
    const saStep = isCm ? 0.25 : 0.125;
    const spreadStep = isCm ? 0.5 : 0.125;
    const formatVal = (val: number) => AlterEngine.formatFractionOrDecimal(val, AlterEngine.alterState.spreadUnit);

    const saStepper = renderStepper(
      AlterEngine.getBustSeamAllowanceValue(),
      0,
      20,
      (val) => {
        AlterEngine.setBustSeamAllowance(`${val} ${AlterEngine.alterState.spreadUnit}`);
        opts?.renderDrawings?.();
      },
      saStep,
      false,
      formatVal
    );
    saStepper.style.width = "135px";
    saStepper.style.flexShrink = "0";

    const activeVariant = AlterEngine.getBustVariant(AlterEngine.alterState.bustPatternType);
    const variantRow = el("div", { style: "display: flex; flex-wrap: wrap; gap: 4px;" },
      Object.values(AlterEngine.BUST_VARIANTS).map((v) =>
        el("button", {
          type: "button",
          class: "btn-ghost",
          style: `${btnStyle} height: 28px; padding: 0 8px; font-size: 0.7rem; ${v.id === activeVariant.id ? "border-color: var(--primary); color: var(--primary);" : ""}`,
          onclick: () => {
            AlterEngine.setBustPatternType(v.id);
            opts?.renderDrawings?.();
            actions.refresh();
          }
        }, [v.label])
      )
    );
    wizardContent.appendChild(variantRow);

    const saRow = el("div", { style: "display: flex; align-items: center; justify-content: space-between; gap: 0.375rem; width: 100%;" }, [
      el("span", { style: "font-size: 0.75rem; color: var(--text-muted); font-weight: 500; white-space: nowrap;" }, ["Seam Allowance:"]),
      saStepper,
    ]);
    wizardContent.appendChild(saRow);

    if (activeVariant.reminder) {
      wizardContent.appendChild(el("p", { style: "margin: 0; font-size: 0.7rem; color: var(--text-muted); line-height: 1.3;" }, [activeVariant.reminder]));
    }

    if (activeVariant.id === "darted" || activeVariant.id === "waist_darted") {
      const trueDartCheckbox = el("input", {
        type: "checkbox",
        style: "cursor: pointer; width: 14px; height: 14px; accent-color: var(--primary);",
        onchange: (e: any) => {
          AlterEngine.alterState.autoTrueDart = e.target.checked;
          AlterEngine.applyBustAdjust();
          opts?.renderDrawings?.();
        }
      }) as HTMLInputElement;
      trueDartCheckbox.checked = AlterEngine.alterState.autoTrueDart ?? true;

      const trueDartRow = el("label", { style: "display: flex; align-items: center; gap: 0.375rem; font-size: 0.75rem; color: var(--text-muted); cursor: pointer; user-select: none;" }, [
        trueDartCheckbox,
        "Auto-true dart seam",
      ]);
      wizardContent.appendChild(trueDartRow);
    }

    const controls = el("div", { style: "display: flex; flex-direction: column; gap: 0.5rem;" });

    const spreadStepper = renderStepper(
      AlterEngine.alterState.spreadAmount,
      0,
      50,
      (val) => {
        AlterEngine.alterState.spreadAmount = val;
        AlterEngine.applyBustAdjust();
        opts?.renderDrawings?.();
      },
      spreadStep,
      false,
      formatVal
    );
    spreadStepper.style.width = "135px";
    spreadStepper.style.flexShrink = "0";

    const spreadRow = el("div", { style: "display: flex; align-items: center; justify-content: space-between; gap: 0.375rem; width: 100%;" }, [
      el("span", { style: "font-size: 0.75rem; color: var(--text-muted); font-weight: 500; white-space: nowrap;" }, ["Adjustment:"]),
      spreadStepper,
    ]);
    controls.appendChild(spreadRow);

    const dirBtn = el("button", {
      type: "button",
      class: "btn-ghost",
      style: `flex: 1; ${btnStyle}`,
      onclick: () => {
        AlterEngine.alterState.spreadDirection = AlterEngine.alterState.spreadDirection === "add" ? "remove" : "add";
        AlterEngine.applyBustAdjust();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    }, [AlterEngine.alterState.spreadDirection === "remove" ? "Overlap (SBA)" : "Spread (FBA)"]);

    const unitBtn = el("button", {
      type: "button",
      class: "btn-ghost",
      style: `height: 32px; width: 44px; ${btnStyle}`,
      title: "Toggle measurement unit (in / cm)",
      onclick: () => {
        const isInch = AlterEngine.alterState.spreadUnit === "in";
        AlterEngine.alterState.spreadUnit = isInch ? "cm" : "in";
        if (isInch) {
          AlterEngine.alterState.spreadAmount = Number((AlterEngine.alterState.spreadAmount * 2.54).toFixed(1));
        } else {
          AlterEngine.alterState.spreadAmount = Number((AlterEngine.alterState.spreadAmount / 2.54).toFixed(2));
        }
        AlterEngine.applyBustAdjust();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    }, [AlterEngine.alterState.spreadUnit]);

    const dirRow = el("div", { style: "display: flex; gap: 0.375rem; width: 100%;" }, [
      dirBtn,
      unitBtn
    ]);
    controls.appendChild(dirRow);

    wizardContent.appendChild(controls);

    const wizardActions = el("div", {
      style: "display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.25rem;"
    }, [
      el("button", {
        class: "btn-ghost",
        style: "height: 32px; font-size: 0.8rem; padding: 0 0.75rem;",
        onclick: () => {
          AlterEngine.cancelAlteration();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, ["Cancel"]),
      el("button", {
        class: "btn-primary",
        style: "height: 32px; font-size: 0.8rem; padding: 0 0.75rem;",
        onclick: () => {
          AlterEngine.commitBustAlteration();
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }, ["Apply"])
    ]);
    wizardContent.appendChild(wizardActions);

    container.appendChild(wizardContent);
  } else {
    const activeLayer = Engine.getActiveLayer();
    const isAltered = activeLayer && (activeLayer.data?.isAlteredLayer || activeLayer.name?.endsWith(" (Altered)"));

    if (isAltered) {
      const record = activeLayer.data?.alterationRecord;
      const typeLabel = record?.type === "slash_spread" ? "Slash & Spread" : "Bust Adjustment";
      const detailLabel = record
        ? `${record.spreadDirection === "remove" ? "Overlap" : "Spread"} ${record.spreadAmount} ${record.spreadUnit}`
        : "Applied";

      const btnSmall = "height: 28px; font-size: 0.75rem; padding: 0 0.5rem; display: flex; align-items: center; gap: 4px; border-radius: var(--radius); cursor: pointer;";

      const card = el("div", {
        style: "display: flex; flex-direction: column; gap: 0.375rem; padding: 0.5rem; margin: 0.375rem 0.5rem; background: var(--bg-hover); border: 1px solid var(--border-main); border-radius: var(--radius);"
      }, [
        el("div", { style: "display: flex; align-items: center; justify-content: space-between;" }, [
          el("div", { style: "display: flex; align-items: center; gap: 0.375rem;" }, [
            el("span", { class: "material-symbols-rounded", style: "font-size: 16px; color: var(--primary);" }, [record?.type === "slash_spread" ? "call_split" : "tune"]),
            el("strong", { style: "font-size: 0.8rem; color: var(--text-main);" }, [typeLabel]),
          ]),
          el("span", { style: "font-size: 0.7rem; color: var(--text-muted); font-weight: 500;" }, [detailLabel])
        ]),
        el("div", { style: "display: flex; gap: 0.375rem; justify-content: flex-end; margin-top: 0.25rem;" }, [
          el("button", {
            class: "btn-ghost",
            style: `${btnSmall} border: 1px solid var(--border-main); background: var(--card-bg); color: var(--text-main);`,
            title: "Revert this alteration",
            onclick: () => {
              AlterEngine.revertAlteration(activeLayer);
              opts?.renderDrawings?.();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded", style: "font-size: 14px;" }, ["undo"]),
            "Revert"
          ]),
          el("button", {
            class: "btn-primary",
            style: `${btnSmall}`,
            title: "Reopen and update this alteration",
            onclick: () => {
              AlterEngine.reopenAlteration(activeLayer);
              opts?.renderDrawings?.();
              actions.refresh();
            }
          }, [
            el("span", { class: "material-symbols-rounded", style: "font-size: 14px;" }, ["edit"]),
            "Edit"
          ])
        ])
      ]);

      container.appendChild(card);
    } else {
      container.appendChild(el("div", {
        style: "padding: 0.5rem; text-align: center; color: var(--text-muted); font-size: 0.7rem;"
      }, ["Click + to add an alteration."]));
    }
  }

  return container;
}

