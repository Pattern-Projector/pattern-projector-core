import { el, showToast } from "@/lib/dom";
import { state } from "@/state";
import * as Engine from "@/views/edit/engine";
import * as AlterEngine from "@/views/edit/alter-engine";
import { renderStepper } from "@/components/stepper";
import { confirm } from "@/components/modal";
import { parseDistanceToPixels } from "@/lib/math/geometry";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { PdfPageSize, PdfTilingStyle, PdfOrientation } from "@/lib/pdf-export";
import paper from "paper";

export interface EditPanelOptions {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  renderDrawings?: () => void;
}
export type GroupsPanelOptions = EditPanelOptions;

export function renderPanel(opts?: EditPanelOptions): HTMLElement {
  const isCollapsed = opts?.isCollapsed ?? false;
  const currentStates = loadPanelSectionStates();
  isGroupsSectionOpen = currentStates.groups;
  isFabricLayoutSectionOpen = currentStates.fabricLayout;
  isAlterationsSectionOpen = currentStates.alterations;
  isHistorySectionOpen = currentStates.history;
  isExportSectionOpen = currentStates.export;

  const actions = {
    refresh: () => {
      const nextPanel = renderPanel(opts);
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

            // Center on fabric if set
            if (Engine.settings.fabricDimensions.width > 0 && Engine.settings.fabricDimensions.length > 0) {
              item.position = new Engine.paperScope!.Point(
                (Engine.settings.fabricDimensions.width * 96) / 2,
                (Engine.settings.fabricDimensions.length * 96) / 2
              );
            }

            Engine.unpackImportedSvgLayers(item, file.name);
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
    const layoutCollapsedBtn = el("button", {
      class: "btn-icon-sm",
      title: "Fabric Layout",
      onclick: () => {
        if (opts?.onToggleCollapse) opts.onToggleCollapse();
        isFabricLayoutSectionOpen = true;
        savePanelSectionStates();
      },
      style: "width: 24px; height: 24px; margin-top: 0.5rem; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["dashboard"])
    ]);

    const alterCollapsedBtn = el("button", {
      class: "btn-icon-sm",
      title: "Alterations",
      onclick: () => {
        if (opts?.onToggleCollapse) opts.onToggleCollapse();
        isAlterationsSectionOpen = true;
        savePanelSectionStates();
        isActionMenuOpen = true;
      },
      style: "width: 24px; height: 24px; margin-top: 0.25rem; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["auto_fix_high"])
    ]);

    const exportCollapsedBtn = el("button", {
      class: "btn-icon-sm",
      title: "Export",
      onclick: () => {
        if (opts?.onToggleCollapse) opts.onToggleCollapse();
        isExportSectionOpen = true;
        savePanelSectionStates();
      },
      style: "width: 24px; height: 24px; margin-top: 0.25rem; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["download"])
    ]);

    const historyCollapsedBtn = el("button", {
      class: "btn-icon-sm",
      title: "History",
      onclick: () => {
        if (opts?.onToggleCollapse) opts.onToggleCollapse();
        isHistorySectionOpen = true;
        savePanelSectionStates();
      },
      style: "width: 24px; height: 24px; margin-top: auto; margin-bottom: 0.5rem; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
    }, [
      el("span", { class: "material-symbols-rounded", style: "font-size: 18px;" }, ["history"])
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
      layoutCollapsedBtn,
      alterCollapsedBtn,
      exportCollapsedBtn,
      historyCollapsedBtn
    ]);
    return collapsedPanel;
  }

  const groupsToggleBtn = el("button", {
    class: "btn-icon-sm",
    style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); padding: 0;",
    onclick: (e: Event) => {
      e.stopPropagation();
      isGroupsSectionOpen = !isGroupsSectionOpen;
      savePanelSectionStates();
      actions.refresh();
    }
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: "font-size: 16px;"
    }, [isGroupsSectionOpen ? "keyboard_arrow_down" : "keyboard_arrow_right"])
  ]);

  const header = el("div", {
    style: `display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--border-main); background: var(--bg-header);`
  }, [
    el("div", {
      style: "display: flex; align-items: center; gap: 0.25rem; cursor: pointer;",
      onclick: () => {
        isGroupsSectionOpen = !isGroupsSectionOpen;
        savePanelSectionStates();
        actions.refresh();
      }
    }, [
      collapseBtn,
      groupsToggleBtn,
      el("span", { style: "font-weight: 600; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);" }, ["Groups"])
    ]),
    el("div", { style: "display: flex; gap: 0.25rem;" }, [
      el("button", {
        class: "btn-icon-sm",
        title: "Import SVG",
        onclick: () => fileInput.click(),
        style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["file_open"])]),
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
        style: "width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);"
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["add"])]),
    ])
  ]);

  let groupRows: HTMLElement[] = [];
  
  if (Engine.paperScope && Engine.paperScope.project) {
    const layers = Engine.paperScope.project.layers.filter(l => l.name !== "Background");
    const reversedLayers = [...layers].reverse(); // display top-down
    const activeLayer = Engine.getActiveLayer();

    groupRows = reversedLayers.map((layer, idx) => {
      const isActive = layer === activeLayer;
      const isVisible = Engine.isLayerVisible(layer);
      
      const startRenaming = (spanEl: HTMLElement) => {
        const input = el("input", {
          type: "text",
          value: layer.name || `Group ${layers.length - 1 - idx}`,
          style: "flex: 1; min-width: 0; font-size: 0.75rem; padding: 2px 4px; border: 1px solid var(--primary); border-radius: var(--radius); background: var(--card-bg); color: var(--text-main); outline: none;",
          onclick: (e: Event) => e.stopPropagation(),
          ondblclick: (e: Event) => e.stopPropagation()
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
            if (layer === Engine.getActiveLayer()) {
              Engine.settings.activeLayerName = newName;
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
        style: `flex: 1; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; ${!isVisible ? "opacity: 0.4;" : ""}`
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

      const activeBadge = el("span", {
        class: "active-badge",
        title: isActive ? "Active group (new items added here)" : "Click row to set active",
        style: `width: 6px; height: 6px; border-radius: 50%; background: ${isActive ? "var(--primary)" : "transparent"}; flex-shrink: 0;`
      });

      const row = el("div", {
        class: "group-row",
        style: `
          display: flex; align-items: center; gap: 0.375rem; padding: 0.375rem 0.5rem;
          cursor: pointer; border-radius: var(--radius); margin: 0 0.25rem;
          transition: background 0.15s;
          ${isActive ? "background: color-mix(in srgb, var(--primary) 20%, transparent); outline: 1px solid var(--primary);" : ""}
        `,
        onclick: () => {
          if (layer !== Engine.getActiveLayer()) {
            Engine.pushHistory();
            layer.activate();
            Engine.settings.activeLayerName = layer.name;
            Engine.saveSettings();
            opts?.renderDrawings?.();
            const listEl = row.closest(".groups-list");
            if (listEl) {
              listEl.querySelectorAll(".group-row").forEach(r => {
                (r as HTMLElement).style.background = "";
                (r as HTMLElement).style.outline = "";
                const badge = r.querySelector(".active-badge") as HTMLElement;
                if (badge) badge.style.background = "transparent";
              });
            }
            row.style.background = "color-mix(in srgb, var(--primary) 20%, transparent)";
            row.style.outline = "1px solid var(--primary)";
            activeBadge.style.background = "var(--primary)";
          }
        }
      }, [
        activeBadge,
        nameSpan,
        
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

  const groupsBody = el("div", {
    class: "groups-list",
    style: `padding: 0.25rem 0; display: ${isGroupsSectionOpen ? "flex" : "none"}; flex-direction: column; gap: 2px;`
  }, groupRows.length > 0 ? groupRows : [
    el("div", { style: "padding: 0.5rem; text-align: center; color: var(--text-muted); font-size: 0.7rem;" }, ["No groups"])
  ]);

  const groupsSection = el("div", {
    class: "groups-sidebar-section",
    style: "display: flex; flex-direction: column;"
  }, [header, groupsBody]);

  const fabricLayoutSection = renderFabricLayoutSection(actions, opts);
  const alterationsSection = renderAlterationsSection(actions, opts);
  const exportSection = renderExportSection(actions);
  const historySection = renderHistorySection(actions, opts);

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
    el("div", {
      style: "flex: 1; overflow-y: auto; display: flex; flex-direction: column;"
    }, [
      groupsSection,
      fabricLayoutSection,
      alterationsSection,
      exportSection,
      historySection
    ])
  ]);

  return panel;
}

function loadPanelSectionStates(): { groups: boolean; fabricLayout: boolean; alterations: boolean; history: boolean; export: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.EDIT_PANEL_SECTIONS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        groups: typeof parsed.groups === "boolean" ? parsed.groups : true,
        fabricLayout: typeof parsed.fabricLayout === "boolean" ? parsed.fabricLayout : false,
        alterations: typeof parsed.alterations === "boolean" ? parsed.alterations : false,
        history: typeof parsed.history === "boolean" ? parsed.history : false,
        export: typeof parsed.export === "boolean" ? parsed.export : false,
      };
    }
  } catch {}
  return {
    groups: true,
    fabricLayout: false,
    alterations: false,
    history: false,
    export: false,
  };
}

function savePanelSectionStates() {
  try {
    localStorage.setItem(
      STORAGE_KEYS.EDIT_PANEL_SECTIONS,
      JSON.stringify({
        groups: isGroupsSectionOpen,
        fabricLayout: isFabricLayoutSectionOpen,
        alterations: isAlterationsSectionOpen,
        history: isHistorySectionOpen,
        export: isExportSectionOpen,
      })
    );
  } catch {}
}

const initialSectionStates = loadPanelSectionStates();
let isGroupsSectionOpen = initialSectionStates.groups;
let isFabricLayoutSectionOpen = initialSectionStates.fabricLayout;
let isAlterationsSectionOpen = initialSectionStates.alterations;
let isHistorySectionOpen = initialSectionStates.history;
let isExportSectionOpen = initialSectionStates.export;
let exportFormat: "svg" | "pdf" = "svg";
let exportPageSize: PdfPageSize = "a4";
let exportTilingStyle: PdfTilingStyle = "trimless";
let exportOrientation: PdfOrientation = "portrait";
let exportFileName = "";
let loadAfterExport = false;
let isActionMenuOpen = false;

function renderFabricLayoutSection(
  actions: { refresh: () => void },
  opts?: GroupsPanelOptions
): HTMLElement {
  const toggleBtn = el("button", {
    class: "btn-icon-sm",
    style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); padding: 0;",
    onclick: (e: Event) => {
      e.stopPropagation();
      isFabricLayoutSectionOpen = !isFabricLayoutSectionOpen;
      savePanelSectionStates();
      actions.refresh();
    }
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: "font-size: 16px;"
    }, [isFabricLayoutSectionOpen ? "keyboard_arrow_down" : "keyboard_arrow_right"])
  ]);

  const layoutHeader = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.5rem; border-top: 1px solid var(--border-main); border-bottom: 1px solid var(--border-main); background: var(--bg-header);"
  }, [
    el("div", {
      style: "display: flex; align-items: center; gap: 0.25rem; cursor: pointer;",
      onclick: () => {
        isFabricLayoutSectionOpen = !isFabricLayoutSectionOpen;
        savePanelSectionStates();
        actions.refresh();
      }
    }, [
      toggleBtn,
      el("span", {
        style: "font-weight: 600; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);"
      }, ["Fabric Layout"])
    ])
  ]);

  const container = el("div", {
    class: "fabric-layout-sidebar-section",
    style: "display: flex; flex-direction: column;"
  }, [layoutHeader]);

  if (!isFabricLayoutSectionOpen) {
    return container;
  }

  const fab = Engine.settings.fabricDimensions;
  const crossAxis = fab.crossGrainAxis || "width";
  const isDirectional = !!fab.directional;
  const isMulti = !!Engine.settings.layoutMultiSelect;

  const widthInput = el("input", {
    type: "number",
    value: String(fab.width ?? 0),
    min: "0",
    step: "any",
    style: "width: 100%; box-sizing: border-box; font-size: 0.75rem; padding: 3px 5px; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); color: var(--text-main); outline: none; text-align: center;",
    onchange: (e: Event) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      if (!isNaN(val) && val >= 0) {
        Engine.pushHistory();
        Engine.settings.fabricDimensions.width = val;
        Engine.saveSettings();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    }
  }) as HTMLInputElement;

  const lengthInput = el("input", {
    type: "number",
    value: String(fab.length ?? 0),
    min: "0",
    step: "any",
    style: "width: 100%; box-sizing: border-box; font-size: 0.75rem; padding: 3px 5px; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); color: var(--text-main); outline: none; text-align: center;",
    onchange: (e: Event) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      if (!isNaN(val) && val >= 0) {
        Engine.pushHistory();
        Engine.settings.fabricDimensions.length = val;
        Engine.saveSettings();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
    }
  }) as HTMLInputElement;

  const unitBtn = el("button", {
    type: "button",
    style: "height: 25px; padding: 0 0.5rem; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); cursor: pointer; color: var(--text-main); font-size: 0.75rem; font-weight: 600;",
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
      opts?.renderDrawings?.();
      actions.refresh();
    }
  }, [fab.unit || "in"]);

  const dimensionsRow = el("div", {
    style: "display: flex; gap: 6px; align-items: flex-end;"
  }, [
    el("div", { style: "flex: 1; display: flex; flex-direction: column; gap: 2px;" }, [
      el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Width"]),
      widthInput
    ]),
    el("div", { style: "flex: 1; display: flex; flex-direction: column; gap: 2px;" }, [
      el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Length"]),
      lengthInput
    ]),
    el("div", { style: "display: flex; flex-direction: column; gap: 2px;" }, [
      el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Unit"]),
      unitBtn
    ])
  ]);

  const multiSelectBtn = el("button", {
    class: `btn-ghost ${isMulti ? "active" : ""}`,
    style: `width: 100%; display: flex; align-items: center; justify-content: flex-start; gap: 6px; font-size: 0.72rem; padding: 4px 6px; border: 1px solid var(--border-main); border-radius: var(--radius); text-align: left; ${isMulti ? "background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); font-weight: 600;" : ""}`,
    title: "Touch Multi-Select: Tap pieces on canvas to add/remove from selection",
    onclick: () => {
      Engine.settings.layoutMultiSelect = !Engine.settings.layoutMultiSelect;
      Engine.saveSettings();
      actions.refresh();
    }
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["checklist"]),
    "Multi-Select"
  ]);

  const crossGrainBtn = el("button", {
    class: "btn-ghost",
    style: "width: 100%; display: flex; align-items: center; justify-content: flex-start; gap: 6px; font-size: 0.72rem; padding: 4px 6px; border: 1px solid var(--border-main); border-radius: var(--radius); text-align: left;",
    title: "Choose which fabric dimension is the Cross-Grain (selvedge-to-selvedge width)",
    onclick: () => {
      Engine.pushHistory();
      fab.crossGrainAxis = crossAxis === "width" ? "length" : "width";
      Engine.saveSettings();
      opts?.renderDrawings?.();
      actions.refresh();
    }
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["swap_horiz"]),
    crossAxis === "width" ? "Cross-Grain: Width" : "Cross-Grain: Length"
  ]);

  const directionalBtn = el("button", {
    class: `btn-ghost ${isDirectional ? "active" : ""}`,
    style: `width: 100%; display: flex; align-items: center; justify-content: flex-start; gap: 6px; font-size: 0.72rem; padding: 4px 6px; border: 1px solid var(--border-main); border-radius: var(--radius); text-align: left; ${isDirectional ? "background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); font-weight: 600;" : ""}`,
    title: "Directional / Nap: Force all pieces to keep top-to-bottom orientation (no 180° flip)",
    onclick: () => {
      Engine.pushHistory();
      fab.directional = !isDirectional;
      Engine.saveSettings();
      opts?.renderDrawings?.();
      actions.refresh();
    }
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["south"]),
    "Directional / Nap"
  ]);

  const snapBtn = el("button", {
    class: "btn-ghost",
    style: "width: 100%; display: flex; align-items: center; justify-content: flex-start; gap: 6px; font-size: 0.72rem; padding: 4px 6px; border: 1px solid var(--border-main); border-radius: var(--radius); text-align: left;",
    title: "Rotate selected piece(s) to align parallel with fabric grainline",
    onclick: () => {
      Engine.snapSelectedPiecesToGrain();
      opts?.renderDrawings?.();
      actions.refresh();
    }
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["straighten"]),
    "Snap to Grain"
  ]);

  const autofitBtn = el("button", {
    class: "btn-primary",
    style: "width: 100%; height: 28px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 0.75rem; font-weight: 600;",
    title: "Automatically pack all visible, unlocked pieces inside the fabric rectangle without flipping and respecting grainlines/arrows",
    onclick: () => {
      const res = Engine.autofitPieces();
      opts?.renderDrawings?.();
      actions.refresh();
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
  ]);

  const body = el("div", {
    class: "fabric-layout-body",
    style: "padding: 0.5rem; display: flex; flex-direction: column; gap: 0.4rem;"
  }, [
    dimensionsRow,
    multiSelectBtn,
    crossGrainBtn,
    directionalBtn,
    snapBtn,
    autofitBtn
  ]);

  container.appendChild(body);
  return container;
}

