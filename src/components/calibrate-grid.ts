import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { state } from "@/state";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { renderWarningBanner } from "@/components/warning-banner";
import { updateSvgGrid } from "./calibrate-grid-render";
import { getPointInQuad, getNormalizedCoords, isQuadConvexProjective } from "@/lib/canvas-utils";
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
export function renderCalibrateControls(s: CalibrateSettings, onUpdate: () => void, onReset: () => void, onSave?: () => void, hideModeSelector: boolean = false) {
  return [
    el("button", { 
      class: "btn-ghost icon-only", 
      title: t("Header.delete"),
      onclick: () => { onReset(); onUpdate(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["delete"])]),
    ...(hideModeSelector ? [] : [renderCalibrateModeSelector(s, onUpdate, onSave)]),
    ...(s.calibrationMode === "custom_marker" && !hideModeSelector ? [
      renderStepper(s.handleUnitsX, 1, 100, (val) => {
        s.handleUnitsX = Number(val); s.handleUnitsY = Number(val);
        if (s.points.length === 5) {
          s.points[4] = getPointInQuad(s.points, 1, 1);
        }
        onUpdate();
        onSave?.();
      }, "")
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
  isOverlay?: () => boolean, 
  hideGrid?: boolean,
  onDragHandle?: (x: number, y: number, isDragging: boolean) => void 
}) {
  let dragIdx = -1;
  let focusIdx = -1;
  let dragOffset = { x: 0, y: 0 };

  const widthStepper = renderStepper(s.width, 1, 1000, (val) => {
    s.width = val;
    if (s.points.length >= 5) {
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, (s.height - s.handleUnitsY) / s.height);
    }
    updateUI();
    options.onUpdate?.();
    options.onSave?.();
  });
  const heightStepper = renderStepper(s.height, 1, 1000, (val) => {
    s.height = val;
    if (s.points.length >= 5) {
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, (s.height - s.handleUnitsY) / s.height);
    }
    updateUI();
    options.onUpdate?.();
    options.onSave?.();
  });

  const wOverlay = el("div", { class: "calibrate-stepper width-stepper" }, [widthStepper]);
  const hOverlay = el("div", { class: "calibrate-stepper height-stepper" }, [heightStepper]);
  const svgOverlay = el("svg", { class: "calibrate-grid-svg", style: "position: absolute; inset: 0; pointer-events: none; overflow: visible; color: currentColor; width: 100%; height: 100%;" }) as SVGSVGElement;
  const warningBanner = renderWarningBanner(t("Core.warningCornersConvex") || "Adjust corners outward to form a 4-sided grid", false, () => {});

  const updateUI = () => {
    const isLoaded = options.isLoaded ? options.isLoaded() : true;
    if (isLoaded && s.points.length === 0) {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width > 0 && height > 0) {
        options.onResetPoints?.(width, height, s);
        options.onSave?.(); // Ensure we save the generated points!
      }
    }

    const isOverlayVal = options.isOverlay ? options.isOverlay() : false;
    updateSvgGrid(svgOverlay, s, options.theme || document.documentElement.dataset.theme || "light", isOverlayVal, focusIdx, dragIdx);
    const pts = s.points;
    const isConvex = isQuadConvexProjective(pts, s.width, s.height);
    const isCal = (s as any).isCalibrating ?? true;
    warningBanner.style.display = (!isConvex && isCal && !isOverlayVal && pts.length >= 4) ? "block" : "none";

    const isGrid = s.calibrationMode === "custom_grid" && !isOverlayVal && isConvex;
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
      if (wInput && document.activeElement !== wInput) wInput.value = s.width.toString();
      if (hInput && document.activeElement !== hInput) hInput.value = s.height.toString();
    }
  };

  const container = el("div", { 
    class: `calibrate-workspace`,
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
        if (focusIdx !== -1 && s.points[focusIdx]) {
          const r = container.getBoundingClientRect();
          options.onDragHandle?.(r.left + s.points[focusIdx].x, r.top + s.points[focusIdx].y, true);
        }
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
        const r = container.getBoundingClientRect();
        options.onDragHandle?.(r.left + s.points[focusIdx].x, r.top + s.points[focusIdx].y, true);
        options.onSave?.();
        options.onUpdate?.();
      }
    }
  }, [
    ...(options.content || []),
    svgOverlay,
    wOverlay,
    hOverlay,
    warningBanner
  ]) as HTMLElement;

  if (options.theme) {
    container.dataset.theme = options.theme;
  }

  // Observer to handle resizing correctly
  const ro = new ResizeObserver(() => {
    updateUI();
  });

  const updateHandlesVisibility = () => {
    const isLoaded = options.isLoaded ? options.isLoaded() : true;
    const isCal = (s as any).isCalibrating ?? true;
    if (isCal && isLoaded && s.points.length === 0) {
      requestAnimationFrame(() => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width > 0 && height > 0 && s.points.length === 0) {
          options.onResetPoints?.(width, height, s);
          updateUI();
        }
      });
    } else {
      updateUI();
    }

    const isOverlayVal = options.isOverlay ? options.isOverlay() : false;
    container.classList.toggle("is-overlay", isOverlayVal);
  };

  ro.observe(container); // Start observing immediately

  const onDocPointerDown = (e: PointerEvent) => {
    if (!container.contains(e.target as Node)) {
      if (focusIdx !== -1) {
        focusIdx = -1;
        updateUI();
        options.onDragHandle?.(0, 0, false);
      }
    }
  };
  document.addEventListener("pointerdown", onDocPointerDown);
  
  const unsub = state.onViewChange(() => {
    if (!document.body.contains(container)) {
      document.removeEventListener("pointerdown", onDocPointerDown);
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

  container.onpointerdown = (e) => {
    const isOverlayVal = options.isOverlay ? options.isOverlay() : false;
    if (isOverlayVal) return;
    
    container.focus();
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    dragIdx = s.points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 24);
    if (dragIdx !== -1) {
      dragOffset = { x: s.points[dragIdx].x - x, y: s.points[dragIdx].y - y };
      e.stopPropagation(); // prevent parent from stealing drag focus
      focusIdx = dragIdx;
      container.setPointerCapture(e.pointerId);
      updateUI();
      options.onDragHandle?.(r.left + s.points[dragIdx].x, r.top + s.points[dragIdx].y, true);
    } else {
      focusIdx = -1;
      updateUI();
      options.onDragHandle?.(0, 0, false);
    }
  };

  container.onpointermove = (e) => {
    if (dragIdx === -1) return;
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left + dragOffset.x, y = e.clientY - r.top + dragOffset.y;
    if (dragIdx < 4) {
      s.points[dragIdx] = { x, y };
      if (s.points.length === 5) {
        s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, (s.height - s.handleUnitsY) / s.height);
      }
    } else {
      const { u, v } = getNormalizedCoords({ x, y }, s.points);
      const targetWidth = Math.max(1, Math.min(1000, s.handleUnitsX / u));
      const targetHeight = Math.max(1, Math.min(1000, s.handleUnitsY / (1 - v)));

      s.width = targetWidth;
      s.height = targetHeight;
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / targetWidth, (targetHeight - s.handleUnitsY) / targetHeight);
    }
    options.onDragHandle?.(r.left + s.points[dragIdx].x, r.top + s.points[dragIdx].y, true);
    updateUI();
    options.onUpdate?.();
  };

  container.onpointerup = () => { 
    dragIdx = -1; 
    updateUI();
    if (focusIdx !== -1 && s.points[focusIdx]) {
      const r = container.getBoundingClientRect();
      options.onDragHandle?.(r.left + s.points[focusIdx].x, r.top + s.points[focusIdx].y, true);
    } else {
      options.onDragHandle?.(0, 0, false);
    }
    options.onSave?.(); 
  };

  return container;
}