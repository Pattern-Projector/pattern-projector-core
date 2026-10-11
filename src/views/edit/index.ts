import "./style.css";
import { state, type ViewResult } from "@/state";
import { el, showToast } from "@/lib/dom";
import { renderEditToolbar } from "@/views/edit/toolbar";
import { createEditCanvas } from "@/views/edit/canvas";
import { createAlterPanel, type AlterWizardMode } from "@/views/edit/alter-panel";
import * as Engine from "@/views/edit/engine";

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

  const handleInitialSvg = (svg: string, name: string) => {
    console.log("[handleInitialSvg] Starting SVG import. Length:", svg.length, "Name:", name);
    
    // Parse SVG to find its intended physical size
    const parser = new DOMParser();
    const doc = parser.parseFromString(svg, "image/svg+xml");
    const svgEl = doc.documentElement;
    const widthStr = svgEl.getAttribute("width") || "";
    const heightStr = svgEl.getAttribute("height") || "";
    const viewBoxStr = svgEl.getAttribute("viewBox") || "";
    
    // 0. Physically remove elements that are hidden via CSS, because Paper.js ignores CSS
    const styleTags = Array.from(svgEl.querySelectorAll("style"));
    const cssText = styleTags.map(s => s.textContent).join(" ");
    const hiddenIds = new Set<string>();
    const regex = /data-style-group-id="([^"]+)"[^\{]*\{\s*display:\s*none/gi;
    let match;
    while ((match = regex.exec(cssText)) !== null) {
      hiddenIds.add(match[1]);
    }
    hiddenIds.forEach(id => {
      const els = Array.from(svgEl.querySelectorAll(`[data-style-group-id="${id}"]`));
      els.forEach(el => el.remove());
    });
    
    // Default to inches if unit is missing but the bounds look like inches
    let scaleX = 96;
    let scaleY = 96;

    const parseUnit = (str: string) => {
      const val = parseFloat(str);
      if (isNaN(val)) return null;
      if (str.includes("mm")) return (val / 25.4) * 96;
      if (str.includes("cm")) return (val / 2.54) * 96;
      if (str.includes("in")) return val * 96;
      if (str.includes("pt")) return (val / 72) * 96;
      if (str.includes("px")) return val;
      return null;
    };

    const wPx = parseUnit(widthStr);
    const hPx = parseUnit(heightStr);
    
    // 1. Convert nested <svg> (from stitched PDFs) to <g> tags to fix Paper.js coordinate bugs
    // We must use transform="translate(x,y)" so Paper.js scales it natively with the viewBox
    const nestedSvgs = Array.from(doc.querySelectorAll("svg.pattern-page"));
    nestedSvgs.forEach((nestedSvg) => {
      const x = nestedSvg.getAttribute("x") || "0";
      const y = nestedSvg.getAttribute("y") || "0";
      
      const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      if (x !== "0" || y !== "0") {
        g.setAttribute("transform", `translate(${x}, ${y})`);
      }
      
      while (nestedSvg.firstChild) {
        g.appendChild(nestedSvg.firstChild);
      }
      nestedSvg.parentNode?.replaceChild(g, nestedSvg);
    });
    
    // 2. Remove any rects with url pattern fills because Paper.js renders them as solid black blocks
    // Or sometimes it imports the pattern contents and places them wildly
    const patternRects = Array.from(doc.querySelectorAll("rect[fill^='url('], path[fill^='url(']"));
    patternRects.forEach(rect => rect.remove());
    
    // 3. Flatten <tspan> tags into <text> tags to fix Paper.js coordinate addition bugs which tile text
    const texts = Array.from(doc.querySelectorAll("text"));
    texts.forEach(textEl => {
      const tspans = Array.from(textEl.querySelectorAll("tspan"));
      if (tspans.length > 0) {
        const firstTspan = tspans.find(ts => ts.hasAttribute("x") || ts.hasAttribute("y"));
        if (firstTspan) {
          if (firstTspan.hasAttribute("x")) textEl.setAttribute("x", firstTspan.getAttribute("x")!);
          if (firstTspan.hasAttribute("y")) textEl.setAttribute("y", firstTspan.getAttribute("y")!);
        }
        // Extract text content and remove child tspan elements
        const content = textEl.textContent;
        while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
        textEl.textContent = content;
      }
    });
    
    // 4. Remove all defs to prevent Paper.js from erroneously drawing invisible patterns/symbols
    const defs = Array.from(doc.querySelectorAll("defs"));
    defs.forEach(d => d.remove());
    
    // Reserialize the fixed SVG
    const serializer = new XMLSerializer();
    const processedSvgData = serializer.serializeToString(doc);

    if (Engine.paperScope && Engine.paperScope.project) {
       import("@/worker/svg-processor").then(({ inlineStyles }) => {
         const finalSvg = inlineStyles(processedSvgData);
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
             
             item.getItems({ match: (i: paper.Item) => true }).forEach((p: paper.Item) => {
               if (p.className === 'Path' || p.className === 'CompoundPath' || p.className === 'Shape') {
                 
                 if (!p.strokeColor && !p.fillColor) {
                   p.strokeColor = new Engine.paperScope!.Color('black');
                 }
                 
                 // Fix Paper.js massive stroke blobs by disabling stroke scaling entirely!
                 // This ensures strokes stay exactly the same pixel thickness on screen regardless of zoom.
                 p.strokeScaling = false;
                 
                 // If the path has a stroke, enforce a minimum screen thickness of 3px so it is clearly visible
                 if (p.strokeColor) {
                   p.strokeWidth = 3; 
                 }
               }
             });
             
             console.log("[handleInitialSvg] Found", pathCount, "drawable paths. Setting position...");
             item.position = new Engine.paperScope!.Point(
               (Engine.settings.fabricDimensions.width * 96) / 2,
               (Engine.settings.fabricDimensions.length * 96) / 2
             );
             console.log("[handleInitialSvg] New item position:", item.position.toString());

             Engine.pushHistory();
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

  if (state.currentSvg) {
    handleInitialSvg(state.currentSvg, state.currentFileName || "Base Pattern");
  } else if (state.fileData instanceof File && state.fileData.type.includes("svg")) {
    state.fileData.text().then((svg) => {
      state.currentSvg = svg;
      handleInitialSvg(svg, (state.fileData as File)!.name || "Base Pattern");
    });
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
    sidebar.replaceChildren(renderGroupsPanel());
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
    }
  }); }

  const initialToolbar = createToolbar();
  toolbar = initialToolbar.mainToolbar;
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

  container.appendChild(toolbar);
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
      resizeObserver.disconnect();
      canvasContext.cleanup();
    },
  };
}
