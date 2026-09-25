import { state, type ViewResult } from "@/state";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { exportSvgContent } from "@/lib/pdf-export";
import { setupTraceGestures } from "@/views/trace-gestures";
import { getPpi } from "./trace-math";
import type { TraceViewState, TraceDOM, TraceContext } from "./trace-types";
import { getSetupLayer, refreshInternal, fitPatternToScreen, renderTraceOverlay } from "./trace-rendering";
import { initTraceEvents } from "./trace-init";

export async function renderTraceView(): Promise<ViewResult> {
  await Engine.loadPatternSettings(state.currentFileName);
  const imageUrl = Engine.getImageUrl();
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(state.currentFileName);
  
  const vs: TraceViewState = {
    activeTab: isImage ? "setup" : "trace",
    isImage,
    currentImageBounds: { minX: 0, minY: 0, maxX: 2304, maxY: 1536, width: 2304, height: 1536 },
    cachedImg: null,
    cachedImgSrc: "",
    setupLayer: null
  };

  const workspace = el("div", { class: "trace-workspace", style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none;" }) as HTMLElement;
  const svgContainer = el("div", { style: "position: absolute; top: 0; left: 0; transform-origin: 0 0; width: 100%; height: 100%; will-change: transform;" }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  const backgroundCanvas = el("canvas", { 
    class: "trace-background-canvas", 
    style: "position: absolute; top: 0; left: 0; pointer-events: none;" 
  }) as HTMLCanvasElement;
  svgContainer.appendChild(backgroundCanvas);

  const setupBackgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  
  const traceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10;" }) as SVGElement;
  svgContainer.appendChild(traceSvg);

  const magContent = el("div", { class: "magnifier-content trace-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: block;` });
  const magBackgroundCanvas = el("canvas", { 
    class: "trace-background-canvas", 
    style: "position: absolute; top: 0; left: 0; pointer-events: none;" 
  }) as HTMLCanvasElement;
  magContent.appendChild(magBackgroundCanvas);
  
  const magTraceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10; background-color: transparent !important;" }) as SVGElement;
  magContent.appendChild(magTraceSvg);

  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);

  const piecesPanel = el("div"); // placeholder to be replaced immediately in refreshInternal
  const traceWorkspaceContainer = el("div", { style: "flex: 1; display: flex; flex-direction: row; overflow: hidden; width: 100%; height: 100%;" }, [
    piecesPanel,
    workspace
  ]);

  const mainContainer = el("div", { style: "flex: 1; display: flex; flex-direction: column; position: relative; overflow: hidden;" });
  const toolbar = el("div");

  const dom: TraceDOM = {
    workspace, svgContainer, backgroundCanvas, setupBackgroundLayer, traceSvg,
    magContent, magBackgroundCanvas, magTraceSvg, crosshair, magnifier,
    mainContainer, traceWorkspaceContainer, piecesPanel, toolbar
  };

  const ctx: TraceContext = {
    dom,
    vs,
    refreshView: () => refreshInternal(ctx, actions, toggleMode),
    updateTransform: () => {
      dom.svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
    }
  };

  const toggleMode = () => {
    vs.activeTab = vs.activeTab === "setup" ? "trace" : "setup";
    if (vs.activeTab === "trace") {
      if (vs.setupLayer && vs.setupLayer.clientWidth > 50) {
        Engine.settings.setupWidth = vs.setupLayer.clientWidth;
        Engine.settings.setupHeight = vs.setupLayer.clientHeight;
        Engine.saveSettings();
      }
      mainContainer.replaceChildren(traceWorkspaceContainer);
      fitPatternToScreen(ctx);
    } else {
      mainContainer.replaceChildren(getSetupLayer(ctx));
    }
    ctx.refreshView();
  };

  const actions: TraceActions = {
    refresh: () => ctx.refreshView(),
    refreshCanvas: () => {
      if (vs.activeTab === "trace") {
        renderTraceOverlay(ctx);
      }
    },
    resetCorners: () => { 
      Engine.recordSnapshot();
      Engine.settings.points = []; 
      Engine.saveSettings();
      ctx.refreshView(); 
    },
    fitToScreen: () => {
      fitPatternToScreen(ctx);
      ctx.refreshView();
    },
    export: (format: "pdf" | "svg", fileName: string, loadAfterExport?: boolean) => {
      let x = 0, y = 0, w = svgContainer.clientWidth || 1000, h = svgContainer.clientHeight || 1000;
      try {
        const bbox = (traceSvg as SVGGraphicsElement).getBBox();
        if (bbox.width > 0 && bbox.height > 0) {
          x = bbox.x - 20;
          y = bbox.y - 20;
          w = bbox.width + 40;
          h = bbox.height + 40;
        }
      } catch (e) {}
      
      const vW = workspace.clientWidth || window.innerWidth || 1000;
      const vH = workspace.clientHeight || window.innerHeight || 800;
      const ppi = Engine.settings ? getPpi(Engine.settings, vW, vH) : 72;
      const physicalWidthInches = w / ppi;
      const physicalHeightInches = h / ppi;
      
      const tempSvg = traceSvg.cloneNode(true) as HTMLElement;
      tempSvg.querySelectorAll(".handle, .trace-line-hit-target, .trace-text-hit-target, .trace-stamp-hit-target").forEach((el) => el.remove());
      const calRect = tempSvg.querySelector("rect[stroke-dasharray='4 4']");
      if (calRect) calRect.remove();

      let cleanHtml = tempSvg.innerHTML
        .replace(/var\(--highlight\)/g, "#000000")
        .replace(/var\(--primary\)/g, "#000000")
        .replace(/var\(--text\)/g, "#000000")
        .replace(/fill="var\(--primary\)"/g, 'fill="#000000"')
        .replace(/fill="var\(--highlight\)"/g, 'fill="#000000"')
        .replace(/stroke="var\(--primary\)"/g, 'stroke="#000000"')
        .replace(/stroke="var\(--highlight\)"/g, 'stroke="#000000"')
        .replace(/currentColor/g, "#000000");

      const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="${physicalWidthInches}in" height="${physicalHeightInches}in" viewBox="${x} ${y} ${w} ${h}">${cleanHtml}</svg>`;
      exportSvgContent(svgData, format, fileName, loadAfterExport);
    },
    rotate: () => {
      Engine.recordSnapshot();
      Engine.settings.rotation = ((Engine.settings.rotation || 0) + 90) % 360;
      Engine.saveSettings();
      ctx.refreshView();
    },
    undo: () => {
      if (Engine.undo()) {
        ctx.refreshView();
      }
    },
    redo: () => {
      if (Engine.redo()) {
        ctx.refreshView();
      }
    }
  };

  mainContainer.replaceChildren(vs.activeTab === "setup" ? getSetupLayer(ctx) : traceWorkspaceContainer);

  let cleanupGestures = setupTraceGestures({
    workspace,
    svgContainer: svgContainer as any,
    magnifier,
    magContent,
    refreshView: () => ctx.refreshView(),
    updateTransform: () => ctx.updateTransform()
  });

  document.body.appendChild(magnifier);

  const element = el("div", { class: "view-trace", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    dom.toolbar,
    mainContainer
  ]) as HTMLElement;

  const cleanupEvents = initTraceEvents(ctx, actions, toggleMode);

  if (vs.activeTab === "trace" && Engine.settings.zoomScale === 1 && Engine.settings.panX === 0 && Engine.settings.panY === 0) {
    fitPatternToScreen(ctx);
  }

  ctx.refreshView();

  return {
    element,
    destroy: () => {
      cleanupGestures();
      cleanupEvents();
      if (document.body.contains(magnifier)) {
        document.body.removeChild(magnifier);
      }
    },
  };
}