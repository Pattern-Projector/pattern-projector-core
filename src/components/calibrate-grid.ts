import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { state } from "@/state";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { drawHandles, updateSvgGrid } from "./calibrate-grid-render";
import { getPointInQuad, getNormalizedCoords } from "@/lib/canvas-utils";
import type { CalibrateSettings } from "@/views/project-engine";
import "@/components/calibrate-grid.css";

export function renderUnitSelector(s: CalibrateSettings, onUpdate: () => void, onSave?: () => void) {
  const options: DropdownOption[] = [{ value: "in", label: "in" }, { value: "cm", label: "cm" }];
  return renderDropdown(options, s.unit, (val) => {
    const newUnit = val as "in" | "cm";
    if (newUnit !== s.unit) {
      s.unit = newUnit;
      if (s.points.length === 5) {
        s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
      }
      onUpdate();
      onSave?.();
    }
  });
}

export function renderCalibrateModeSelector(s: CalibrateSettings, onUpdate: () => void, onSave?: () => void) {
  const options: DropdownOption[] = [
    { value: "2in", label: "2 in" },
    { value: "5cm", label: "5 cm" },
    { value: "custom_marker", label: "Custom Marker" },
    { value: "custom_grid", label: "Custom Grid" },
  ];
  return renderDropdown(options, s.calibrationMode, (val) => {
    const mode = val as any;
    s.calibrationMode = mode;
    if (mode === "2in") { s.unit = "in"; s.handleUnitsX = 2; s.handleUnitsY = 2; }
    else if (mode === "5cm") { s.unit = "cm"; s.handleUnitsX = 5; s.handleUnitsY = 5; }
    
    if (mode === "custom_grid") { if (s.points.length === 5) s.points.pop(); }
    else if (s.points.length === 4) {
      s.points.push(getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height));
    }
    if (s.points.length === 5) s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    onUpdate();
    onSave?.();
  });
}

