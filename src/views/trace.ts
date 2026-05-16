import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";

type TraceTab = "setup" | "trace";
let activeTab: TraceTab = "setup";

export async function renderTraceView() {
  const paper = (await import("paper")).default;

  const refreshView = () => state.triggerNotify();

  // Generate image source from current file data
  let imageUrl = "";
  if (state.fileData) {
    if (state.fileData.type.startsWith("image/")) {
      imageUrl = URL.createObjectURL(state.fileData as Blob);
    } else if (state.fileData.type.includes("pdf") && state.thumbnail) {
      // Fallback for PDFs: use the generated thumbnail SVG string
      imageUrl = `data:image/svg+xml;utf8,${encodeURIComponent(state.thumbnail)}`;
    }
  }

  // Workspace State
  const workspace = el("div", { class: "trace-workspace" });
  const imageOverlay = el("div", { 
    class: "image-setup-layer",
    style: imageUrl ? `background-image: url("${imageUrl}");` : ""
  });
  const drawingCanvas = el("canvas", { 
    class: "drawing-layer",
    resize: "true"
  }) as HTMLCanvasElement;

  // Paper.js Initialization
  setTimeout(() => {
    if (!drawingCanvas.isConnected) return;
    paper.setup(drawingCanvas);
    
    // Initialize a basic drawing tool when in Trace mode
    if (activeTab === "trace") {
      const tool = new paper.Tool();
      let currentPath: paper.Path | null = null;

      tool.onMouseDown = (event: paper.ToolEvent) => {
        currentPath = new paper.Path({
          strokeColor: "#7e22ce",
          strokeWidth: 2,
          strokeCap: "round"
        });
        currentPath.add(event.point);
      };

      tool.onMouseDrag = (event: paper.ToolEvent) => {
        if (currentPath) currentPath.add(event.point);
      };
    }
  }, 0);

  /** 
   * Setup Tab: Handles Perspective Correction 
   * Here we would implement the 4-point corner dragging.
   */
  const renderSetupControls = () => {
    return el("div", { class: "toolbar-menu-content" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Perspective"]),
        el("button", { class: "btn-ghost" }, [
          el("span", { class: "material-symbols-rounded" }, ["crop_free"]),
          "Reset Corners"
        ])
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, ["Real World Dimensions (mm)"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [
          el("input", { type: "number", class: "technical-input", placeholder: "Width", style: "width: 80px;" }),
          el("input", { type: "number", class: "technical-input", placeholder: "Height", style: "width: 80px;" })
        ])
      ])
    ]);
  };

  /**
   * Trace Tab: SVG Path Drawing
   * This is where Paper.js or your custom pen tool logic would live.
   */
  const renderTraceControls = () => {
    return el("div", { class: "toolbar-menu-content" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, ["Tools"]),
        el("div", { style: "display: flex; gap: 0.5rem;" }, [
          el("button", { class: "btn-ghost active" }, [
            el("span", { class: "material-symbols-rounded" }, ["edit"])
          ]),
          el("button", { class: "btn-ghost" }, [
            el("span", { class: "material-symbols-rounded" }, ["near_me"])
          ])
        ])
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, ["Path"]),
        el("button", { class: "btn-primary", onclick: () => exportTraceSVG() }, [
          el("span", { class: "material-symbols-rounded" }, ["download"]),
          "Save SVG"
        ])
      ])
    ]);
  };

  const exportTraceSVG = () => {
    if (!paper.project) return;
    const svgData = paper.project.exportSVG({ asString: true }) as string;
    const blob = new Blob([svgData], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "traced-pattern.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabControls = el("div", { class: "prep-tabs" }, [
    el("button", { 
      class: `tab-btn ${activeTab === "setup" ? "active" : ""}`, 
      onclick: () => { activeTab = "setup"; refreshView(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["settings_overscan"]), "1. Image Setup"]),
    el("button", { 
      class: `tab-btn ${activeTab === "trace" ? "active" : ""}`, 
      onclick: () => { activeTab = "trace"; refreshView(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["draw"]), "2. Trace Pattern"]),
  ]);

  const toolbar = el("div", { class: "prep-toolbar" }, [
    tabControls,
    el("div", { class: "toolbar-section" }, [
      activeTab === "setup" ? renderSetupControls() : renderTraceControls()
    ])
  ]);

  // Main View Structure
  return el("div", { class: "view-trace" }, [
    toolbar,
    el("div", { class: "trace-container" }, [
      workspace.append(
        imageOverlay,
        drawingCanvas
      ) as any || workspace
    ]),
    // Floating hint
    el("div", { class: "prep-status" }, [
      activeTab === "setup" 
        ? "Drag corners to match the physical pattern edges" 
        : "Click to place points. Drag for curves."
    ])
  ]);
}