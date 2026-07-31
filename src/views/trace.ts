import { state, type ViewResult } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderStepper } from "@/components/stepper";

type TraceTab = "setup" | "trace";
// activeTab will be determined dynamically in renderTraceView

export async function renderTraceView(): Promise<ViewResult> {
  const paper = (await import("paper")).default;
  const refreshView = () => state.triggerNotify();
  const imageUrl = Engine.getImageUrl();
  const isImage = state.fileData instanceof Blob && state.fileData.type.startsWith("image/") && state.fileData.type !== "image/svg+xml";
  let activeTab: TraceTab = isImage ? "setup" : "trace";

  const canvas = el("canvas", { class: "trace-canvas" }) as HTMLCanvasElement;

  let setupLayer: HTMLElement | null = null;

  if (activeTab === "setup") {
    const imageLayer = el("div", { 
      class: "image-setup-layer", 
      style: imageUrl ? `background-image: url("${imageUrl}"); opacity: 0.5; position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center;` : "" 
    });
    setupLayer = renderCalibrateGrid(Engine.settings, { 
      onUpdate: refreshView, 
      content: [imageLayer],
      theme: "light", // Document imagery typically requires light-mode calibration lines
      isLoaded: () => true,
      onSave: () => { /* no-op for trace view */ },
      onResetPoints: (width, height, s) => {
        Engine.resetCorners(width, height);
      }
    });
  }

  // Paper.js Initialization for the tracing tab
  const initPaper = (el: HTMLCanvasElement) => {
    paper.setup(el);
    const tool = new paper.Tool();
    let path: any = null;
    tool.onMouseDown = (e: any) => {
      path = new paper.Path({ strokeColor: "#7e22ce", strokeWidth: 2, strokeCap: "round" });
      path.add(e.point);
    };
    tool.onMouseDrag = (e: any) => path?.add(e.point);
  };

  const actions: TraceActions = {
    refresh: refreshView,
    resetCorners: () => { 
      Engine.settings.points = []; 
      refreshView(); 
    },
    exportSVG: () => {
      if (!paper.project) return;
      const svgData = paper.project.exportSVG({ asString: true }) as string;
      const blob = new Blob([svgData], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = "traced-pattern.svg"; a.click();
      URL.revokeObjectURL(url);
    }
  };

  // Handle canvas mounting
  const initTimeout = setTimeout(() => {
    if (activeTab === "trace") initPaper(canvas);
  }, 0);

  const toolbar = renderTraceToolbar(
    activeTab,
    isImage,
    Engine.settings,
    actions,
    (tab) => {
      activeTab = tab as TraceTab;
      refreshView();
    }
  );

  const element = el("div", { class: "view-trace" }, [
    toolbar,
    activeTab === "setup" ? setupLayer! : canvas,
    el("div", { class: "prep-status" }, [
      activeTab === "setup" ? "Drag pattern corners to match the grid" : "Trace the pattern lines"
    ])
  ]) as HTMLElement;
  return {
    element,
    destroy: () => {
      clearTimeout(initTimeout);
    },
  };
}