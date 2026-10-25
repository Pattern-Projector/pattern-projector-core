import "./style.css";
import { state, type ViewResult } from "@/state";
import { el, showToast } from "@/lib/dom";
import { renderEditToolbar } from "@/views/edit/toolbar";
import { createEditCanvas } from "@/views/edit/canvas";
import * as Engine from "@/views/edit/engine";
import * as AlterEngine from "@/views/edit/alter-engine";
import { renderPanel } from "@/views/edit/panel";
import { showExportModal } from "@/components/export-modal";
import { getFileById } from "@/lib/storage";

export async function renderEditView(): Promise<ViewResult> {
  let isDestroyed = false;
  let isSidebarCollapsed = false;
  let toolbar: HTMLElement | null = null;
  let subToolbarContainer: HTMLElement | null = null;
  let sidebar: HTMLElement | null = null;

  const container = el("div", {
    class: "view-edit",
    style: "display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden;",
  });

  const handleSave = async () => {
    const svgString = Engine.exportSVG();
    if (!svgString) return;
    const { saveFileDirectly, isFileSystemAccessSupported } = await import("@/lib/file-system");
    const saved = await saveFileDirectly(svgString);
    if (!saved && !isFileSystemAccessSupported()) {
      showExportModal({
        formats: ["svg", "pdf"],
        defaultFormat: "svg",
        defaultNameSuffix: "-edited",
        onExport: async (format, exportName, extraData) => {
          const { exportSvgContent } = await import("@/lib/pdf-export");
          await exportSvgContent(svgString, format, exportName, extraData.loadAfterExport, extraData.pdfOptions);
        }
      });
    }
  };

  const canvasContext = createEditCanvas({
    onUIUpdate: () => refreshUI(),
    onSave: handleSave
  });

  const fileName = state.currentFileName || (state.fileData as File)?.name;
  if (fileName) {
    await Engine.loadSettings(fileName);
  }

  const fitToScreen = () => {
    const ws = canvasContext.workspace;
    const vw = ws.clientWidth || 800;
    const vh = ws.clientHeight || 600;
    const fab = Engine.settings.fabricDimensions;
    const ppi = fab.unit === "in" ? 96 : 96 / 2.54;
    const hasFabric = fab.width > 0 && fab.length > 0;
    const fw = hasFabric ? fab.width * ppi : 0;
    const fh = hasFabric ? fab.length * ppi : 0;

    let totalBounds: paper.Rectangle | null = (hasFabric && Engine.paperScope) ? new Engine.paperScope.Rectangle(0, 0, fw, fh) : null;
    if (Engine.paperScope && Engine.paperScope.project) {
      Engine.paperScope.project.layers.forEach(layer => {
        if (layer.name !== "Background" && layer.visible) {
          const lb = Engine.getLayerContentBounds(layer);
          if (lb && lb.width > 0 && lb.height > 0) {
            totalBounds = totalBounds ? totalBounds.unite(lb) : lb.clone();
          }
        }
      });
    }

    const targetW = totalBounds ? Math.max(100, totalBounds.width) : (fw || 100);
    const targetH = totalBounds ? Math.max(100, totalBounds.height) : (fh || 100);
    const targetCx = totalBounds ? totalBounds.center.x : fw / 2;
    const targetCy = totalBounds ? totalBounds.center.y : fh / 2;

    const zoom = Math.max(0.02, Math.min((vw * 0.88) / targetW, (vh * 0.88) / targetH, 2));
    Engine.settings.zoom = Math.round(zoom * 1000) / 1000;
    Engine.settings.panX = (fw / 2 - targetCx) * Engine.settings.zoom;
    Engine.settings.panY = (fh / 2 - targetCy) * Engine.settings.zoom;
    Engine.saveSettings();
    canvasContext.updateTransform();
    canvasContext.renderDrawings();
  };

  let isInitialSvgLoaded = false;
  const handleInitialSvg = async (svg: string, name: string): Promise<void> => {
    if (isInitialSvgLoaded) return;
    isInitialSvgLoaded = true;
    console.log("[handleInitialSvg] Starting SVG import. Length:", svg.length, "Name:", name);
    
    const { svg: preparedSvg, wPx, hPx, viewBoxStr } = Engine.prepareSvgForPaperImport(svg);

    // Default to inches if unit is missing but the bounds look like inches
    let scaleX = 96;
    let scaleY = 96;

    if (Engine.paperScope && Engine.paperScope.project) {
      const { inlineStyles } = await import("@/worker/svg-processor");
      const finalSvg = inlineStyles(preparedSvg);
      console.log("[handleInitialSvg] SVG processed, calling importSVG");
      await new Promise<void>((resolve) => {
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
            
            // Note: Do not remove clipMasks or un-clip groups after import, as Paper.js has bugs
            // where un-clipping groups causes items (like lines) to become invisible or used as masks.
            // Clip paths and masks are stripped beforehand in prepareSvgForPaperImport.
            item.name = name;
            
            let pathCount = 0;
            item.getItems({ match: (i: paper.Item) => true }).forEach((p: paper.Item) => {
              if (p.className === 'Path' || p.className === 'CompoundPath' || p.className === 'Shape') {
                if (!p.strokeColor && !p.fillColor) {
                  p.strokeColor = new Engine.paperScope!.Color('black');
                  p.strokeWidth = 1;
                }
                pathCount++;
                p.strokeScaling = false;
                if (p.strokeColor && !p.strokeWidth) {
                  p.strokeWidth = 1;
                }
              }
            });
            
            console.log("[handleInitialSvg] Found", pathCount, "drawable paths. Setting position...");
            if (Engine.settings.fabricDimensions.width > 0 && Engine.settings.fabricDimensions.length > 0) {
              item.position = new Engine.paperScope!.Point(
                (Engine.settings.fabricDimensions.width * 96) / 2,
                (Engine.settings.fabricDimensions.length * 96) / 2
              );
            }
            console.log("[handleInitialSvg] New item position:", item.position.toString());

            Engine.unpackImportedSvgLayers(item, name);

            fitToScreen();
            Engine.pushHistory();
            Engine.saveSettings();
            canvasContext.renderDrawings();
            refreshUI();
            resolve();
          },
          onError: (err: any) => {
            console.error("[handleInitialSvg] Error importing SVG:", err);
            resolve();
          }
        });
      });
    } else {
      console.error("[handleInitialSvg] paperScope or project is missing!");
    }
  };

  const hasContent = Engine.paperScope?.project?.layers.some(
    l => l.name !== "Background" && l.children.some(c => !c.data?.isHelper && c.name !== 'fabricBoundary')
  );

  if (!Engine.settings.paperJSON || !hasContent) {
    if (!state.currentSvg && fileName) {
      const stored = await getFileById(fileName);
      if (stored && stored.data) {
        const text = await stored.data.text();
        if (text.includes("<svg")) {
          state.currentSvg = text;
        }
      }
    }
    if (state.currentSvg) {
      await handleInitialSvg(state.currentSvg, fileName || "Base Pattern");
    } else if (state.fileData && (state.fileData.type?.includes("svg") || fileName?.toLowerCase().endsWith(".svg"))) {
      const svg = await state.fileData.text();
      state.currentSvg = svg;
      await handleInitialSvg(svg, fileName || "Base Pattern");
    } else {
      canvasContext.renderDrawings();
      refreshUI();
    }
  } else {
    canvasContext.renderDrawings();
    refreshUI();
  }

  function refreshUI() {
    if (!sidebar) return;
    const { subToolbar: newSubToolbar } = createToolbar();
    const headerContainer = document.querySelector(".rail-tools");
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

    sidebar.style.width = isSidebarCollapsed ? "42px" : "200px";
    sidebar.replaceChildren(renderPanel({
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
      canvasContext.renderDrawings();
      refreshUI();
    },
    onUndo: () => {
      if (AlterEngine.alterState.mode !== "none") {
        AlterEngine.cancelAlteration();
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      } else if (Engine.undo()) {
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      }
    },
    onFitToScreen: () => {
      fitToScreen();
    },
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
          await exportSvgContent(svgString, format, exportName, extraData.loadAfterExport, extraData.pdfOptions);
        }
      });
    },
    onSave: handleSave
  }); }

  const initialToolbar = createToolbar();
  const headerContainer = document.querySelector(".rail-tools");
  if (headerContainer && state.headerToolbar) {
    headerContainer.replaceChildren(state.headerToolbar);
  }
  subToolbarContainer = el("div", {
    class: "secondary-top-toolbar",
    style: "display: none;"
  });
  if (initialToolbar.subToolbar) {
    subToolbarContainer.appendChild(initialToolbar.subToolbar);
    subToolbarContainer.style.display = "block";
  }

  sidebar = el("div", {
    class: "edit-sidebar",
    style: "width: 200px; flex-shrink: 0; background: var(--bg-header); border-left: 1px solid var(--border-main); color: var(--text-main); overflow-y: auto; transition: width 0.2s;",
  });

  const canvasWrapper = el("div", {
    class: "canvas-wrapper",
    style: "flex: 1; display: flex; position: relative; overflow: hidden; min-width: 0; min-height: 0;"
  }, [canvasContext.workspace, subToolbarContainer]);

  const workspaceWrapper = el("div", {
    style: "flex: 1; display: flex; position: relative; overflow: hidden;"
  }, [canvasWrapper, sidebar]);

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
      const headerContainer = document.querySelector(".rail-tools");
      if (headerContainer) {
        headerContainer.replaceChildren();
      }
      resizeObserver.disconnect();
      canvasContext.cleanup();
    },
  };
}
