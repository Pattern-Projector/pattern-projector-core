import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { state } from "@/state";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import { renderWarningBanner } from "@/components/warning-banner";
import { updateSvgGrid } from "./render";
import { getPointInQuad, getNormalizedCoords, isQuadConvexProjective } from "@/lib/canvas-utils";
import type { CalibrateSettings } from "@/views/project/engine";
import "@/components/calibrate-grid/index.css";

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

/** Shared controls for calibration (Reset, Move tool, Mode, Marker size) */
export function renderCalibrateControls(s: CalibrateSettings, onUpdate: () => void, onReset: () => void, onSave?: () => void, hideModeSelector: boolean = false) {
  return [
    el("button", { 
      class: "btn-ghost icon-only", 
      title: t("Header.delete"),
      onclick: () => { onReset(); onUpdate(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["delete"])]),
    el("button", {
      class: `btn-ghost icon-only ${s.showMovement ? "active" : ""}`,
      title: s.showMovement ? `${t("Header.hideMovement") || "Hide move tool"} (P)` : `${t("Header.showMovement") || "Show move tool"} (P)`,
      onclick: () => {
        s.showMovement = !s.showMovement;
        onUpdate();
        onSave?.();
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["open_with"])]),
    ...(hideModeSelector ? [] : [renderCalibrateModeSelector(s, onUpdate, onSave)]),
    ...(s.calibrationMode === "custom_marker" && !hideModeSelector ? [
      renderStepper(s.handleUnitsX, 1, 100, (val) => {
        s.handleUnitsX = Number(val); s.handleUnitsY = Number(val);
        if (s.points.length === 5) {
          s.points[4] = getPointInQuad(s.points, 1, 1);
        }
        onUpdate();
        onSave?.();
      }, 1)
    ] : []),
    ...(s.calibrationMode === "custom_grid" ? [renderUnitSelector(s, onUpdate, onSave)] : []),
  ];
}

function distToSegment(p: { x: number, y: number }, p1: { x: number, y: number }, p2: { x: number, y: number }): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - p1.x, p.y - p1.y);
  let t = ((p.x - p1.x) * dx + (p.y - p1.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (p1.x + t * dx), p.y - (p1.y + t * dy));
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
  let dragIndices: number[] = [];
  let focusIndices: number[] = [];
  let dragOffsets: { x: number, y: number }[] = [];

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
    updateSvgGrid(svgOverlay, s, options.theme || document.documentElement.dataset.theme || "light", isOverlayVal, focusIndices, dragIndices);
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
        if (focusIndices.length <= 1) {
          const current = focusIndices[0] ?? -1;
          const next = e.shiftKey
            ? (current <= 0 ? count - 1 : current - 1)
            : (current >= count - 1 || current === -1 ? 0 : current + 1);
          focusIndices = [next];
        } else {
          const inc = e.shiftKey ? 3 : 1;
          focusIndices = focusIndices.map(c => (c + inc) % 4);
        }
        updateUI();
        if (focusIndices.length === 1 && s.points[focusIndices[0]]) {
          const r = container.getBoundingClientRect();
          options.onDragHandle?.(r.left + s.points[focusIndices[0]].x, r.top + s.points[focusIndices[0]].y, true);
        }
        options.onUpdate?.();
      }
      if (focusIndices.length > 0 && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        for (const idx of focusIndices) {
          const p = s.points[idx];
          if (!p) continue;
          if (e.key === "ArrowUp") p.y -= step;
          if (e.key === "ArrowDown") p.y += step;
          if (e.key === "ArrowLeft") p.x -= step;
          if (e.key === "ArrowRight") p.x += step;
        }
        if (focusIndices.includes(4) && focusIndices.length === 1) {
          const { u, v } = getNormalizedCoords(s.points[4], s.points);
          s.width = Math.max(1, s.handleUnitsX / u);
          s.height = Math.max(1, s.handleUnitsY / v);
        } else if (s.points.length >= 5) {
          s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
        }
        updateUI();
        if (focusIndices.length === 1 && s.points[focusIndices[0]]) {
          const r = container.getBoundingClientRect();
          options.onDragHandle?.(r.left + s.points[focusIndices[0]].x, r.top + s.points[focusIndices[0]].y, true);
        }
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
    if (!container.contains(e.target as Node) && !(e.target as HTMLElement)?.closest?.(".movement-pad")) {
      if (focusIndices.length > 0) {
        focusIndices = [];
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
  (container as any).updateUI = updateUI;
  (container as any).getFocusIdx = () => focusIndices[0] ?? -1;
  (container as any).setFocusIdx = (idx: number) => { focusIndices = idx >= 0 ? [idx] : []; updateUI(); };
  (container as any).getFocusIndices = () => focusIndices;
  (container as any).setFocusIndices = (indices: number[]) => { focusIndices = indices; updateUI(); };
  
  updateUI(); updateHandlesVisibility();

  container.onpointerdown = (e) => {
    const isOverlayVal = options.isOverlay ? options.isOverlay() : false;
    if (isOverlayVal) return;
    if ((e.target as HTMLElement)?.closest?.(".movement-pad")) return;
    
    container.focus();
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const cornerIdx = s.points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 24);
    if (cornerIdx !== -1) {
      dragIndices = [cornerIdx];
      focusIndices = [cornerIdx];
    } else {
      let edgeIdx = -1;
      let minEdgeDist = 20;
      if (s.points.length >= 4) {
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          const d = distToSegment({ x, y }, s.points[i], s.points[j]);
          if (d < minEdgeDist) {
            minEdgeDist = d;
            edgeIdx = i;
          }
        }
      }
      if (edgeIdx !== -1) {
        dragIndices = [edgeIdx, (edgeIdx + 1) % 4];
        focusIndices = [edgeIdx, (edgeIdx + 1) % 4];
      } else if (s.points.length >= 4) {
        const cx = (s.points[0].x + s.points[1].x + s.points[2].x + s.points[3].x) / 4;
        const cy = (s.points[0].y + s.points[1].y + s.points[2].y + s.points[3].y) / 4;
        if (Math.hypot(x - cx, y - cy) < 40) {
          dragIndices = [0, 1, 2, 3];
          focusIndices = [0, 1, 2, 3];
        } else {
          dragIndices = [];
          focusIndices = [];
        }
      } else {
        dragIndices = [];
        focusIndices = [];
      }
    }

    if (dragIndices.length > 0) {
      dragOffsets = dragIndices.map(idx => ({ x: s.points[idx].x - x, y: s.points[idx].y - y }));
      e.stopPropagation();
      container.setPointerCapture(e.pointerId);
      updateUI();
      if (dragIndices.length === 1 && s.points[dragIndices[0]]) {
        options.onDragHandle?.(r.left + s.points[dragIndices[0]].x, r.top + s.points[dragIndices[0]].y, true);
      }
    } else {
      updateUI();
      options.onDragHandle?.(0, 0, false);
    }
  };

  container.onpointermove = (e) => {
    if (dragIndices.length === 0) return;
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;

    if (dragIndices.length === 1 && dragIndices[0] === 4) {
      const targetPoint = { x: x + dragOffsets[0].x, y: y + dragOffsets[0].y };
      const { u, v } = getNormalizedCoords(targetPoint, s.points);
      const targetWidth = Math.max(1, Math.min(1000, s.handleUnitsX / u));
      const targetHeight = Math.max(1, Math.min(1000, s.handleUnitsY / (1 - v)));

      s.width = targetWidth;
      s.height = targetHeight;
      s.points[4] = getPointInQuad(s.points, s.handleUnitsX / targetWidth, (targetHeight - s.handleUnitsY) / targetHeight);
    } else {
      for (let k = 0; k < dragIndices.length; k++) {
        const idx = dragIndices[k];
        if (idx < 4) {
          s.points[idx] = { x: x + dragOffsets[k].x, y: y + dragOffsets[k].y };
        }
      }
      if (s.points.length === 5 && !dragIndices.includes(4)) {
        s.points[4] = getPointInQuad(s.points, s.handleUnitsX / s.width, (s.height - s.handleUnitsY) / s.height);
      }
    }
    if (dragIndices.length === 1 && s.points[dragIndices[0]]) {
      options.onDragHandle?.(r.left + s.points[dragIndices[0]].x, r.top + s.points[dragIndices[0]].y, true);
    }
    updateUI();
    options.onUpdate?.();
  };

  container.onpointerup = () => { 
    dragIndices = [];
    updateUI();
    if (focusIndices.length === 1 && s.points[focusIndices[0]]) {
      const r = container.getBoundingClientRect();
      options.onDragHandle?.(r.left + s.points[focusIndices[0]].x, r.top + s.points[focusIndices[0]].y, true);
    } else {
      options.onDragHandle?.(0, 0, false);
    }
    options.onSave?.(); 
  };

  return container;
}