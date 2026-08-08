import { state, type ViewResult } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderStepper } from "@/components/stepper";

import { setupTraceGestures } from "@/views/trace-gestures";

type TraceTab = "setup" | "trace";
// activeTab will be determined dynamically in renderTraceView

export async function renderTraceView(): Promise<ViewResult> {
  const refreshView = () => state.triggerNotify();
  const imageUrl = Engine.getImageUrl();
  const isImage = state.fileData instanceof Blob && state.fileData.type.startsWith("image/") && state.fileData.type !== "image/svg+xml";
  let activeTab: TraceTab = isImage ? "setup" : "trace";

  const workspace = el("div", { class: "trace-workspace", style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none;" }) as HTMLElement;
  const svgContainer = el("div", { style: "transform-origin: 0 0; width: 100%; height: 100%;" }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  const backgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  svgContainer.appendChild(backgroundLayer);
  
  const traceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10;" }) as SVGElement;
  svgContainer.appendChild(traceSvg);

  let setupLayer: HTMLElement | null = null;

  if (activeTab === "setup") {
    setupLayer = renderCalibrateGrid(Engine.settings, { 
      onUpdate: refreshView, 
      content: [backgroundLayer],
      theme: "light", // Document imagery typically requires light-mode calibration lines
      isLoaded: () => true,
      onSave: () => { /* no-op for trace view */ },
      onResetPoints: (width, height, s) => {
        Engine.resetCorners(width, height);
      }
    });
  }

  const renderTraceOverlay = () => {
    let html = "";
    
    // Draw completed lines
    Engine.settings.lines.forEach((line, index) => {
      const isSelected = Engine.settings.selectedLineIndex === index;
      const color = isSelected ? "var(--primary)" : "var(--contrast)";
      const weight = 2;
      
      if (line.cx !== undefined && line.cy !== undefined) {
        html += `<path d="M ${line.x1} ${line.y1} Q ${line.cx} ${line.cy} ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" />`;
      } else {
        html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${color}" stroke-width="${weight}" />`;
      }
      
      // Invisible hit target
      if (line.cx !== undefined && line.cy !== undefined) {
        html += `<path d="M ${line.x1} ${line.y1} Q ${line.cx} ${line.cy} ${line.x2} ${line.y2}" stroke="transparent" stroke-width="15" fill="none" class="trace-line-hit-target" data-line-index="${index}" style="cursor: pointer;" />`;
      } else {
        html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="transparent" stroke-width="15" class="trace-line-hit-target" data-line-index="${index}" style="cursor: pointer;" />`;
      }
      
      // Handles if selected
      if (isSelected) {
        html += `<circle cx="${line.x1}" cy="${line.y1}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-line-index="${index}" data-handle-type="start" style="cursor: move;" />`;
        html += `<circle cx="${line.x2}" cy="${line.y2}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-line-index="${index}" data-handle-type="end" style="cursor: move;" />`;
        
        const cx = line.cx !== undefined ? line.cx : (line.x1 + line.x2) / 2;
        const cy = line.cy !== undefined ? line.cy : (line.y1 + line.y2) / 2;
        html += `<circle cx="${cx}" cy="${cy}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-line-index="${index}" data-handle-type="control" style="cursor: move;" />`;
      }
    });
    
    // Draw current trace points (preview)
    const pts = Engine.settings.currentTracePoints;
    for (let i = 0; i < pts.length; i++) {
      html += `<circle cx="${pts[i].x}" cy="${pts[i].y}" r="4" fill="var(--contrast)" />`;
    }
    
    traceSvg.innerHTML = html;
  };

  if (activeTab === "trace") {
    renderTraceOverlay();
  }

  const actions: TraceActions = {
    refresh: refreshView,
    resetCorners: () => { 
      Engine.settings.points = []; 
      refreshView(); 
    },
    exportSVG: () => {
      // Implement basic SVG export
      const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000">${traceSvg.innerHTML}</svg>`;
      const blob = new Blob([svgData], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = "traced-pattern.svg"; a.click();
      URL.revokeObjectURL(url);
    }
  };

  let toolbar = renderTraceToolbar(
    activeTab,
    isImage,
    Engine.settings,
    actions,
    (tab) => {
      activeTab = tab as TraceTab;
      refreshView();
    }
  );

  const refreshInternal = () => {
    if (activeTab === "trace") {
      renderTraceOverlay();
    }
    const newToolbar = renderTraceToolbar(
      activeTab,
      isImage,
      Engine.settings,
      actions,
      (tab) => {
        activeTab = tab as TraceTab;
        refreshView();
      }
    );
    if (toolbar.parentNode) {
      toolbar.replaceWith(newToolbar);
    }
    toolbar = newToolbar;
  };

  let cleanupGestures: () => void = () => {};
  if (activeTab === "trace") {
    cleanupGestures = setupTraceGestures({
      workspace,
      svgContainer: svgContainer as any,
      refreshView: refreshInternal,
      updateTransform: () => {
        svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
      }
    });
  }

  const element = el("div", { class: "view-trace", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    toolbar,
    el("div", { style: "flex: 1; position: relative; overflow: hidden;" }, [
      activeTab === "setup" ? setupLayer! : workspace
    ]),
    el("div", { class: "trace-status" }, [
      activeTab === "setup" ? "Drag pattern corners to match the grid" : "Trace the pattern lines"
    ])
  ]) as HTMLElement;
  return {
    element,
    destroy: () => {
      cleanupGestures();
    },
  };
}