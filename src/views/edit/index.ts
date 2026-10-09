import { getPieceBounds } from "@/lib/math/geometry";

import "./style.css";
import { state, type ViewResult } from "@/state";
import { el, showToast } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderLayerStyleMenu } from "@/components/layer-style-menu";
import { renderEditToolbar } from "@/views/edit/toolbar";
import { createEditCanvas } from "@/views/edit/canvas";
import { createAlterPanel, type AlterWizardMode } from "@/views/edit/alter-panel";
import * as Engine from "@/views/edit/engine";
import * as ImportEngine from "@/views/import/engine";

import { renderGroupsPanel } from "@/views/edit/groups";

export async function renderEditView(): Promise<ViewResult> {
  let isDestroyed = false;
  let isSidebarCollapsed = false;
  let activeAlterMode: AlterWizardMode = "none";
  let alterPanelEl: HTMLElement | null = null;
  let toolbar: HTMLElement | null = null;
  let subToolbarContainer: HTMLElement | null = null;
  let sidebar: HTMLElement | null = null;

  if (state.currentFileName) {
    await Engine.loadSettings(state.currentFileName);
  }

  const container = el("div", {
    class: "view-edit",
    style: "display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden;",
  });

  const canvasContext = createEditCanvas({
    onUIUpdate: () => refreshUI()
  });
  const getOrigin = (group: any) => {
    let ox = 0, oy = 0;
    if (group.clipSrc) {
      const svgMatch = group.clipSrc.match(/viewBox=["']\s*[\-\d\.]+[,\s]+[\-\d\.]+[,\s]+([\-\d\.]+)[,\s]+([\-\d\.]+)\s*["']/);
      if (svgMatch) {
        ox = parseFloat(svgMatch[1]) / 2;
        oy = parseFloat(svgMatch[2]) / 2;
      } else {
        const wMatch = group.clipSrc.match(/width=["']([\d\.]+)["']/);
        const hMatch = group.clipSrc.match(/height=["']([\d\.]+)["']/);
        if (wMatch && hMatch) {
          ox = parseFloat(wMatch[1]) / 2;
          oy = parseFloat(hMatch[1]) / 2;
        }
      }
    } else {
      const bounds = getPieceBounds(group);
      ox = bounds.cx;
      oy = bounds.cy;
    }
    return { ox, oy };
  };

  const handleInitialSvg = (svg: string, name: string) => {
    if (Engine.settings.groups.length === 0) {
      Engine.settings.groups.push({
        id: "g_" + Date.now(),
        name: name,
        visible: true,
        x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1,
        clipSrc: svg,
        lines: [], texts: [], stamps: []
      });
      Engine.settings.activeGroupId = Engine.settings.groups[0].id;
    } else {
      // If a pattern is re-imported, update the background SVG to the new one
      // but keep all existing user annotations/lines.
      Engine.settings.groups[0].clipSrc = svg;
    }
    canvasContext.renderDrawings();
    refreshUI();
  };

  if (state.currentSvg) {
    handleInitialSvg(state.currentSvg, state.currentFileName || "Base Pattern");
  } else if (state.fileData instanceof File && state.fileData.type.includes("svg")) {
    state.fileData.text().then((svg) => {
      state.currentSvg = svg;
      handleInitialSvg(svg, (state.fileData as File)!.name || "Base Pattern");
    });
  } else if (Engine.settings.groups.length === 0) {
    Engine.addEmptyGroup({ name: "Base Pattern" });
    Engine.settings.activeGroupId = Engine.settings.groups[0].id;
    canvasContext.renderDrawings();
    refreshUI();
  }

  function openAlter(mode: AlterWizardMode) {
    if (alterPanelEl) alterPanelEl.remove();
    activeAlterMode = mode;
    alterPanelEl = createAlterPanel(mode, {
      onClose: () => {
        if (alterPanelEl) alterPanelEl.remove();
        alterPanelEl = null;
        activeAlterMode = "none";
      },
      onApply: () => {
        showToast(`${mode === "slash_spread" ? "Slash & Spread" : "Join"} applied!`);
        Engine.pushHistory();
        canvasContext.renderDrawings();
      },
    });
    alterPanelEl.style.position = "absolute";
    alterPanelEl.style.top = "0";
    alterPanelEl.style.right = "0";
    alterPanelEl.style.bottom = "0";
    alterPanelEl.style.zIndex = "100";
    workspaceWrapper.appendChild(alterPanelEl);
  }

  function refreshUI() {
    if (!toolbar || !sidebar) return;
    const { mainToolbar: newToolbar, subToolbar: newSubToolbar } = createToolbar();
    toolbar.replaceWith(newToolbar);
    toolbar = newToolbar;
    
    if (subToolbarContainer) {
      if (newSubToolbar) {
        subToolbarContainer.replaceChildren(newSubToolbar);
        subToolbarContainer.style.display = "block";
      } else {
        subToolbarContainer.replaceChildren();
        subToolbarContainer.style.display = "none";
      }
    }

    sidebar.style.width = isSidebarCollapsed ? "40px" : "260px";
    sidebar.replaceChildren(createGroupsPanel());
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
    onRedo: () => {
      if (Engine.redo()) {
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      }
    },
    onFitToScreen: () => {
      const rect = canvasContext.workspace.getBoundingClientRect();
      
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      Engine.settings.groups.forEach(group => {
        if (!group.visible) return;
        
        let ox = 0, oy = 0, w = 0, h = 0;
        if (group.clipSrc) {
          const svgMatch = group.clipSrc.match(/viewBox=["']\s*[\-\d\.]+[,\s]+[\-\d\.]+[,\s]+([\-\d\.]+)[,\s]+([\-\d\.]+)\s*["']/);
          if (svgMatch) {
            w = parseFloat(svgMatch[1]);
            h = parseFloat(svgMatch[2]);
            ox = w / 2;
            oy = h / 2;
          } else {
            const wMatch = group.clipSrc.match(/width=["']([\d\.]+)["']/);
            const hMatch = group.clipSrc.match(/height=["']([\d\.]+)["']/);
            if (wMatch && hMatch) {
              w = parseFloat(wMatch[1]);
              h = parseFloat(hMatch[1]);
              ox = w / 2;
              oy = h / 2;
            }
          }
        } else {
          const bounds = getPieceBounds(group as any);
          w = bounds.width;
          h = bounds.height;
          ox = bounds.cx;
          oy = bounds.cy;
        }
        
        let minLx = 0, minLy = 0, maxLx = w, maxLy = h;
        if (!group.clipSrc) {
          const bounds = getPieceBounds(group as any);
          minLx = bounds.minX;
          minLy = bounds.minY;
          maxLx = bounds.maxX;
          maxLy = bounds.maxY;
        }
        const pts = [
          { x: minLx - ox, y: minLy - oy },
          { x: maxLx - ox, y: minLy - oy },
          { x: minLx - ox, y: maxLy - oy },
          { x: maxLx - ox, y: maxLy - oy }
        ];
        
        const rad = (group.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        
        const cx = group.x + ox;
        const cy = group.y + oy;
        
        pts.forEach(p => {
          let px = p.x * group.scaleX;
          let py = p.y * group.scaleY;
          let rx = px * cos - py * sin;
          let ry = px * sin + py * cos;
          let docX = cx + rx;
          let docY = cy + ry;
          if (docX < minX) minX = docX;
          if (docX > maxX) maxX = docX;
          if (docY < minY) minY = docY;
          if (docY > maxY) maxY = docY;
        });
      });
      
      if (minX === Infinity) {
        Engine.settings.zoom = 1;
        Engine.settings.panX = rect.width / 4;
        Engine.settings.panY = rect.height / 4;
      } else {
        const padding = 80;
        const docW = maxX - minX;
        const docH = maxY - minY;
        
        // Calculate zoom to fit
        const zoomX = (rect.width - padding * 2) / (docW || 1);
        const zoomY = (rect.height - padding * 2) / (docH || 1);
        let zoom = Math.min(zoomX, zoomY);
        if (zoom > 5) zoom = 5;
        if (zoom < 0.05) zoom = 0.05;
        
        Engine.settings.zoom = zoom;
        
        // Center it
        Engine.settings.panX = rect.width / 2 - (minX + docW / 2) * zoom;
        Engine.settings.panY = rect.height / 2 - (minY + docH / 2) * zoom;
      }
      
      canvasContext.updateTransform();
      Engine.saveSettings();
    },
    onFlipH: () => {
      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) return;
      Engine.pushHistory();
      const rect = canvasContext.workspace.getBoundingClientRect();
      const px = (rect.width / 2 - Engine.settings.panX) / Engine.settings.zoom;
      const { ox, oy } = getOrigin(activeGroup);
      
      const cx = activeGroup.x + ox;
      const newCx = px - (cx - px);
      activeGroup.x = newCx - ox;
      
      activeGroup.rotation = -activeGroup.rotation;
      activeGroup.scaleX = -activeGroup.scaleX;
      
      canvasContext.renderDrawings();
      Engine.saveSettings();
    },
    onFlipV: () => {
      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) return;
      Engine.pushHistory();
      const rect = canvasContext.workspace.getBoundingClientRect();
      const py = (rect.height / 2 - Engine.settings.panY) / Engine.settings.zoom;
      const { ox, oy } = getOrigin(activeGroup);
      
      const cy = activeGroup.y + oy;
      const newCy = py - (cy - py);
      activeGroup.y = newCy - oy;
      
      activeGroup.rotation = -activeGroup.rotation;
      activeGroup.scaleY = -activeGroup.scaleY;
      
      canvasContext.renderDrawings();
      Engine.saveSettings();
    },
    onRotate: () => {
      const activeGroup = Engine.getActiveGroup();
      if (!activeGroup) return;
      Engine.pushHistory();
      const rect = canvasContext.workspace.getBoundingClientRect();
      const px = (rect.width / 2 - Engine.settings.panX) / Engine.settings.zoom;
      const py = (rect.height / 2 - Engine.settings.panY) / Engine.settings.zoom;
      const { ox, oy } = getOrigin(activeGroup);
      
      const cx = activeGroup.x + ox;
      const cy = activeGroup.y + oy;
      const dx = cx - px;
      const dy = cy - py;
      
      const newCx = px - dy;
      const newCy = py + dx;
      
      activeGroup.x = newCx - ox;
      activeGroup.y = newCy - oy;
      activeGroup.rotation = (activeGroup.rotation + 90) % 360;
      
      canvasContext.renderDrawings();
      Engine.saveSettings();
    },
    onRefresh: () => refreshUI(),

    onRefreshCanvas: () => canvasContext.renderDrawings(),
  }); }

  const toolbars = createToolbar();
  toolbar = toolbars.mainToolbar;
  const initialSubToolbar = toolbars.subToolbar;

  function createGroupsPanel() { return renderGroupsPanel({
    refresh: () => {
      canvasContext.renderDrawings();
      refreshUI();
    },
    toggleCollapse: () => {
      isSidebarCollapsed = !isSidebarCollapsed;
      refreshUI();
    },
    isCollapsed: isSidebarCollapsed
  }); }

  sidebar = el("div", {
    class: "edit-sidebar",
    style: "display: flex; flex-direction: column; width: 260px; border-right: 1px solid var(--border-color); background: var(--bg-panel); overflow-y: auto;",
  }, [
    createGroupsPanel(),
  ]);

  subToolbarContainer = el("div", {
    style: initialSubToolbar ? "display: block;" : "display: none;",
  }, initialSubToolbar ? [initialSubToolbar] : []);
  const workspaceWrapper = el("div", {
    style: "display: flex; flex: 1; overflow: hidden; position: relative; min-height: 0; min-width: 0;",
  }, [
    sidebar,
    canvasContext.workspace,
  ]);
  
  const contentWrapper = el("div", {
    style: "display: flex; flex-direction: column; flex: 1; overflow: hidden; min-height: 0; min-width: 0;",
  }, [
    subToolbarContainer,
    workspaceWrapper
  ]);

  const layerStyleMenu = renderLayerStyleMenu({
    getLayers: () => ImportEngine.cachedPrepData?.layers || [],
    onLayerChange: () => {
      const layers = ImportEngine.cachedPrepData?.layers || [];
      layers.forEach((l) => {
        const els = canvasContext.groupsContainer.querySelectorAll(`[data-layer-id="${l.id}"]`);
        els.forEach((el) => {
          (el as HTMLElement).style.display = l.visible === false ? "none" : "";
        });
      });
    },
    getStyles: () => ImportEngine.cachedPrepData?.lineStyles || [],
    styleCallbacks: {
      onStyleChange: () => {
        const styles = ImportEngine.cachedPrepData?.lineStyles || [];
        styles.forEach((s) => {
          const groupId = s.id.split(":::")[0].replace("#", "");
          const els = canvasContext.groupsContainer.querySelectorAll(`[data-style-group-id="${groupId}"]`);
          els.forEach((el) => {
            (el as HTMLElement).style.display = s.visible === false ? "none" : "";
          });
        });
      },
      onHighlightStyle: (groupId) => {
        const els = canvasContext.groupsContainer.querySelectorAll("[data-style-group-id]");
        els.forEach((el) => {
          if (!groupId) {
            (el as HTMLElement).style.outline = "";
          } else if (el.getAttribute("data-style-group-id") === groupId) {
            (el as HTMLElement).style.outline = "2px solid var(--primary-contrast)";
          } else {
            (el as HTMLElement).style.outline = "";
          }
        });
      },
      onLiveUpdateStyle: () => {},
    },
  });

  const projectBtn = el("button", {
    class: "btn-primary",
    onclick: () => {
      state.view = "project";
    },
  }, [
    t("Header.project") || "Project"
  ]);

  state.headerToolbar = toolbar as HTMLElement;
  state.headerActions = [layerStyleMenu, projectBtn].filter(Boolean);

  container.appendChild(contentWrapper);
  
  document.body.appendChild(canvasContext.magnifier);

  canvasContext.updateTransform();
  canvasContext.renderDrawings();

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      const didChange = e.shiftKey ? Engine.redo() : Engine.undo();
      if (didChange) {
        canvasContext.renderDrawings();
        canvasContext.updateTransform();
        refreshUI();
      }
    }
  };
  window.addEventListener("keydown", onKeyDown);

  return {
    element: container,
    destroy: () => {
      isDestroyed = true;
      state.headerActions = null;
      window.removeEventListener("keydown", onKeyDown);
      canvasContext.cleanup();
      if (canvasContext.magnifier.parentNode) {
        canvasContext.magnifier.parentNode.removeChild(canvasContext.magnifier);
      }
    },
  };
}