function renderAlterationsSection(
  actions: { refresh: () => void },
  opts?: GroupsPanelOptions
): HTMLElement {
  const mode = AlterEngine.alterState.mode;

  const toggleBtn = el("button", {
    class: "btn-icon-sm",
    style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); padding: 0;",
    onclick: (e: Event) => {
      e.stopPropagation();
      isAlterationsSectionOpen = !isAlterationsSectionOpen;
      savePanelSectionStates();
      actions.refresh();
    }
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: "font-size: 16px;"
    }, [isAlterationsSectionOpen ? "keyboard_arrow_down" : "keyboard_arrow_right"])
  ]);

  const alterHeader = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.5rem; border-top: 1px solid var(--border-main); border-bottom: 1px solid var(--border-main); background: var(--bg-header);"
  }, [
    el("div", {
      style: "display: flex; align-items: center; gap: 0.25rem; cursor: pointer;",
      onclick: () => {
        isAlterationsSectionOpen = !isAlterationsSectionOpen;
        savePanelSectionStates();
        actions.refresh();
      }
    }, [
      toggleBtn,
      el("span", {
        style: "font-weight: 600; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);"
      }, ["Alterations"])
    ]),
    el("button", {
      class: "btn-icon-sm",
      title: "Add Alteration",
      onclick: (e: Event) => {
        e.stopPropagation();
        isAlterationsSectionOpen = true;
        savePanelSectionStates();
        isActionMenuOpen = !isActionMenuOpen;
        actions.refresh();
      },
      style: `width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: ${isActionMenuOpen ? "var(--bg-hover)" : "none"}; cursor: pointer; color: var(--text-muted); border-radius: var(--radius);`
    }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["add"])])
  ]);

  const container = el("div", {
    class: "alterations-sidebar-section",
    style: "display: flex; flex-direction: column;"
  }, [alterHeader]);

  if (!isAlterationsSectionOpen) {
    return container;
  }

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
          isAlterationsSectionOpen = true;
          savePanelSectionStates();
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
          isAlterationsSectionOpen = true;
          savePanelSectionStates();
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
      el("div", { style: "display: flex; align-items: center; justify-content: space-between; font-weight: 600; color: var(--text-main);" }, [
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

    const saUnit = AlterEngine.getBustSeamAllowanceUnit();
    const isCmSa = saUnit === "cm";
    const saStep = isCmSa ? 0.25 : 0.125;
    const formatSaVal = (val: number) => AlterEngine.formatFractionOrDecimal(val, saUnit);

    const isCmSpread = AlterEngine.alterState.spreadUnit === "cm";
    const spreadStep = isCmSpread ? 0.5 : 0.125;
    const formatSpreadVal = (val: number) => AlterEngine.formatFractionOrDecimal(val, AlterEngine.alterState.spreadUnit);

    const saStepper = renderStepper(
      AlterEngine.getBustSeamAllowanceValue(),
      0,
      20,
      (val) => {
        AlterEngine.setBustSeamAllowance(`${val} ${AlterEngine.getBustSeamAllowanceUnit()}`);
        opts?.renderDrawings?.();
      },
      saStep,
      false,
      formatSaVal
    );
    saStepper.style.flex = "1";
    saStepper.style.maxWidth = "none";

    const saUnitBtn = el("button", {
      type: "button",
      class: "btn-ghost",
      style: `${btnStyle} height: 38px; width: 44px; flex-shrink: 0;`,
      title: "Toggle seam allowance unit (in / cm)",
      onclick: () => {
        const isInch = AlterEngine.getBustSeamAllowanceUnit() === "in";
        const currentVal = AlterEngine.getBustSeamAllowanceValue();
        if (isInch) {
          const cmVal = Number((currentVal * 2.54).toFixed(1));
          AlterEngine.setBustSeamAllowanceUnit("cm");
          AlterEngine.setBustSeamAllowance(`${cmVal} cm`);
        } else {
          const inVal = Number((currentVal / 2.54).toFixed(3));
          AlterEngine.setBustSeamAllowanceUnit("in");
          AlterEngine.setBustSeamAllowance(`${inVal} in`);
        }
        opts?.renderDrawings?.();
        actions.refresh();
      }
    }, [saUnit]);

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

    const saRow = el("div", { style: "display: flex; flex-direction: column; gap: 0.25rem; width: 100%;" }, [
      el("span", { style: "font-size: 0.75rem; color: var(--text-muted); font-weight: 500;" }, ["Seam Allowance:"]),
      el("div", { style: "display: flex; gap: 0.375rem; align-items: center; width: 100%;" }, [
        saStepper,
        saUnitBtn
      ]),
    ]);
    wizardContent.appendChild(saRow);

    if (activeVariant.reminder) {
      wizardContent.appendChild(el("p", { style: "margin: 0; font-size: 0.7rem; color: var(--text-muted); line-height: 1.3;" }, [activeVariant.reminder]));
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
      formatSpreadVal
    );
    spreadStepper.style.flex = "1";
    spreadStepper.style.maxWidth = "none";

    const spreadUnitBtn = el("button", {
      type: "button",
      class: "btn-ghost",
      style: `${btnStyle} height: 38px; width: 44px; flex-shrink: 0;`,
      title: "Toggle adjustment unit (in / cm)",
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

    const spreadRow = el("div", { style: "display: flex; flex-direction: column; gap: 0.25rem; width: 100%;" }, [
      el("span", { style: "font-size: 0.75rem; color: var(--text-muted); font-weight: 500;" }, ["Adjustment:"]),
      el("div", { style: "display: flex; gap: 0.375rem; align-items: center; width: 100%;" }, [
        spreadStepper,
        spreadUnitBtn
      ]),
    ]);
    controls.appendChild(spreadRow);

    const dirBtn = el("button", {
      type: "button",
      class: "btn-ghost",
      style: `width: 100%; ${btnStyle}`,
      onclick: () => {
        AlterEngine.alterState.spreadDirection = AlterEngine.alterState.spreadDirection === "add" ? "remove" : "add";
        AlterEngine.applyBustAdjust();
        opts?.renderDrawings?.();
        actions.refresh();
      }
    }, [AlterEngine.alterState.spreadDirection === "remove" ? "Overlap (SBA)" : "Spread (FBA)"]);

    controls.appendChild(dirBtn);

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
              isAlterationsSectionOpen = true;
              savePanelSectionStates();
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
    }
  }

  return container;
}

function renderHistorySection(
  actions: { refresh: () => void },
  opts?: GroupsPanelOptions
): HTMLElement {
  const toggleBtn = el("button", {
    class: "btn-icon-sm",
    style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); padding: 0;",
    onclick: (e: Event) => {
      e.stopPropagation();
      isHistorySectionOpen = !isHistorySectionOpen;
      savePanelSectionStates();
      actions.refresh();
    }
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: "font-size: 16px;"
    }, [isHistorySectionOpen ? "keyboard_arrow_down" : "keyboard_arrow_right"])
  ]);

  const historyHeader = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.5rem; border-top: 1px solid var(--border-main); border-bottom: 1px solid var(--border-main); background: var(--bg-header);"
  }, [
    el("div", {
      style: "display: flex; align-items: center; gap: 0.25rem; cursor: pointer;",
      onclick: () => {
        isHistorySectionOpen = !isHistorySectionOpen;
        savePanelSectionStates();
        actions.refresh();
      }
    }, [
      toggleBtn,
      el("span", {
        style: "font-weight: 600; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);"
      }, ["History"])
    ]),
    el("div", { style: "display: flex; gap: 0.25rem; align-items: center;" }, [
      el("button", {
        class: `btn-icon-sm ${!Engine.canUndo() ? "disabled" : ""}`,
        title: "Undo (⌘Z / ⌘U)",
        disabled: !Engine.canUndo(),
        onclick: (e: Event) => {
          e.stopPropagation();
          if (AlterEngine.alterState.mode !== "none") {
            AlterEngine.cancelAlteration();
            opts?.renderDrawings?.();
            actions.refresh();
          } else if (Engine.undo()) {
            opts?.renderDrawings?.();
            actions.refresh();
          }
        },
        style: `width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); opacity: ${Engine.canUndo() ? "1" : "0.35"};`
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["undo"])]),
      el("button", {
        class: `btn-icon-sm ${!Engine.canRedo() ? "disabled" : ""}`,
        title: "Redo (⌘⇧Z / Ctrl+Y)",
        disabled: !Engine.canRedo(),
        onclick: (e: Event) => {
          e.stopPropagation();
          if (Engine.redo()) {
            opts?.renderDrawings?.();
            actions.refresh();
          }
        },
        style: `width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); border-radius: var(--radius); opacity: ${Engine.canRedo() ? "1" : "0.35"};`
      }, [el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["redo"])])
    ])
  ]);

  const historyList = Engine.getHistoryList();
  const currentIdx = historyList.findIndex(i => i.isCurrent);

  const historyRows = historyList.map((item) => {
    const isFuture = currentIdx >= 0 && item.index > currentIdx;
    return el("div", {
      class: "history-row",
      style: `
        display: flex; align-items: center; gap: 6px; padding: 3px 6px; font-size: 0.72rem;
        cursor: pointer; border-radius: var(--radius); transition: background 0.15s; margin: 1px 0.25rem;
        ${item.isCurrent
          ? "background: color-mix(in srgb, var(--primary) 15%, transparent); font-weight: 600; color: var(--primary); outline: 1px solid var(--primary);"
          : isFuture
            ? "opacity: 0.45; color: var(--text-muted);"
            : "color: var(--text-main);"}
      `,
      onclick: () => {
        if (Engine.goToHistoryIndex(item.index)) {
          opts?.renderDrawings?.();
          actions.refresh();
        }
      }
    }, [
      el("span", {
        class: "material-symbols-rounded",
        style: `font-size: 14px; opacity: ${item.isCurrent ? "1" : "0.7"}; color: ${item.isCurrent ? "var(--primary)" : "inherit"}; flex-shrink: 0;`
      }, [item.isCurrent ? "radio_button_checked" : "history"]),
      el("span", {
        style: "flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
      }, [item.label])
    ]);
  });

  const body = el("div", {
    class: "history-list-container",
    style: `display: ${isHistorySectionOpen ? "flex" : "none"}; flex-direction: column; gap: 1px; padding: 0.25rem 0; max-height: 140px; overflow-y: auto;`
  }, historyRows.length > 0 ? historyRows : [
    el("div", { style: "padding: 0.5rem; text-align: center; color: var(--text-muted); font-size: 0.7rem;" }, ["No history"])
  ]);

  return el("div", {
    class: "history-sidebar-section",
    style: "display: flex; flex-direction: column;"
  }, [historyHeader, body]);
}

