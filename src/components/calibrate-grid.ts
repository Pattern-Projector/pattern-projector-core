import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { state } from "@/state";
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
  const svgOverlay = el("svg", { class: "calibrate-grid-svg", style: "position: absolute; inset: 0; pointer-events: none; overflow: visible; color: currentColor; width: 100%; height: 100%;" }) as SVGSVGElement;

  const updateUI = () => {
    drawHandles();
    updateSvgGrid();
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

  const drawHandles = () => {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (s.points.length === 0) return;

    const theme = options.theme || document.documentElement.dataset.theme || "light";
    const outlineColor = theme === "green" ? "#00ff00" : (theme === "light" ? "#000000" : "#ffffff");
    const strokeBase = theme === "green" ? "0, 255, 0" : (theme === "light" ? "0, 0, 0" : "255, 255, 255");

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

  const updateSvgGrid = () => {
    const pts = s.points;
    if (pts.length < 4) { svgOverlay.innerHTML = ""; return; }

    const theme = options.theme || document.documentElement.dataset.theme || "light";
    const gridColor = theme === "green" ? "#00ff00" : "currentColor"; // Use currentColor for theme-aware styling
    const globalAlpha = options.isOverlay ? 0.4 : 1.0;

    const calMatrix3x3 = Engine.getPerspectiveMatrix(pts, s.width, s.height);
    let paths = "";
    
    const quadD = `M${pts[0].x},${pts[0].y} L${pts[1].x},${pts[1].y} L${pts[2].x},${pts[2].y} L${pts[3].x},${pts[3].y} Z`;
    const sEng = Engine.settings;
    
    // showWrongSide overlay (dot grid over canvas if flipped)
    if (!sEng.isCalibrating && sEng.showWrongSide && (sEng.flipH || sEng.flipV)) {
      const patternId = 'wrongSidePattern';
      paths += `
        <defs>
          <pattern id="${patternId}" x="0" y="0" width="72" height="72" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="2" fill="#FF4500" />
          </pattern>
        </defs>
        <rect x="-10000" y="-10000" width="20000" height="20000" fill="url(#${patternId})" opacity="${globalAlpha}" pointer-events="none" />
      `;
    }

    // Quad Outline / showBorder
    if (sEng.isCalibrating || sEng.showBorder || (!options.isOverlay)) {
      paths += `<path d="${quadD}" fill="none" stroke="${gridColor}" stroke-width="5" opacity="${globalAlpha}" />`;
      const dashColor = theme === 'dark' ? '#000000' : (theme === 'green' ? '#000000' : '#ffffff');
      paths += `<path d="${quadD}" fill="none" stroke="${dashColor}" stroke-width="1" stroke-dasharray="4,4" opacity="${globalAlpha}" />`;
    }

    // showPaper overlay (A4 or 11x8.5 reference sheet)
    if (!sEng.isCalibrating && sEng.showPaper) {
      const [text, paperW, paperH] = s.unit === "cm" ? ["A4", 29.7, 21] : ["11x8.5", 11, 8.5];
      const offsetX = (s.width - paperW) / 2;
      const offsetY = (s.height - paperH) / 2;
      const [pTL, pTR, pBR, pBL] = [
        Engine.transformPoint({ x: offsetX, y: offsetY }, calMatrix3x3),
        Engine.transformPoint({ x: offsetX + paperW, y: offsetY }, calMatrix3x3),
        Engine.transformPoint({ x: offsetX + paperW, y: offsetY + paperH }, calMatrix3x3),
        Engine.transformPoint({ x: offsetX, y: offsetY + paperH }, calMatrix3x3)
      ];
      const paperQuad = `M${pTL.x},${pTL.y} L${pTR.x},${pTR.y} L${pBR.x},${pBR.y} L${pBL.x},${pBL.y} Z`;
      paths += `<path d="${paperQuad}" fill="none" stroke="${gridColor}" stroke-width="4" stroke-dasharray="4,2" opacity="${globalAlpha}" />`;
      
      const pC = Engine.transformPoint({ x: s.width / 2, y: s.height / 2 }, calMatrix3x3);
      paths += `<text x="${pC.x}" y="${pC.y}" fill="${gridColor}" font-weight="bold" font-size="32" font-family="monospace" text-anchor="middle" dominant-baseline="middle" opacity="${globalAlpha}">${text}</text>`;
    }

    // showFlipLines (vertical and horizontal center lines)
    if (!sEng.isCalibrating && sEng.showFlipLines) {
      const pL = Engine.transformPoint({ x: 0, y: s.height / 2 }, calMatrix3x3);
      const pR = Engine.transformPoint({ x: s.width, y: s.height / 2 }, calMatrix3x3);
      const pT = Engine.transformPoint({ x: s.width / 2, y: 0 }, calMatrix3x3);
      const pB = Engine.transformPoint({ x: s.width / 2, y: s.height }, calMatrix3x3);
      paths += `<line x1="${pL.x}" y1="${pL.y}" x2="${pR.x}" y2="${pR.y}" stroke="#FF4500" stroke-width="2" opacity="${globalAlpha}" />`;
      paths += `<line x1="${pT.x}" y1="${pT.y}" x2="${pB.x}" y2="${pB.y}" stroke="#FF4500" stroke-width="2" opacity="${globalAlpha}" />`;
    }

    const shouldHideGrid = options.isOverlay ? (!sEng.showGrid) : false;
    if (!shouldHideGrid) {
      const rows = Math.round(s.height);
      const cols = Math.round(s.width);
      const majorLine = 5; // For thicker lines every 5 units

      for (let i = 1; i < cols; i++) {
        const [p1, p2] = Engine.transformSimpleLine([{ x: i, y: 0 }, { x: i, y: s.height }], calMatrix3x3);
        const isMajor = i % majorLine === 0;
        paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${gridColor}" stroke-width="${isMajor ? 2 : 1}" opacity="${globalAlpha}" />`;
      }
      for (let i = 1; i < rows; i++) {
        const [p1, p2] = Engine.transformSimpleLine([{ x: 0, y: i }, { x: s.width, y: i }], calMatrix3x3);
        const isMajor = i % majorLine === 0;
        paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${gridColor}" stroke-width="${isMajor ? 2 : 1}" opacity="${globalAlpha}" />`;
      }

      // Marker perpendiculars
      if (s.calibrationMode !== "custom_grid" && pts.length === 5 && !options.isOverlay) {
        const pM = pts[4];
        const isA = Engine.settings.activePointIndex === 4;
        const pT = Engine.transformPoint({ x: s.handleUnitsX, y: 0 }, calMatrix3x3);
        const pL = Engine.transformPoint({ x: 0, y: s.handleUnitsY }, calMatrix3x3);
        paths += `<polyline points="${pT.x},${pT.y} ${pM.x},${pM.y} ${pL.x},${pL.y}" fill="none" stroke="${isA ? "#9333ea" : gridColor}" stroke-width="4" stroke-linejoin="miter" opacity="${globalAlpha}" />`;
      }

      // Text Labels
      if (s.calibrationMode !== "custom_grid" && !options.isOverlay) {
        const midTop = Engine.getPointInQuad(pts, 0.5, 0);
        const midLeft = Engine.getPointInQuad(pts, 0, 0.5);
        paths += `<text x="${midTop.x}" y="${midTop.y + 55}" fill="${gridColor}" font-weight="bold" font-size="48" font-family="Inter, system-ui, sans-serif" text-anchor="middle" opacity="0.9">${Math.round(s.width)} ${s.unit}</text>`;
        paths += `<text x="0" y="0" fill="${gridColor}" font-weight="bold" font-size="48" font-family="Inter, system-ui, sans-serif" text-anchor="middle" opacity="0.9" transform="translate(${midLeft.x + 65}, ${midLeft.y}) rotate(-90)">${Math.round(s.height)} ${s.unit}</text>`;
      }
    }
    svgOverlay.innerHTML = paths;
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
    svgOverlay,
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

  const updateHandlesVisibility = () => {
    const isCal = (s as any).isCalibrating ?? true;
    canvas.style.display = isCal ? "block" : "none";
  };

  ro.observe(container); // Start observing immediately
  
  const unsub = state.onViewChange(() => {
    if (!document.body.contains(container)) {
      unsub();
      ro.disconnect();
      return;
    }
    updateUI();
    updateHandlesVisibility();
  });
  
  updateUI(); updateHandlesVisibility();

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
      const targetWidth = Math.max(1, Math.min(1000, s.handleUnitsX / u));
      const targetHeight = Math.max(1, Math.min(1000, s.handleUnitsY / v));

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