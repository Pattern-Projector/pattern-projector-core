import { el } from "@/lib/dom";
import { renderDropdown, DropdownOption } from "@/components/dropdown";
import { renderStepper } from "@/components/stepper";
import * as Engine from "@/views/calibration-engine";
import "@/views/calibration.css";
import "@/components/stepper.css";

/** Shared unit selector component for toolbars */
export function renderUnitSelector(settings: Engine.CalibrationSettings, onUpdate: () => void) {
  const options: DropdownOption[] = [
    { value: "in", label: "in" },
    { value: "cm", label: "cm" },
  ];
  return renderDropdown(options, settings.unit, (val) => {
    const newUnit = val as "in" | "cm";
    if (newUnit !== settings.unit) {
      const oldUnit = settings.unit;
      settings.width = Engine.convertUnits(settings.width, oldUnit, newUnit);
      settings.height = Engine.convertUnits(settings.height, oldUnit, newUnit);
      settings.unit = newUnit;
      settings.handleUnitsX = Engine.convertUnits(settings.handleUnitsX, oldUnit, newUnit);
      settings.handleUnitsY = Engine.convertUnits(settings.handleUnitsY, oldUnit, newUnit);
      if (settings.points.length === 5) {
        settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height);
      }
      onUpdate();
      Engine.saveSettings();
    }
  });
}

/** Selector for calibration modes: 1 in, 5 cm, custom */
export function renderCalibrationModeSelector(settings: Engine.CalibrationSettings, onUpdate: () => void) {
  const options: DropdownOption[] = [
    { value: "2in", label: "2 in" },
    { value: "5cm", label: "5 cm" },
    { value: "custom_marker", label: "Custom Marker" },
    { value: "custom_grid", label: "Custom Grid" },
  ];
  return renderDropdown(options, settings.calibrationMode, (val) => {
    const mode = val as any;
    settings.calibrationMode = mode;
    if (mode === "2in") {
      settings.unit = "in"; settings.handleUnitsX = 2; settings.handleUnitsY = 2;
    } else if (mode === "5cm") {
      settings.unit = "cm"; settings.handleUnitsX = 5; settings.handleUnitsY = 5;
    }
    
    if (mode === "custom_grid") {
      if (settings.points.length === 5) settings.points.pop();
    } else {
      if (settings.points.length === 4) {
        settings.points.push(Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height));
      }
      settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height);
    }
    onUpdate();
    Engine.saveSettings();
  });
}