function renderExportSection(
  actions: { refresh: () => void }
): HTMLElement {
  const toggleBtn = el("button", {
    class: "btn-icon-sm",
    style: "width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; border: none; background: none; cursor: pointer; color: var(--text-muted); padding: 0;",
    onclick: (e: Event) => {
      e.stopPropagation();
      isExportSectionOpen = !isExportSectionOpen;
      savePanelSectionStates();
      actions.refresh();
    }
  }, [
    el("span", {
      class: "material-symbols-rounded",
      style: "font-size: 16px;"
    }, [isExportSectionOpen ? "keyboard_arrow_down" : "keyboard_arrow_right"])
  ]);

  const exportHeader = el("div", {
    style: "display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.5rem; border-top: 1px solid var(--border-main); border-bottom: 1px solid var(--border-main); background: var(--bg-header);"
  }, [
    el("div", {
      style: "display: flex; align-items: center; gap: 0.25rem; cursor: pointer;",
      onclick: () => {
        isExportSectionOpen = !isExportSectionOpen;
        savePanelSectionStates();
        actions.refresh();
      }
    }, [
      toggleBtn,
      el("span", {
        style: "font-weight: 600; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted);"
      }, ["Export"])
    ])
  ]);

  if (!exportFileName) {
    exportFileName = (state.file?.name?.replace(/\.[^/.]+$/, "") || "pattern") + "-edited";
  }

  const nameInput = el("input", {
    type: "text",
    value: exportFileName,
    placeholder: "File name",
    style: "width: 100%; box-sizing: border-box; font-size: 0.75rem; padding: 4px 6px; border: 1px solid var(--border-main); border-radius: var(--radius); background: var(--card-bg); color: var(--text-main); outline: none;",
    oninput: (e: any) => { exportFileName = e.target.value; }
  });

  const formatToggle = el("div", {
    style: "display: flex; gap: 4px; width: 100%;"
  }, [
    el("button", {
      class: exportFormat === "svg" ? "btn-primary" : "btn-ghost",
      style: `flex: 1; height: 26px; font-size: 0.72rem; padding: 0; display: flex; align-items: center; justify-content: center; text-align: center; font-weight: ${exportFormat === "svg" ? "600" : "400"}; ${exportFormat !== "svg" ? "border: 1px solid var(--border-main);" : ""}`,
      onclick: () => { exportFormat = "svg"; actions.refresh(); }
    }, ["SVG"]),
    el("button", {
      class: exportFormat === "pdf" ? "btn-primary" : "btn-ghost",
      style: `flex: 1; height: 26px; font-size: 0.72rem; padding: 0; display: flex; align-items: center; justify-content: center; text-align: center; font-weight: ${exportFormat === "pdf" ? "600" : "400"}; ${exportFormat !== "pdf" ? "border: 1px solid var(--border-main);" : ""}`,
      onclick: () => { exportFormat = "pdf"; actions.refresh(); }
    }, ["PDF"]),
  ]);

  const pdfOptionsContainer = exportFormat === "pdf" ? el("div", {
    style: "display: flex; flex-direction: column; gap: 0.35rem; padding: 0.2rem 0;"
  }, [
    el("div", { style: "display: flex; flex-direction: column; gap: 2px;" }, [
      el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Page Size"]),
      el("div", { style: "display: flex; gap: 4px;" }, [
        el("button", {
          class: exportPageSize === "a4" ? "btn-primary" : "btn-ghost",
          style: `flex: 1; height: 24px; font-size: 0.7rem; padding: 0; ${exportPageSize !== "a4" ? "border: 1px solid var(--border-main);" : ""}`,
          onclick: () => { exportPageSize = "a4"; actions.refresh(); }
        }, ["A4"]),
        el("button", {
          class: exportPageSize === "letter" ? "btn-primary" : "btn-ghost",
          style: `flex: 1; height: 24px; font-size: 0.7rem; padding: 0; ${exportPageSize !== "letter" ? "border: 1px solid var(--border-main);" : ""}`,
          onclick: () => { exportPageSize = "letter"; actions.refresh(); }
        }, ["Letter"]),
        el("button", {
          class: exportPageSize === "a0" ? "btn-primary" : "btn-ghost",
          style: `flex: 1; height: 24px; font-size: 0.7rem; padding: 0; ${exportPageSize !== "a0" ? "border: 1px solid var(--border-main);" : ""}`,
          onclick: () => { exportPageSize = "a0"; actions.refresh(); }
        }, ["A0"]),
        el("button", {
          class: exportPageSize === "all" ? "btn-primary" : "btn-ghost",
          style: `flex: 1; height: 24px; font-size: 0.7rem; padding: 0; ${exportPageSize !== "all" ? "border: 1px solid var(--border-main);" : ""}`,
          onclick: () => { exportPageSize = "all"; actions.refresh(); }
        }, ["Untiled"]),
      ])
    ]),
    ...(exportPageSize !== "all" ? [
      el("div", { style: "display: flex; gap: 6px;" }, [
        el("div", { style: "flex: 1; display: flex; flex-direction: column; gap: 2px;" }, [
          el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Style"]),
          el("div", { style: "display: flex; gap: 2px;" }, [
            el("button", {
              class: exportTilingStyle === "trimless" ? "btn-primary" : "btn-ghost",
              style: `flex: 1; height: 24px; font-size: 0.68rem; padding: 0; ${exportTilingStyle !== "trimless" ? "border: 1px solid var(--border-main);" : ""}`,
              onclick: () => { exportTilingStyle = "trimless"; actions.refresh(); }
            }, ["Trimless"]),
            el("button", {
              class: exportTilingStyle === "trim" ? "btn-primary" : "btn-ghost",
              style: `flex: 1; height: 24px; font-size: 0.68rem; padding: 0; ${exportTilingStyle !== "trim" ? "border: 1px solid var(--border-main);" : ""}`,
              onclick: () => { exportTilingStyle = "trim"; actions.refresh(); }
            }, ["Trim"]),
          ])
        ]),
        el("div", { style: "flex: 1; display: flex; flex-direction: column; gap: 2px;" }, [
          el("span", { style: "font-size: 0.68rem; color: var(--text-muted); font-weight: 600;" }, ["Orientation"]),
          el("div", { style: "display: flex; gap: 2px;" }, [
            el("button", {
              class: exportOrientation === "portrait" ? "btn-primary" : "btn-ghost",
              style: `flex: 1; height: 24px; font-size: 0.68rem; padding: 0; ${exportOrientation !== "portrait" ? "border: 1px solid var(--border-main);" : ""}`,
              onclick: () => { exportOrientation = "portrait"; actions.refresh(); }
            }, ["Portrait"]),
            el("button", {
              class: exportOrientation === "landscape" ? "btn-primary" : "btn-ghost",
              style: `flex: 1; height: 24px; font-size: 0.68rem; padding: 0; ${exportOrientation !== "landscape" ? "border: 1px solid var(--border-main);" : ""}`,
              onclick: () => { exportOrientation = "landscape"; actions.refresh(); }
            }, ["Landscape"]),
          ])
        ])
      ])
    ] : [])
  ]) : null;

  const loadCheckbox = el("input", {
    type: "checkbox",
    checked: loadAfterExport,
    style: "cursor: pointer; margin: 0;",
    onchange: (e: any) => { loadAfterExport = e.target.checked; }
  });
  const loadLabel = el("label", {
    style: "display: flex; align-items: center; gap: 6px; font-size: 0.7rem; color: var(--text-muted); cursor: pointer; user-select: none;"
  }, [loadCheckbox, "Load after export"]);

  const exportBtn = el("button", {
    class: "btn-primary",
    style: "width: 100%; height: 30px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 0.78rem; font-weight: 600;",
    onclick: async () => {
      try {
        exportBtn.setAttribute("disabled", "true");
        const svgString = Engine.exportSVG();
        const { exportSvgContent } = await import("@/lib/pdf-export");
        const pdfOptions = exportFormat === "pdf" ? {
          pageSize: exportPageSize,
          tilingStyle: exportTilingStyle,
          orientation: exportOrientation,
        } : undefined;
        await exportSvgContent(svgString, exportFormat, exportFileName.trim() || "pattern-edited", loadAfterExport, pdfOptions);
        showToast(`Exported ${exportFormat.toUpperCase()}`);
      } catch (err) {
        console.error("[Export] Failed:", err);
        showToast("Export failed");
      } finally {
        exportBtn.removeAttribute("disabled");
      }
    }
  }, [
    el("span", { class: "material-symbols-rounded", style: "font-size: 16px;" }, ["download"]),
    `Export ${exportFormat.toUpperCase()}`
  ]);

  const body = el("div", {
    class: "export-sidebar-body",
    style: `display: ${isExportSectionOpen ? "flex" : "none"}; flex-direction: column; gap: 0.5rem; padding: 0.5rem;`
  }, [
    nameInput,
    formatToggle,
    ...(pdfOptionsContainer ? [pdfOptionsContainer] : []),
    loadLabel,
    exportBtn
  ]);

  return el("div", {
    class: "export-sidebar-section",
    style: "display: flex; flex-direction: column;"
  }, [exportHeader, body]);
}

export const renderGroupsPanel = renderPanel;


