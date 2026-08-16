import { state, type ViewResult } from "@/state";
import { el } from "@/lib/dom";
import * as Engine from "@/views/arrange-engine";
import { renderArrangeToolbar } from "@/views/arrange-toolbar";
import { setupArrangeGestures } from "@/views/arrange-gestures";
import { renderLayersPanel } from "@/views/arrange-layers";
import { exportSvgContent } from "@/lib/pdf-export";

export async function renderArrangeView(): Promise<ViewResult> {
  const refreshView = () => state.triggerNotify();

  const ensureSvgSizing = (container: HTMLElement) => {
    const svgs = container.querySelectorAll("svg");
    svgs.forEach(svgEl => {
      if (svgEl.style.width === "0px" || svgEl.style.width === "100%") return;
      if (!svgEl.hasAttribute("width") || svgEl.getAttribute("width") === "100%") {
        const vb = svgEl.getAttribute("viewBox");
        if (vb) {
          const parts = vb.split(/\s+/);
          if (parts.length === 4) {
            svgEl.setAttribute("width", parts[2] + "px");
            svgEl.setAttribute("height", parts[3] + "px");
          }
        }
      }
    });
  };

  // Ensure main file is added as a layer
  Engine.ensureMainLayer();

  const workspace = el("div", { 
    class: "arrange-workspace", 
    style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none; background: var(--bg-app);" 
  }) as HTMLElement;
  
  const svgContainer = el("div", { 
    style: `transform-origin: 0 0; width: 100%; height: 100%; transform: translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale});` 
  }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  // Render fabric boundary
  const ppi = Engine.settings.fabricDimensions.unit === "cm" ? 72 / 2.54 : 72;
  const fw = Engine.settings.fabricDimensions.width * ppi;
  const fh = Engine.settings.fabricDimensions.length * ppi;

  const fabricRect = el("div", {
    style: `position: absolute; top: 50px; left: 200px; width: ${fw}px; height: ${fh}px; background: white; border: 1px dashed #ccc; pointer-events: none;`
  });
  svgContainer.appendChild(fabricRect);

  const overlayCache: Record<string, string> = {};

  const renderWorkspaceContent = async () => {
    svgContainer.innerHTML = "";
    svgContainer.appendChild(fabricRect);

    // Pre-cache all overlay images
    for (const overlay of Engine.settings.overlays) {
      if (!overlayCache[overlay.id]) {
        const src = await Engine.getOverlayImage(overlay);
        if (src) overlayCache[overlay.id] = src;
      }
    }

    // Render overlays in array order (first = bottom, last = top)
    for (const overlay of Engine.settings.overlays) {
      if (!overlay.visible) continue;

      const src = overlayCache[overlay.id];
      if (!src) continue;

      const isActive = Engine.settings.activeLayerId === overlay.id;
      const t = overlay.transform;

      const contentDiv = src.startsWith("<svg") 
        ? el("div", { innerHTML: src }) 
        : el("img", { src: src, style: "pointer-events: none; max-width: none;" });
      ensureSvgSizing(contentDiv);

      const wrapper = el("div", {
        class: "overlay-wrapper",
        "data-overlay-id": overlay.id,
        style: `position: absolute; top: 50px; left: 200px; transform: translate(${t.x}px, ${t.y}px) rotate(${t.r}deg) scale(${t.scaleX}, ${t.scaleY}); cursor: move; ${isActive ? "box-shadow: 0 0 0 2px var(--primary);" : ""} ${overlay.id === "main" ? "opacity: 0.5;" : ""}`
      }, [contentDiv]);
      svgContainer.appendChild(wrapper);
    }

    // Lasso preview
    if (Engine.settings.activeLassoPoints.length > 0) {
      const lassoSvg = el("svg", { 
        style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;" 
      });
      
      const pts = Engine.settings.activeLassoPoints;
      let pathData = pts.map((p, i) => `${i===0?'M':'L'} ${p.x} ${p.y}`).join(' ');
      if (pts.length > 2) pathData += ' Z';
      
      lassoSvg.innerHTML = `<path d="${pathData}" stroke="var(--primary)" stroke-width="2" stroke-dasharray="5,5" fill="rgba(var(--primary-rgb), 0.1)" />`;
      svgContainer.appendChild(lassoSvg);
    }

    // Grainline preview
    if (Engine.settings.activeGrainlinePoints.length > 0) {
      const grainlineSvg = el("svg", { 
        style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;" 
      });
      const pts = Engine.settings.activeGrainlinePoints;
      if (pts.length === 2) {
        grainlineSvg.innerHTML = `<line x1="${pts[0].x}" y1="${pts[0].y}" x2="${pts[1].x}" y2="${pts[1].y}" stroke="red" stroke-width="2" stroke-dasharray="4,4" />`;
        svgContainer.appendChild(grainlineSvg);
      }
    }
  };

  const arrangeActions = {
    refresh: () => refreshInternal(),
    fitToScreen: () => { Engine.fitToScreen(workspace, svgContainer); refreshInternal(); },
    export: async (format: "pdf" | "svg", fileName: string, loadAfterExport?: boolean) => {
      let svgContent = `<g id="arrange-workspace">`;
      
      const ppi = Engine.settings.fabricDimensions.unit === "cm" ? 72 / 2.54 : 72;
      const fw = Engine.settings.fabricDimensions.width * ppi;
      const fh = Engine.settings.fabricDimensions.length * ppi;
      
      svgContent += `<rect x="200" y="50" width="${fw}" height="${fh}" fill="none" stroke="#ccc" stroke-dasharray="4,4" />`;
      
      for (const overlay of Engine.settings.overlays) {
        if (!overlay.visible) continue;
        const src = overlayCache[overlay.id];
        if (!src) continue;
        
        const t = overlay.transform;
        const transformStr = `translate(${200 + t.x}, ${50 + t.y}) rotate(${t.r}) scale(${t.scaleX}, ${t.scaleY})`;
        
        if (src.startsWith("<svg")) {
           svgContent += `<g transform="${transformStr}">${src}</g>`;
        } else {
           const wrapper = svgContainer.querySelector(`[data-overlay-id="${overlay.id}"]`);
           const img = wrapper?.querySelector("img") as HTMLImageElement;
           let w = 1000, h = 1000;
           if (img) {
             w = img.naturalWidth || img.clientWidth || 1000;
             h = img.naturalHeight || img.clientHeight || 1000;
           }
           svgContent += `<g transform="${transformStr}"><image href="${src}" width="${w}" height="${h}" /></g>`;
        }
      }
      svgContent += `</g>`;
      
      const tempSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      tempSvg.style.position = "absolute";
      tempSvg.style.visibility = "hidden";
      tempSvg.innerHTML = svgContent;
      document.body.appendChild(tempSvg);
      
      let bx = 0, by = 0, bw = 2000, bh = 2000;
      try {
        const g = tempSvg.firstElementChild as SVGGElement;
        const bbox = g.getBBox();
        bx = bbox.x - 50;
        by = bbox.y - 50;
        bw = bbox.width + 100;
        bh = bbox.height + 100;
      } catch (e) {}
      document.body.removeChild(tempSvg);
      
      const fullSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bx} ${by} ${bw} ${bh}" width="${bw}" height="${bh}">${svgContent}</svg>`;
      
      await exportSvgContent(fullSvg, format, fileName, loadAfterExport);
    }
  };

  let toolbar = renderArrangeToolbar(arrangeActions);
  let layersPanel = renderLayersPanel({ refresh: () => refreshInternal() });

  const refreshInternal = () => {
    renderWorkspaceContent();
    const newLayersPanel = renderLayersPanel({ refresh: () => refreshInternal() });
    if (layersPanel.parentNode) layersPanel.replaceWith(newLayersPanel);
    layersPanel = newLayersPanel;

    const newToolbar = renderArrangeToolbar(arrangeActions);
    if (toolbar.parentNode) toolbar.replaceWith(newToolbar);
    toolbar = newToolbar;
  };

  const cleanupGestures = setupArrangeGestures({
    workspace,
    svgContainer: svgContainer as any,
    refreshView: refreshInternal
  });

  renderWorkspaceContent();

  // Fit to screen on initial load once layout is ready
  requestAnimationFrame(() => {
    Engine.fitToScreen(workspace, svgContainer);
  });

  const element = el("div", { class: "view-arrange", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    toolbar,
    el("div", { style: "flex: 1; display: flex; flex-direction: row; overflow: hidden;" }, [
      layersPanel,
      workspace
    ])
  ]) as HTMLElement;

  return {
    element,
    destroy: () => {
      cleanupGestures();
    }
  };
}