export function renderCalibrationView(settings: Engine.CalibrationSettings = Engine.settings, options: { onUpdate?: () => void, content?: Node[] } = {}) {
  const canvas = el("canvas", { class: "calibration-canvas" }) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let dragIdx = -1;

  const widthStepper = renderStepper(Math.round(settings.width), 1, 1000, (val) => {
    settings.width = val;
    if (settings.points.length === 5) {
      settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height);
    }
    updateUI();
    options.onUpdate?.();
    Engine.saveSettings();
  });
  const heightStepper = renderStepper(Math.round(settings.height), 1, 1000, (val) => {
    settings.height = val;
    if (settings.points.length === 5) {
      settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height);
    }
    updateUI();
    options.onUpdate?.();
    Engine.saveSettings();
  });

  const wOverlay = el("div", { class: "calibration-stepper width-stepper" }, [widthStepper]);
  const hOverlay = el("div", { class: "calibration-stepper height-stepper" }, [heightStepper]);

  const updateUI = () => {
    draw();
    const pts = settings.points;
    const isGrid = settings.calibrationMode === "custom_grid";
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
      if (wInput) wInput.value = Math.round(settings.width).toString();
      if (hInput) hInput.value = Math.round(settings.height).toString();
    }
  };

  const draw = () => {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    if (settings.points.length === 0) {
      Engine.resetPoints(width, height, settings);
    }

    const pts = settings.points;
    const theme = document.documentElement.dataset.theme || "light";
    const isLight = theme === "light";
    const isGreen = theme === "green";

    // Theme-based colors
    const strokeBase = isGreen ? "0, 255, 0" : (isLight ? "0, 0, 0" : "255, 255, 255");
    const outlineColor = isGreen ? "#00ff00" : (isLight ? "#000000" : "#ffffff");

    // Draw Quad Outline
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();

    // Draw internal grid lines
    const rows = Math.round(settings.height);
    const cols = Math.round(settings.width);

    for (let i = 1; i < cols; i++) {
      const t = i / cols;
      const isMarkerLine = settings.calibrationMode !== "custom_grid" && i === settings.handleUnitsX;
      
      const topX = pts[0].x + (pts[1].x - pts[0].x) * t;
      const topY = pts[0].y + (pts[1].y - pts[0].y) * t;
      const botX = pts[3].x + (pts[2].x - pts[3].x) * t;
      const botY = pts[3].y + (pts[2].y - pts[3].y) * t;

      // Pass 1: Thin line across full width/height for the entire grid
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${strokeBase}, 0.3)`;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(botX, botY);
      ctx.stroke();

      // Pass 2: Thick marker segment from edge to 5th point (handle)
      if (isMarkerLine && pts.length === 5) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = `rgba(${strokeBase}, 0.8)`;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.lineTo(pts[4].x, pts[4].y);
        ctx.stroke();
      }
    }
    for (let i = 1; i < rows; i++) {
      const t = i / rows;
      const isMarkerLine = settings.calibrationMode !== "custom_grid" && i === settings.handleUnitsY;
      
      const leftX = pts[0].x + (pts[3].x - pts[0].x) * t;
      const leftY = pts[0].y + (pts[3].y - pts[0].y) * t;
      const rightX = pts[1].x + (pts[2].x - pts[1].x) * t;
      const rightY = pts[1].y + (pts[2].y - pts[1].y) * t;

      // Pass 1: Thin line across full width/height for the entire grid
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${strokeBase}, 0.3)`;
      ctx.beginPath();
      ctx.moveTo(leftX, leftY);
      ctx.lineTo(rightX, rightY);
      ctx.stroke();

      // Pass 2: Thick marker segment from edge to 5th point (handle)
      if (isMarkerLine && pts.length === 5) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = `rgba(${strokeBase}, 0.8)`;
        ctx.beginPath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(pts[4].x, pts[4].y);
        ctx.stroke();
      }
    }

    // Text Labels
    if (settings.calibrationMode !== "custom_grid") {
      ctx.fillStyle = `rgba(${strokeBase}, 0.9)`;
      ctx.font = "bold 32px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      const midTop = Engine.getPointInQuad(pts, 0.5, 0);
      ctx.fillText(`${Math.round(settings.width)} ${settings.unit}`, midTop.x, midTop.y + 45);

      const midLeft = Engine.getPointInQuad(pts, 0, 0.5);
      ctx.save();
      ctx.translate(midLeft.x + 45, midLeft.y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(`${Math.round(settings.height)} ${settings.unit}`, 0, 0);
      ctx.restore();
    }

    // Handles
    pts.forEach((p, i) => {
      ctx.strokeStyle = dragIdx === i ? (isLight ? "#7e22ce" : "#fff") : i === 4 ? "#9333ea" : outlineColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.stroke();
    });
  };

  const container = el("div", { class: "view-calibration" }, [
    el("div", { class: "calibration-workspace" }, [
      ...(options.content || []),
      canvas,
      wOverlay,
      hOverlay
    ])
  ]);

  canvas.onpointerdown = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    dragIdx = settings.points.findIndex(p => Math.hypot(p.x - x, p.y - y) < 20);
    if (dragIdx !== -1) canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (dragIdx === -1) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    
    if (dragIdx < 4) {
      // Moving boundary corners: move the unit handle relative to them
      settings.points[dragIdx] = { x, y };
      if (settings.points.length === 5) {
        settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / settings.width, settings.handleUnitsY / settings.height);
      }
    } else {
      // Moving unit handle: update width and height
      const { u, v } = Engine.getNormalizedCoords({ x, y }, settings.points);
      const targetWidth = Math.max(1, Math.min(1000, Math.round(settings.handleUnitsX / u)));
      const targetHeight = Math.max(1, Math.min(1000, Math.round(settings.handleUnitsY / v)));

      settings.width = targetWidth;
      settings.height = targetHeight;
      
      // Snap handle position to the whole-number dimensions
      settings.points[4] = Engine.getPointInQuad(settings.points, settings.handleUnitsX / targetWidth, settings.handleUnitsY / targetHeight);
    }

    updateUI();
  };
  canvas.onpointerup = () => {
    dragIdx = -1;
    updateUI();
    options.onUpdate?.();
    Engine.saveSettings();
  };

  setTimeout(() => updateUI(), 0);
  const ro = new ResizeObserver(() => updateUI());
  ro.observe(container);

  return container;
}