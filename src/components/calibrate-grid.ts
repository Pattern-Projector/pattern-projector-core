import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import * as Engine from "@/views/project-engine";
import "@/components/calibrate-grid.css";

export function renderUnitSelector(s: Engine.CalibrateSettings, onUpdate: () => void, onSave?: () => void) {
  const options: DropdownOption[] = [{ value: "in", label: "in" }, { value: "cm", label: "cm" }];
  return renderDropdown(options, s.unit, (val) => {
    const newUnit = val as "in" | "cm";
    if (newUnit !== s.unit) {
      s.unit = newUnit;
      if (s.points.length === 5) {
        s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
      }
      onUpdate();
      onSave?.();
    }
  });
}

export function renderCalibrateModeSelector(s: Engine.CalibrateSettings, onUpdate: () => void, onSave?: () => void) {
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
      s.points.push(Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height));
    }
    if (s.points.length === 5) s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    onUpdate();
    onSave?.();
  });
}

/** Shared controls for calibration (Reset, Mode, Marker size) */
export function renderCalibrateControls(s: Engine.CalibrateSettings, onUpdate: () => void, onReset: () => void, onSave?: () => void) {
  return [
    el("button", { 
      class: "btn-ghost icon-only", 
      title: t("Header.delete"),
      onclick: () => { onReset(); onUpdate(); } 
    }, [el("span", { class: "material-symbols-rounded" }, ["restart_alt"])]),
    renderCalibrateModeSelector(s, onUpdate, onSave),
    ...(s.calibrationMode === "custom_marker" ? [
      renderStepper(s.handleUnitsX, 1, 100, (val) => {
        s.handleUnitsX = val; s.handleUnitsY = val;
        if (s.points.length === 5) {
          const { u, v } = Engine.getNormalizedCoords(s.points[4], s.points);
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

export function renderCalibrateGrid(s: Engine.CalibrateSettings, options: { onUpdate: () => void, content?: Node[], theme?: "light" | "dark" | "green", isOverlay?: boolean, hideGrid?: boolean }) {
  const canvas = el("canvas", { class: "calibrate-canvas" }) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let dragIdx = -1;
  let focusIdx = -1;

  const widthStepper = renderStepper(Math.round(s.width), 1, 1000, (val) => {
    s.width = val;
    if (s.points.length >= 5) {
      s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    }
    updateUI();
    options.onUpdate?.();
    Engine.saveSettings();
  });
  const heightStepper = renderStepper(Math.round(s.height), 1, 1000, (val) => {
    s.height = val;
    if (s.points.length >= 5) {
      s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
    }
    updateUI();
    options.onUpdate?.();
    Engine.saveSettings();
  });

  const wOverlay = el("div", { class: "calibrate-stepper width-stepper" }, [widthStepper]);
  const hOverlay = el("div", { class: "calibrate-stepper height-stepper" }, [heightStepper]);

  const updateUI = () => {
    draw();
    const pts = s.points;
    const isGrid = s.calibrationMode === "custom_grid" && !options.isOverlay;
    wOverlay.style.display = isGrid && pts.length >= 4 ? "flex" : "none";
    hOverlay.style.display = isGrid && pts.length >= 4 ? "flex" : "none";

    if (isGrid && pts.length >= 4) {
      const midTop = Engine.getPointInQuad(pts, 0.5, 0);
      const midLeft = Engine.getPointInQuad(pts, 0, 0.5);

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

  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.scale(dpr, dpr);
    }
    ctx.clearRect(0, 0, width, height);

    if (s.points.length === 0) {
      Engine.resetPoints(width, height, s as any);
    }

    const pts = s.points;
    const theme = options.theme || document.documentElement.dataset.theme || "light";
    const isLight = theme === "light";
    const isGreen = theme === "green";

    // If we are just an overlay, fade the lines significantly
    const alphaMultiplier = options.isOverlay ? 0.8 : 1.0;

    // Theme-based colors
    const strokeBase = isGreen ? "0, 255, 0" : (isLight ? "0, 0, 0" : "255, 255, 255");
    const outlineColor = isGreen ? "#00ff00" : (isLight ? "#000000" : "#ffffff");
    const globalAlpha = options.isOverlay ? 0.3 : 1.0;

    // Draw Quad Outline
    ctx.strokeStyle = outlineColor;
    ctx.globalAlpha = options.isOverlay ? 0.4 : 1.0;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();

    if (options.hideGrid) {
      drawHandles(outlineColor, strokeBase);
      return;
    }

    // Draw internal grid lines
    const rows = Math.round(s.height);
    const cols = Math.round(s.width);
    const calMatrix3x3 = Engine.getPerspectiveMatrix(pts, s.width, s.height);

    for (let i = 1; i < cols; i++) {
      const t = i / cols;
      const topX = pts[0].x + (pts[1].x - pts[0].x) * t;
      const topY = pts[0].y + (pts[1].y - pts[0].y) * t;
      const botX = pts[3].x + (pts[2].x - pts[3].x) * t;
      const botY = pts[3].y + (pts[2].y - pts[3].y) * t;

      // Pass 1: Thin line across full width/height for the entire grid
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${strokeBase}, 1.0)`;
      ctx.beginPath(); ctx.moveTo(topX, topY); ctx.lineTo(botX, botY); ctx.stroke();
    }
    for (let i = 1; i < rows; i++) {
      const t = i / rows;
      const leftX = pts[0].x + (pts[3].x - pts[0].x) * t;
      const leftY = pts[0].y + (pts[3].y - pts[0].y) * t;
      const rightX = pts[1].x + (pts[2].x - pts[1].x) * t;
      const rightY = pts[1].y + (pts[2].y - pts[1].y) * t;

      // Pass 1: Thin line
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${strokeBase}, 1.0)`;
      ctx.beginPath(); ctx.moveTo(leftX, leftY); ctx.lineTo(rightX, rightY); ctx.stroke();
    }

    // Draw thick marker perpendiculars (Top and Left edges to marker point)
    if (s.calibrationMode !== "custom_grid" && pts.length === 5 && !options.isOverlay) {
      const isMarkerActive = Engine.settings.activePointIndex === 4;
      ctx.lineWidth = 4;
      ctx.strokeStyle = isMarkerActive ? PURPLE_MARKER : `rgba(${strokeBase}, 1.0)`;
      ctx.lineJoin = "miter";
      const pTop = Engine.getPointInQuad(pts, s.handleUnitsX / s.width, 0);
      const pLeft = Engine.getPointInQuad(pts, 0, s.handleUnitsY / s.height);
      ctx.beginPath(); ctx.moveTo(pTop.x, pTop.y); ctx.lineTo(pts[4].x, pts[4].y); ctx.lineTo(pLeft.x, pLeft.y); ctx.stroke();
    }

    // Text Labels (Hidden in overlay mode to avoid clutter)
    if (s.calibrationMode !== "custom_grid" && !options.isOverlay) {
      ctx.fillStyle = `rgba(${strokeBase}, 0.9)`;
      ctx.font = "bold 48px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      const midTop = Engine.getPointInQuad(pts, 0.5, 0);
      ctx.fillText(`${Math.round(s.width)} ${s.unit}`, midTop.x, midTop.y + 55);

      const midLeft = Engine.getPointInQuad(pts, 0, 0.5);
      ctx.save();
      ctx.translate(midLeft.x + 65, midLeft.y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(`${Math.round(s.height)} ${s.unit}`, 0, 0);
      ctx.restore();
    }

    drawHandles(outlineColor, strokeBase);
    ctx.globalAlpha = 1.0;
  };

  const PURPLE_MARKER = "#9333ea";

  const drawHandles = (outlineColor: string, strokeBase: string) => {
    s.points.forEach((p, i) => {
      const isFocused = i === focusIdx || i === dragIdx;
      const isMarker = i === 4;
      const radius = isFocused ? 24 : 10;
      ctx.strokeStyle = isFocused ? (isMarker ? "#9333ea" : "#7e22ce") : outlineColor;
      ctx.lineWidth = isFocused ? 8 : 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Size label for the 5th marker
      if (isMarker) {
        ctx.fillStyle = isFocused ? ctx.strokeStyle : `rgba(${strokeBase}, 0.9)`;
        ctx.font = "bold 56px Inter, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(`${s.handleUnitsX}${s.unit}`, p.x + radius + 10, p.y + 20);
      }
    });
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
        Engine.settings.activePointIndex = focusIdx;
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
          s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
        } else if (focusIdx === 4) {
          const { u, v } = Engine.getNormalizedCoords(p, s.points);
          s.width = Math.max(1, s.handleUnitsX / u);
          s.height = Math.max(1, s.handleUnitsY / v);
        }
        updateUI();
        Engine.saveSettings();
        options.onUpdate?.();
      }
    }
  }, [
    ...(options.content || []),
    canvas,
    wOverlay,
    hOverlay
  ]);

  // Observer to handle resizing correctly
  const ro = new ResizeObserver(() => {
    if (s.points.length === 0) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 0 && height > 0) {
        Engine.resetPoints(width, height, s as any);
      }
    }
    updateUI();
  });
  setTimeout(() => {
    updateUI();
    ro.observe(container);
  }, 0);

  canvas.onpointerdown = (e) => {
    if (options.isOverlay) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    dragIdx = s.points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 20);
    if (dragIdx !== -1) {
      focusIdx = dragIdx;
      Engine.settings.activePointIndex = dragIdx;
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
        s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / s.width, s.handleUnitsY / s.height);
      }
    } else {
      const { u, v } = Engine.getNormalizedCoords({ x, y }, s.points);
      const targetWidth = Math.max(1, Math.min(1000, Math.round(s.handleUnitsX / u)));
      const targetHeight = Math.max(1, Math.min(1000, Math.round(s.handleUnitsY / v)));

      s.width = targetWidth;
      s.height = targetHeight;
      s.points[4] = Engine.getPointInQuad(s.points, s.handleUnitsX / targetWidth, s.handleUnitsY / targetHeight);
    }
    updateUI();
    options.onUpdate?.();
  };

  canvas.onpointerup = () => { 
    dragIdx = -1; 
    Engine.settings.activePointIndex = focusIdx;
    updateUI();
    Engine.saveSettings(); 
  };

  return container;
}