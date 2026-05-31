import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderStepper } from "@/components/stepper";

type TraceTab = "setup" | "trace";
let activeTab: TraceTab = "setup";

export async function renderTraceView() {
  const paper = (await import("paper")).default;
  const refreshView = () => state.triggerNotify();
  const imageUrl = Engine.getImageUrl();

  const canvas = el("canvas", { 
    class: "trace-canvas", 
    style: "width: 100%; height: 100%; display: block;" 
  }) as HTMLCanvasElement;

  let setupLayer: HTMLElement | null = null;

  if (activeTab === "setup") {
    const imageLayer = el("div", { 
      class: "image-setup-layer", 
      style: imageUrl ? `background-image: url("${imageUrl}"); opacity: 0.5; position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center;` : "" 
    });
    setupLayer = renderCalibrateGrid(Engine.settings, { onUpdate: refreshView, content: [imageLayer] });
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
    resetCorners: () => { refreshView(); },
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
  setTimeout(() => {
    if (activeTab === "trace") initPaper(canvas);
  }, 0);

  const toolbar = renderTraceToolbar(
    activeTab,
    Engine.settings,
    actions,
    (tab) => {
      activeTab = tab as TraceTab;
      refreshView();
    }
  );

  return el("div", { class: "view-trace", style: "display: flex; flex-direction: column; height: 100%; overflow: hidden;" }, [
    toolbar,
    el("div", { class: "trace-container", style: "flex: 1; min-height: 0; position: relative;" }, [
      el("div", { class: "trace-workspace", style: "width: 100%; height: 100%; position: relative; overflow: hidden;" }, [
        activeTab === "setup" ? setupLayer! : canvas,
      ])
    ]),
    el("div", { class: "prep-status" }, [
      activeTab === "setup" ? "Drag pattern corners to match the grid" : "Trace the pattern lines"
    ])
  ]);
}