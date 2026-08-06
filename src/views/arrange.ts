import { state, type ViewResult } from "@/state";
import { el } from "@/lib/dom";
import * as Engine from "@/views/arrange-engine";
import { renderArrangeToolbar } from "@/views/arrange-toolbar";
import { setupArrangeGestures } from "@/views/arrange-gestures";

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


  const workspace = el("div", { 
    class: "arrange-workspace", 
    style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none; background: var(--bg-alt);" 
  }) as HTMLElement;
  
  const svgContainer = el("div", { 
    style: `transform-origin: 0 0; width: 100%; height: 100%; transform: translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale});` 
  }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  // Render fabric boundary
  // Determine points per inch, let's assume 72ppi or just use scale
  // We'll treat 1 unit as 1 pixel * zoomScale, but let's base it on 72 ppi for "in".
  const ppi = Engine.settings.fabricDimensions.unit === "cm" ? 72 / 2.54 : 72;
  const fw = Engine.settings.fabricDimensions.width * ppi;
  const fh = Engine.settings.fabricDimensions.length * ppi;

  const fabricRect = el("div", {
    style: `position: absolute; top: 50px; left: 200px; width: ${fw}px; height: ${fh}px; background: white; border: 1px dashed #ccc; pointer-events: none;`
  });
  svgContainer.appendChild(fabricRect);

  const renderWorkspaceContent = async () => {
    svgContainer.innerHTML = "";
    svgContainer.appendChild(fabricRect);

    if (state.fileData) {
      let mainSrc = "";
      let isSvg = false;
      if (state.thumbnail) {
        if (state.thumbnail.startsWith("<svg")) {
          mainSrc = state.thumbnail;
          isSvg = true;
        } else {
          mainSrc = state.thumbnail;
        }
      } else {
        mainSrc = await Engine.getOverlayImage({ id: "main", name: state.currentFileName, fileData: state.fileData, transform: {x:0, y:0, r:0} });
        if (mainSrc && mainSrc.startsWith("<svg")) {
          isSvg = true;
        } else if (mainSrc && mainSrc.startsWith("data:image/svg+xml")) {
          // If it was already encoded
        }
      }
      
      if (mainSrc) {
        if (isSvg) {
          const mainLayer = el("div", {
            style: "position: absolute; top: 50px; left: 200px; opacity: 0.5;",
            innerHTML: mainSrc
          });
          ensureSvgSizing(mainLayer);
          svgContainer.appendChild(mainLayer);
        } else {
          const mainLayer = el("img", {
            src: mainSrc,
            style: "position: absolute; top: 50px; left: 200px; opacity: 0.5; pointer-events: none; max-width: none;"
          });
          svgContainer.appendChild(mainLayer);
        }
      }
    }

    const overlayCache: Record<string, string> = {};
    for (const overlay of Engine.settings.overlays) {
      const src = await Engine.getOverlayImage(overlay);
      if (src) overlayCache[overlay.id] = src;
    }

    for (const overlay of Engine.settings.overlays) {
      const src = overlayCache[overlay.id];
      if (!src) continue;

      const isSelected = Engine.settings.selectedOverlayId === overlay.id;
      
      const contentDiv = src.startsWith("<svg") ? el("div", { innerHTML: src }) : el("img", { src: src, style: "pointer-events: none; max-width: none;" });
      ensureSvgSizing(contentDiv);

      const wrapper = el("div", {
        class: "overlay-wrapper",
        "data-overlay-id": overlay.id,
        style: `position: absolute; top: 50px; left: 200px; transform: translate(${overlay.transform.x}px, ${overlay.transform.y}px) rotate(${overlay.transform.r}deg); cursor: move; ${isSelected ? "box-shadow: 0 0 0 2px var(--primary);" : ""}`
      }, [contentDiv]);
      svgContainer.appendChild(wrapper);
    }

    for (const piece of Engine.settings.cutPieces) {
      if (piece.inTray) continue;
      
      const src = overlayCache[piece.sourceOverlayId];
      if (!src) continue;

      const isSelected = Engine.settings.selectedPieceId === piece.id;
      
      const clipId = `clip_${piece.id}`;
      let pathData = piece.clipPathPoints.map((p, i) => `${i===0?'M':'L'} ${p.x} ${p.y}`).join(' ') + ' Z';
      
      const wrapper = el("div", {
        class: "piece-wrapper",
        "data-piece-id": piece.id,
        style: `position: absolute; top: 0; left: 0; transform: translate(${piece.transform.x}px, ${piece.transform.y}px) rotate(${piece.transform.r}deg) scale(${piece.transform.scaleX}, ${piece.transform.scaleY}); cursor: move; filter: drop-shadow(0 2px 5px rgba(0,0,0,0.2)); ${isSelected ? "box-shadow: 0 0 0 2px var(--primary);" : ""}`
      });

      const svgDef = `<svg style="position: absolute; width: 0; height: 0;"><defs><clipPath id="${clipId}"><path d="${pathData}" /></clipPath></defs></svg>`;
      const content = src.startsWith("<svg") 
        ? `<div style="clip-path: url(#${clipId});">${src}</div>` 
        : `<img src="${src}" style="clip-path: url(#${clipId}); pointer-events: none; max-width: none;" />`;
      
      let grainlineOverlay = "";
      if (piece.grainline) {
        grainlineOverlay = `<svg style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;">
          <line x1="${piece.grainline.x1}" y1="${piece.grainline.y1}" x2="${piece.grainline.x2}" y2="${piece.grainline.y2}" stroke="red" stroke-width="2" />
        </svg>`;
      }
        
      wrapper.innerHTML = svgDef + content + grainlineOverlay;
      ensureSvgSizing(wrapper);
      svgContainer.appendChild(wrapper);
    }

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

  const renderTray = () => {
    const trayPieces = Engine.settings.cutPieces.filter(p => p.inTray);
    return el("div", {
      class: "arrange-tray",
      style: "position: absolute; left: 0; top: 0; bottom: 0; width: 150px; background: var(--bg); border-right: 1px solid var(--border); overflow-y: auto; padding: 0.5rem; display: flex; flex-direction: column; gap: 0.5rem; z-index: 20;"
    }, [
      el("div", { style: "font-weight: 500; font-size: 0.8rem; text-transform: uppercase; color: var(--text-muted); margin-bottom: 0.5rem;" }, ["Cut Pieces"]),
      ...trayPieces.map(piece => {
        return el("div", {
          class: "piece-wrapper",
          "data-piece-id": piece.id,
          style: "width: 100%; height: 100px; background: var(--bg-alt); border: 1px solid var(--border); border-radius: var(--radius); cursor: grab; position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center;"
        }, [
          el("div", { style: "font-size: 0.8rem; color: var(--text-muted);" }, ["Piece"])
        ]);
      })
    ]);
  };

  let toolbar = renderArrangeToolbar({ refresh: () => refreshInternal() });
  let tray = renderTray();

  const refreshInternal = () => {
    renderWorkspaceContent();
    const newTray = renderTray();
    if (tray.parentNode) tray.replaceWith(newTray);
    tray = newTray;

    const newToolbar = renderArrangeToolbar({ refresh: () => refreshInternal() });
    if (toolbar.parentNode) toolbar.replaceWith(newToolbar);
    toolbar = newToolbar;
  };

  const cleanupGestures = setupArrangeGestures({
    workspace,
    svgContainer: svgContainer as any,
    refreshView: refreshInternal
  });

  renderWorkspaceContent();

  const element = el("div", { class: "view-arrange", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    toolbar,
    el("div", { style: "flex: 1; position: relative;" }, [
      tray,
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
