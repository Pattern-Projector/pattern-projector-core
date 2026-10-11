import { el } from "@/lib/dom";
import * as Engine from "@/views/edit/engine";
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
      panel.replaceWith(renderGroupsPanel(opts));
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
    }, ["chevron_left"])
  ]);

  if (isCollapsed) {
    const collapsedPanel = el("div", {
      class: "arrange-groups-panel",
      style: `
        width: 100%; flex-shrink: 0;
        background: var(--bg-panel); border-right: 1px solid var(--border);
        display: flex; flex-direction: column; align-items: center; z-index: 20;
        user-select: none; height: 100%; padding: 0.5rem 0;
      `
    }, [
      collapseBtn
    ]);
    return collapsedPanel;
  }

  const header = el("div", {
    style: `display: flex; align-items: center; justify-content: space-between; padding: 0.5rem; border-bottom: 1px solid var(--border);`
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
        actions.refresh();
      }
    }) as HTMLInputElement;
    selectAllCheckbox.checked = allChecked;
    selectAllCheckbox.indeterminate = !allChecked && someChecked;

    header.prepend(selectAllCheckbox);

    groupRows = reversedLayers.map((layer, idx) => {
      const isActive = layer === activeLayer;
      const isSelected = Engine.settings.selectedLayerNames?.includes(layer.name) ?? false;
      
      const startRenaming = (spanEl: HTMLElement) => {
        const input = el("input", {
          type: "text",
          value: layer.name || `Group ${layers.length - 1 - idx}`,
          style: "flex: 1; min-width: 0; font-size: 0.75rem; padding: 2px 4px; border: 1px solid var(--primary); border-radius: var(--radius); background: var(--bg-surface, #fff); color: var(--text); outline: none;",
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
        style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; ${!layer.visible ? "opacity: 0.4;" : ""}`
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
        title: "Select Group for Transform/Drag",
        style: "cursor: pointer; width: 14px; height: 14px; accent-color: var(--primary);",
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
          actions.refresh();
        }
      }, [
        activeBadge,
        groupCheckbox,
        nameSpan,
        
        el("button", {
          style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);",
          title: "Toggle Visibility",
          onclick: (e: Event) => {
            e.stopPropagation();
            Engine.pushHistory();
            layer.visible = !layer.visible;
            Engine.saveSettings();
            actions.refresh();
          }
        }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, [layer.visible ? "visibility" : "visibility_off"])]),
        
        el("button", {
          style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted);",
          title: "Delete Group",
          onclick: async (e: Event) => {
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

  const panel = el("div", {
    class: "arrange-groups-panel",
    style: `
      width: 100%; flex-shrink: 0;
      background: var(--bg-panel); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; z-index: 20;
      user-select: none;
      height: 100%;
    `
  }, [
    fileInput,
    header,
    el("div", {
      style: "flex: 1; overflow-y: auto; padding: 0.25rem 0; display: flex; flex-direction: column; gap: 2px;"
    }, groupRows)
  ]);

  return panel;
}