/** Shared controls for calibration (Reset, Mode, Marker size) */
export function renderCalibrateControls(s: CalibrateSettings, onUpdate: () => void, onReset: () => void, onSave?: () => void) {
  return [
    el("button", { 
      class: "btn-ghost icon-only", 
      title: t("Header.delete"),
      onclick: () => { onReset(); onUpdate(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["restart_alt"])]),
    el("button", {
      class: `btn-ghost icon-only ${s.autoFullScreen ? 'active' : ''}`,
      title: "Auto Full Screen",
      onclick: (e: Event) => { 
        s.autoFullScreen = !s.autoFullScreen; 
        const btn = e.currentTarget as HTMLElement;
        btn.classList.toggle("active", s.autoFullScreen);
        if (!s.autoFullScreen && document.fullscreenElement) {
          document.exitFullscreen().catch(err => console.error("Error exiting full-screen:", err));
        } else if (s.autoFullScreen && !document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(err => console.error("Error entering full-screen:", err));
        }
        onUpdate(); 
        onSave?.(); 
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["fullscreen"])]),
    renderCalibrateModeSelector(s, onUpdate, onSave),
    ...(s.calibrationMode === "custom_marker" ? [
      renderStepper(s.handleUnitsX, 1, 100, (val) => {
        s.handleUnitsX = val; s.handleUnitsY = val;
        if (s.points.length === 5) {
          const { u, v } = getNormalizedCoords(s.points[4], s.points);
          s.width = Math.max(1, val / u); s.height = Math.max(1, val / v);
        }
        onUpdate();
        onSave?.();
      }),
      renderUnitSelector(s, onUpdate, onSave),
    ] : []),
    ...(s.calibrationMode === "custom_grid" ? [renderUnitSelector(s, onUpdate, onSave)] : []),
  ];
}

export function renderCalibrateGrid(s: CalibrateSettings, options: { 
  onUpdate: () => void, 
  onSave?: () => void,
  onResetPoints?: (width: number, height: number, s: CalibrateSettings) => void,
  isLoaded?: () => boolean,
  content?: Node[], 
  theme?: "light" | "dark" | "green", 
  isOverlay?: boolean, 
  hideGrid?: boolean 
}) {
  const canvas = el("canvas", { class: "calibrate-canvas" }) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let dragIdx = -1;
  let focusIdx = -1;

  const widthStepper = renderStepper(Math.round(s.width), 1, 1000, (val) => {
    s.width = val;
    if (s.points.length >= 5) {
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    }
    updateUI();
    options.onUpdate?.();
    options.onSave?.();
  });
  const heightStepper = renderStepper(Math.round(s.height), 1, 1000, (val) => {
    s.height = val;
    if (s.points.length >= 5) {
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    }
    updateUI();
    options.onUpdate?.();
    options.onSave?.();
  });

  const wOverlay = el("div", { class: "calibrate-stepper width-stepper" }, [widthStepper]);
  const hOverlay = el("div", { class: "calibrate-stepper height-stepper" }, [heightStepper]);
  const svgOverlay = el("svg", { class: "calibrate-grid-svg", style: "position: absolute; inset: 0; pointer-events: none; overflow: visible; color: currentColor; width: 100%; height: 100%;" }) as SVGSVGElement;

  const updateUI = () => {
    drawHandles(ctx, s, canvas, focusIdx, dragIdx, options.theme || document.documentElement.dataset.theme || "light");
    updateSvgGrid(svgOverlay, s, options.theme || document.documentElement.dataset.theme || "light", options.isOverlay || false);
    const pts = s.points;
    const isGrid = s.calibrationMode === "custom_grid" && !options.isOverlay;
    wOverlay.style.display = isGrid && pts.length >= 4 ? "flex" : "none";
    hOverlay.style.display = isGrid && pts.length >= 4 ? "flex" : "none";

    if (isGrid && pts.length >= 4) {
      const midTop = getPointInQuad(pts, 0.5, 0);
      const midLeft = getPointInQuad(pts, 0, 0.5);

      wOverlay.style.left = `${midTop.x}px`;
      wOverlay.style.top = `${midTop.y + 25}px`;

      hOverlay.style.left = `${midLeft.x + 25}px`;
      hOverlay.style.top = `${midLeft.y}px`;

      const wInput = wOverlay.querySelector("input") as HTMLInputElement;
      const hInput = hOverlay.querySelector("input") as HTMLInputElement;
      if (wInput) wInput.value = Math.round(s.width).toString();
      if (hInput) hInput.value = Math.round(s.height).toString();
    }
  };



  const container = el("div", { 
    class: `calibrate-workspace ${options.isOverlay ? "is-overlay" : ""}`,
    tabindex: "0",
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const count = s.points.length;
        if (count === 0) return;
        if (e.shiftKey) {
          focusIdx = (focusIdx <= 0) ? count - 1 : focusIdx - 1;
        } else {
          focusIdx = (focusIdx >= count - 1 || focusIdx === -1) ? 0 : focusIdx + 1;
        }
        updateUI();
        options.onUpdate?.();
      }
      if (focusIdx !== -1 && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        const p = s.points[focusIdx];
        const step = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowUp") p.y -= step;
        if (e.key === "ArrowDown") p.y += step;
        if (e.key === "ArrowLeft") p.x -= step;
        if (e.key === "ArrowRight") p.x += step;
        
        if (focusIdx < 4 && s.points.length >= 5) {
          s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
        } else if (focusIdx === 4) {
          const { u, v } = getNormalizedCoords(p, s.points);
          s.width = Math.max(1, s.handleUnitsX / u);
          s.height = Math.max(1, s.handleUnitsY / v);
        }
        updateUI();
        options.onSave?.();
        options.onUpdate?.();
      }
    }
  }, [
    ...(options.content || []),
    svgOverlay,
    canvas,
    wOverlay,
    hOverlay
  ]);

  // Observer to handle resizing correctly
  const ro = new ResizeObserver(() => {
    const isLoaded = options.isLoaded ? options.isLoaded() : true;
    if (isLoaded && s.points.length === 0) {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width > 0 && height > 0) {
        options.onResetPoints?.(width, height, s);
      }
    }
    updateUI();
  });

  const updateHandlesVisibility = () => {
    const isCal = (s as any).isCalibrating ?? true;
    canvas.style.display = isCal ? "block" : "none";
    
    const isLoaded = options.isLoaded ? options.isLoaded() : true;
    if (isCal && isLoaded && s.points.length === 0) {
      requestAnimationFrame(() => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width > 0 && height > 0 && s.points.length === 0) {
          options.onResetPoints?.(width, height, s);
          updateUI();
          options.onSave?.();
        }
      });
    } else {
      updateUI();
    }
  };

  ro.observe(container); // Start observing immediately
  ro.observe(canvas);
  
  const unsub = state.onViewChange(() => {
    if (!document.body.contains(container)) {
      unsub();
      ro.disconnect();
      return;
    }
    updateUI();
    updateHandlesVisibility();
  });

  state.onViewChange(() => {
    if (state.view === "project") updateHandlesVisibility();
  });

  (container as any).updateHandlesVisibility = updateHandlesVisibility;
  
  updateUI(); updateHandlesVisibility();

  canvas.onpointerdown = (e) => {
    if (options.isOverlay) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    dragIdx = s.points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 20);
    if (dragIdx !== -1) {
      focusIdx = dragIdx;
      canvas.setPointerCapture(e.pointerId);
      updateUI();
    }
  };

  canvas.onpointermove = (e) => {
    if (dragIdx === -1) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (dragIdx < 4) {
      s.points[dragIdx] = { x, y };
      if (s.points.length === 5) {
        s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
      }
    } else {
      const { u, v } = getNormalizedCoords({ x, y }, s.points);
      const targetWidth = Math.max(1, Math.min(1000, s.handleUnitsX / u));
      const targetHeight = Math.max(1, Math.min(1000, s.handleUnitsY / v));

      s.width = targetWidth;
      s.height = targetHeight;
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / targetWidth, s.handleUnitsY / targetHeight);
    }
    updateUI();
    options.onUpdate?.();
  };

  canvas.onpointerup = () => { 
    dragIdx = -1; 
    updateUI();
    options.onSave?.(); 
  };

  return container;
}