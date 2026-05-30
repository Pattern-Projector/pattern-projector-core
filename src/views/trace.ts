import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import * as Calibration from "@/views/calibration";
import { renderTraceSetupMenu, renderTraceDrawingMenu, TraceActions } from "@/components/trace-toolbar";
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
    setupLayer = Calibration.renderCalibrationView(Engine.settings, { content: [imageLayer] });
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

  const tabControls = el("div", { class: "prep-tabs" }, [
    el("button", { class: `tab-btn ${activeTab === "setup" ? "active" : ""}`, onclick: () => { activeTab = "setup"; refreshView(); } }, [
      el("span", { class: "material-symbols-rounded" }, ["settings_overscan"]), "1. Image Setup"
    ]),
    el("button", { class: `tab-btn ${activeTab === "trace" ? "active" : ""}`, onclick: () => { activeTab = "trace"; refreshView(); } }, [
      el("span", { class: "material-symbols-rounded" }, ["draw"]), "2. Trace Pattern"
    ]),
  ]);

  const toolbar = el("div", { class: "trace-toolbar" }, [
    tabControls,
    el("div", { class: "toolbar-section" }, [
      activeTab === "setup" ? renderTraceSetupMenu(Engine.settings, actions) : renderTraceDrawingMenu(actions)
    ])
  ]);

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