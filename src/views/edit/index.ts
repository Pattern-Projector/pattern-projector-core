import "./style.css";
import { state, type ViewResult } from "@/state";
import { el, showToast } from "@/lib/dom";
import { renderEditToolbar } from "@/views/edit/toolbar";
import { createEditCanvas } from "@/views/edit/canvas";
import { createAlterPanel, type AlterWizardMode } from "@/views/edit/alter-panel";
import * as Engine from "@/views/edit/engine";

import { renderGroupsPanel } from "@/views/edit/groups";
import { showExportModal } from "@/components/export-modal";

export async function renderEditView(): Promise<ViewResult> {
  let isDestroyed = false;
  let isSidebarCollapsed = false;
  let activeAlterMode: AlterWizardMode = "none";
  let alterPanelEl: HTMLElement | null = null;
  let toolbar: HTMLElement | null = null;
  let subToolbarContainer: HTMLElement | null = null;
  let sidebar: HTMLElement | null = null;

  const container = el("div", {
    class: "view-edit",
    style: "display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden;",
  });

  const canvasContext = createEditCanvas({
    onUIUpdate: () => refreshUI()
  });

  const fileName = state.currentFileName || (state.fileData as File)?.name;
  if (fileName) {
    await Engine.loadSettings(fileName);
  }

  let isInitialSvgLoaded = false;
  const handleInitialSvg = (svg: string, name: string) => {
    if (isInitialSvgLoaded) return;
    isInitialSvgLoaded = true;
    console.log("[handleInitialSvg] Starting SVG import. Length:", svg.length, "Name:", name);
    
    const { svg: preparedSvg, wPx, hPx, viewBoxStr } = Engine.prepareSvgForPaperImport(svg);

    // Default to inches if unit is missing but the bounds look like inches
    let scaleX = 96;
    let scaleY = 96;

    if (Engine.paperScope && Engine.paperScope.project) {
       import("@/worker/svg-processor").then(({ inlineStyles }) => {
         const finalSvg = inlineStyles(preparedSvg);
         console.log("[handleInitialSvg] SVG processed, calling importSVG");
         Engine.paperScope!.project.importSVG(finalSvg, {
           onLoad: (item: any) => {
             console.log("[handleInitialSvg] importSVG onLoad triggered! Item bounds:", item.bounds.toString());
             
             // Calculate scale factor
             if (wPx && item.bounds.width > 0) {
               scaleX = wPx / item.bounds.width;
             } else if (viewBoxStr) {
               // If there's a viewBox but no physical width, assume the viewBox is in points (like MuPDF)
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
             
             // Keep aspect ratio uniform
             const finalScale = Math.min(scaleX, scaleY);
             console.log(`[handleInitialSvg] Scaling items by factor: ${finalScale} (wPx: ${wPx}, hPx: ${hPx})`);
             
             item.scale(finalScale, new Engine.paperScope!.Point(0, 0));
             
             // Remove all clipping masks to prevent pieces from disappearing when moved
             const clipItems = item.getItems({ match: (i: paper.Item) => i.clipMask });
             clipItems.forEach((c: paper.Item) => {
               if (c.parent) {
                 (c.parent as any).clipped = false;
               }
               c.remove();
             });
             
             item.name = name;
             
             let pathCount = 0;
             item.getItems({ match: (i: paper.Item) => true }).forEach((p: paper.Item) => {
               if (p.className === 'Path' || p.className === 'CompoundPath' || p.className === 'Shape') {
                 if (!p.strokeColor && !p.fillColor) {
                   p.remove();
                   return;
                 }
                 pathCount++;
                 p.strokeScaling = false;
                 if (p.strokeColor) {
                   p.strokeWidth = 1;
                 }
               }
             });
             
             console.log("[handleInitialSvg] Found", pathCount, "drawable paths. Setting position...");
             item.position = new Engine.paperScope!.Point(
               (Engine.settings.fabricDimensions.width * 96) / 2,
               (Engine.settings.fabricDimensions.length * 96) / 2
             );
             console.log("[handleInitialSvg] New item position:", item.position.toString());

             const mainLayer = Engine.paperScope?.project.layers.find(l => l.name === "Main");
             if (mainLayer) {
               mainLayer.name = name;
               Engine.settings.activeLayerName = name;
             }

             Engine.pushHistory();
             Engine.saveSettings();
             canvasContext.renderDrawings();
             refreshUI();
           },
           onError: (err: any) => {
             console.error("[handleInitialSvg] Error importing SVG:", err);
           }
         });
       });
    } else {
      console.error("[handleInitialSvg] paperScope or project is missing!");
    }
  };

  if (!Engine.settings.paperJSON) {
    if (state.currentSvg) {
      handleInitialSvg(state.currentSvg, fileName || "Base Pattern");
    } else if (state.fileData instanceof File && state.fileData.type.includes("svg")) {
      state.fileData.text().then((svg) => {
        state.currentSvg = svg;
        handleInitialSvg(svg, (state.fileData as File)!.name || "Base Pattern");
      });
    } else {
      canvasContext.renderDrawings();
      refreshUI();
    }
  } else {
    canvasContext.renderDrawings();
    refreshUI();
  }

  function openAlter(mode: AlterWizardMode) {
    if (alterPanelEl) alterPanelEl.remove();
    activeAlterMode = mode;
    alterPanelEl = createAlterPanel(mode, {
      onApply: () => { if (alterPanelEl) alterPanelEl.remove(); alterPanelEl = null; activeAlterMode = "none"; refreshUI(); canvasContext.renderDrawings(); }, onClose: () => {
        if (alterPanelEl) alterPanelEl.remove();
        alterPanelEl = null;
        activeAlterMode = "none";
        refreshUI();
      }
    });
    alterPanelEl.style.position = "absolute";
    alterPanelEl.style.top = "0";
    alterPanelEl.style.right = "0";
    alterPanelEl.style.bottom = "0";
    alterPanelEl.style.zIndex = "100";
    workspaceWrapper.appendChild(alterPanelEl);
  }

  function refreshUI() {
    if (!sidebar) return;
    const { subToolbar: newSubToolbar } = createToolbar();
    const headerContainer = document.querySelector(".header-toolbar-container");
    if (headerContainer && state.headerToolbar) {
      headerContainer.replaceChildren(state.headerToolbar);
    }
    
    if (subToolbarContainer) {
      if (newSubToolbar) {
        subToolbarContainer.replaceChildren(newSubToolbar);
        subToolbarContainer.style.display = "block";
      } else {
        subToolbarContainer.replaceChildren();
        subToolbarContainer.style.display = "none";
      }
    }

    sidebar.style.width = isSidebarCollapsed ? "42px" : "260px";
    sidebar.replaceChildren(renderGroupsPanel({
      isCollapsed: isSidebarCollapsed,
      onToggleCollapse: () => {
        isSidebarCollapsed = !isSidebarCollapsed;
        refreshUI();
      },
      renderDrawings: () => canvasContext.renderDrawings()
    }));
  }

  function createToolbar() { return renderEditToolbar({
    onToolChange: () => {
      canvasContext.updateTransform();
      refreshUI();
    },
    onOpenAlter: (mode) => openAlter(mode),
    onUndo: () => {
      if (Engine.undo()) {
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      }
    },
    onFitToScreen: () => {},
    onFlipH: () => {
      Engine.flipHorizontal();
      canvasContext.renderDrawings();
      refreshUI();
    },
    onFlipV: () => {
      Engine.flipVertical();
      canvasContext.renderDrawings();
      refreshUI();
    },
    onRotate: () => {
      Engine.rotate90();
      canvasContext.renderDrawings();
      refreshUI();
    },
    onRefresh: () => refreshUI(),
    onRefreshCanvas: () => canvasContext.renderDrawings(),
    onRedo: () => {
      if (Engine.redo()) {
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      }
    },
    onExport: () => {
      showExportModal({
        formats: ["svg", "pdf"],
        defaultFormat: "svg",
        defaultNameSuffix: "-edited",
        onExport: async (format, exportName, extraData) => {
          const svgString = Engine.exportSVG();
          const { exportSvgContent } = await import("@/lib/pdf-export");
          await exportSvgContent(svgString, format, exportName, extraData.loadAfterExport);
        }
      });
    }
  }); }

  const initialToolbar = createToolbar();
  const headerContainer = document.querySelector(".header-toolbar-container");
  if (headerContainer && state.headerToolbar) {
    headerContainer.replaceChildren(state.headerToolbar);
  }
  subToolbarContainer = el("div", {
    style: "background: var(--bg-panel); border-bottom: 1px solid var(--border); display: none;"
  });
  if (initialToolbar.subToolbar) {
    subToolbarContainer.appendChild(initialToolbar.subToolbar);
    subToolbarContainer.style.display = "block";
  }

  sidebar = el("div", {
    class: "edit-sidebar",
    style: "width: 260px; flex-shrink: 0; background: var(--bg-panel); border-right: 1px solid var(--border); overflow-y: auto; transition: width 0.2s;",
  });

  const workspaceWrapper = el("div", {
    style: "flex: 1; display: flex; position: relative; overflow: hidden;"
  }, [sidebar, canvasContext.workspace]);

  container.appendChild(subToolbarContainer);
  container.appendChild(workspaceWrapper);

  const resizeObserver = new ResizeObserver(() => {
    if (isDestroyed) return;
    // Paper.js handles resizing automatically if canvas has resize="true",
    // but we may need to trigger layout changes if necessary.
  });
  resizeObserver.observe(canvasContext.workspace);

  requestAnimationFrame(() => {
    if (isDestroyed) return;
    canvasContext.updateTransform();
    refreshUI();
  });

  return {
    element: container,
    destroy: () => {
      isDestroyed = true;
      state.headerToolbar = null;
      const headerContainer = document.querySelector(".header-toolbar-container");
      if (headerContainer) {
        headerContainer.replaceChildren();
      }
      resizeObserver.disconnect();
      canvasContext.cleanup();
    },
  };
}
