import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderTraceSetupMenu, renderTraceDrawingMenu, TraceActions } from "@/components/trace-toolbar";
import { renderStepper } from "@/components/stepper";

type TraceTab = "setup" | "trace";
let activeTab: TraceTab = "setup";

export async function renderTraceView() {
  const paper = (await import("paper")).default;
  const refreshView = () => state.triggerNotify();
  const imageUrl = Engine.getImageUrl();

  const updateUI = () => {
    const tw = Engine.settings.realWidth;
    const th = Engine.settings.realHeight;
    
    // Manually update stepper positions without re-rendering the whole view
    const wOverlay = document.querySelector(".width-stepper") as HTMLElement;
    const hOverlay = document.querySelector(".height-stepper") as HTMLElement;
    if (wOverlay) wOverlay.style.top = `calc(50% - ${th / 2}px - 10px)`;
    if (hOverlay) hOverlay.style.left = `calc(50% - ${tw / 2}px - 10px)`;
    
    draw();
  };

  const widthStepper = renderStepper(Engine.settings.realWidth, 10, null, (val) => {
    Engine.settings.realWidth = val;
    updateUI();
  });
  const heightStepper = renderStepper(Engine.settings.realHeight, 10, null, (val) => {
    Engine.settings.realHeight = val;
    updateUI();
  });

  const canvas = el("canvas", { 
    class: "trace-canvas", 
    style: "width: 100%; height: 100%; display: block;" 
  }) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let dragIdx = -1;

  const draw = () => {
    if (!ctx) return;
    
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    ctx.clearRect(0, 0, width, height);
    const tw = Engine.settings.realWidth;
    const th = Engine.settings.realHeight;

    const cx = width / 2, cy = height / 2;

    // 1. Draw Extended Background Grid (Gray)
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    const step = 40;
    const ext = 120;
    ctx.beginPath();
    for (let x = cx - tw / 2 - ext; x <= cx + tw / 2 + ext; x += step) {
      ctx.moveTo(x, cy - th / 2 - ext); ctx.lineTo(x, cy + th / 2 + ext);
    }
    for (let y = cy - th / 2 - ext; y <= cy + th / 2 + ext; y += step) {
      ctx.moveTo(cx - tw / 2 - ext, y); ctx.lineTo(cx + tw / 2 + ext, y);
    }
    ctx.stroke();

    // 2. Draw Target Grid Outline (Thick)
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 3;
    ctx.strokeRect(cx - tw / 2, cy - th / 2, tw, th);

    // 3. Draw Perspective Handles
    Engine.settings.corners.forEach((p, i) => {
      ctx.fillStyle = dragIdx === i ? "#7e22ce" : "#3b82f6";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Draw connection lines for the pattern outline
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = "#3b82f6";
    ctx.beginPath();
    ctx.moveTo(Engine.settings.corners[0].x, Engine.settings.corners[0].y);
    Engine.settings.corners.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
  };

  const setupInteractions = () => {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    draw();

    canvas.onpointerdown = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      dragIdx = Engine.settings.corners.findIndex(p => Math.hypot(p.x - x, p.y - y) < 15);
      if (dragIdx !== -1) canvas.setPointerCapture(e.pointerId);
    };

    canvas.onpointermove = (e) => {
      if (dragIdx === -1) return;
      const rect = canvas.getBoundingClientRect();
      Engine.settings.corners[dragIdx] = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      draw();
    };

    canvas.onpointerup = () => { dragIdx = -1; draw(); };
  };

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
      Engine.resetCorners(canvas.width, canvas.height); 
      draw(); 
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
  setTimeout(() => {
    if (activeTab === "setup") setupInteractions();
    else initPaper(canvas);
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

  const currentTw = Engine.settings.realWidth;
  const currentTh = Engine.settings.realHeight;

  const steppers = activeTab === "setup" ? [
    el("div", { 
      class: "trace-stepper-overlay width-stepper", 
      style: `position: absolute; left: 50%; top: calc(50% - ${currentTh / 2}px - 10px); transform: translate(-50%, -100%); z-index: 10;` 
    }, [widthStepper]),
    el("div", { 
      class: "trace-stepper-overlay height-stepper", 
      style: `position: absolute; left: calc(50% - ${currentTw / 2}px - 10px); top: 50%; transform: translate(-100%, -50%) rotate(-90deg); z-index: 10;` 
    }, [heightStepper])
  ] : [];

  return el("div", { class: "view-trace", style: "display: flex; flex-direction: column; height: 100%; overflow: hidden;" }, [
    toolbar,
    el("div", { class: "trace-container", style: "flex: 1; min-height: 0; position: relative;" }, [
      el("div", { class: "trace-workspace", style: "width: 100%; height: 100%; position: relative; overflow: hidden;" }, [
        el("div", { 
          class: "image-setup-layer", 
          style: imageUrl ? `background-image: url("${imageUrl}"); opacity: 0.5; position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center;` : "" 
        }),
        canvas,
        ...steppers
      ])
    ]),
    el("div", { class: "prep-status" }, [
      activeTab === "setup" ? "Drag pattern corners to match the grid" : "Trace the pattern lines"
    ])
  ]);
}