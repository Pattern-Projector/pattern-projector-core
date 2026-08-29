import type { CalibrateSettings } from "@/views/project-engine";
import { getPerspectiveMatrix, transformPoint, transformSimpleLine, getPointInQuad } from "@/lib/canvas-utils";

export function drawHandles(
  ctx: CanvasRenderingContext2D,
  s: CalibrateSettings,
  canvas: HTMLCanvasElement,
  focusIdx: number,
  dragIdx: number,
  theme: string
) {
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

    if (isMarker) {
      ctx.fillStyle = isFocused ? ctx.strokeStyle : `rgba(${strokeBase}, 0.9)`;
      ctx.font = "bold 56px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`${s.handleUnitsX}${s.unit}`, p.x + radius + 10, p.y + 20);
    }
  });
}

export function updateSvgGrid(
  svgOverlay: SVGSVGElement,
  s: CalibrateSettings,
  theme: string,
  isOverlay: boolean
) {
  const pts = s.points;
  if (pts.length < 4) { svgOverlay.innerHTML = ""; return; }

  const gridColor = theme === "green" ? "#00ff00" : "currentColor";
  const globalAlpha = isOverlay ? 0.4 : 1.0;

  const calMatrix3x3 = getPerspectiveMatrix(pts, s.width, s.height);
  let paths = "";
  
  const quadD = `M${pts[0].x},${pts[0].y} L${pts[1].x},${pts[1].y} L${pts[2].x},${pts[2].y} L${pts[3].x},${pts[3].y} Z`;
  const sEng: any = s;

  const drawExtendedLine = (p1: {x: number, y: number}, p2: {x: number, y: number}, color: string, width: number, op: number) => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return "";
    const ux = dx / len;
    const uy = dy / len;
    return `<line x1="${p1.x - ux * 10000}" y1="${p1.y - uy * 10000}" x2="${p2.x + ux * 10000}" y2="${p2.y + uy * 10000}" stroke="${color}" opacity="${op}" stroke-width="${width}" />`;
  };

  // Wrong side overlay is handled purely via CSS background on gridOverlay in project.ts

  if (sEng.isCalibrating || sEng.showBorder || (!isOverlay)) {
    paths += `<path d="${quadD}" fill="none" stroke="${gridColor}" stroke-width="5" opacity="${globalAlpha}" />`;
    const dashColor = theme === 'dark' ? '#000000' : (theme === 'green' ? '#000000' : '#ffffff');
    paths += `<path d="${quadD}" fill="none" stroke="${dashColor}" stroke-width="1" stroke-dasharray="4,4" opacity="${globalAlpha}" />`;
  }

  if (!sEng.isCalibrating && sEng.showPaper) {
    const [text, paperW, paperH] = s.unit === "cm" ? ["A4", 29.7, 21] : ["11x8.5", 11, 8.5];
    const offsetX = (s.width - paperW) / 2;
    const offsetY = (s.height - paperH) / 2;
    const [pTL, pTR, pBR, pBL] = [
      transformPoint({ x: offsetX, y: offsetY }, calMatrix3x3),
      transformPoint({ x: offsetX + paperW, y: offsetY }, calMatrix3x3),
      transformPoint({ x: offsetX + paperW, y: offsetY + paperH }, calMatrix3x3),
      transformPoint({ x: offsetX, y: offsetY + paperH }, calMatrix3x3)
    ];
    const paperQuad = `M${pTL.x},${pTL.y} L${pTR.x},${pTR.y} L${pBR.x},${pBR.y} L${pBL.x},${pBL.y} Z`;
    paths += `<path d="${paperQuad}" fill="none" stroke="${gridColor}" stroke-width="4" stroke-dasharray="4,2" opacity="${globalAlpha}" />`;
    
    const pC = transformPoint({ x: s.width / 2, y: s.height / 2 }, calMatrix3x3);
    paths += `<text x="${pC.x}" y="${pC.y}" fill="${gridColor}" font-weight="bold" font-size="32" font-family="monospace" text-anchor="middle" dominant-baseline="middle" opacity="${globalAlpha}">${text}</text>`;
  }

  if (!sEng.isCalibrating && sEng.showFlipLines) {
    const pL = transformPoint({ x: 0, y: s.height / 2 }, calMatrix3x3);
    const pR = transformPoint({ x: s.width, y: s.height / 2 }, calMatrix3x3);
    const pT = transformPoint({ x: s.width / 2, y: 0 }, calMatrix3x3);
    const pB = transformPoint({ x: s.width / 2, y: s.height }, calMatrix3x3);
    paths += `<line x1="${pL.x}" y1="${pL.y}" x2="${pR.x}" y2="${pR.y}" stroke="var(--contrast-ink)" stroke-width="2" opacity="1" />`;
    paths += `<line x1="${pT.x}" y1="${pT.y}" x2="${pB.x}" y2="${pB.y}" stroke="var(--contrast-ink)" stroke-width="2" opacity="1" />`;
  }

  const shouldHideGrid = isOverlay ? (!sEng.showGrid) : false;
  if (!shouldHideGrid) {
    const rows = Math.round(s.height);
    const cols = Math.round(s.width);
    const majorLine = 5;

    for (let i = 0; i <= cols; i++) {
      const [p1, p2] = transformSimpleLine([{ x: i, y: 0 }, { x: i, y: s.height }], calMatrix3x3);
      const isMajor = i % majorLine === 0;
      if (!isOverlay) paths += drawExtendedLine(p1, p2, "var(--text-main)", 2, 0.3);
      if (i > 0 && i < cols) paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${gridColor}" stroke-width="${isMajor ? 2 : 1}" opacity="${globalAlpha}" />`;
    }
    for (let i = 0; i <= rows; i++) {
      const [p1, p2] = transformSimpleLine([{ x: 0, y: i }, { x: s.width, y: i }], calMatrix3x3);
      const isMajor = i % majorLine === 0;
      if (!isOverlay) paths += drawExtendedLine(p1, p2, "var(--text-main)", 2, 0.3);
      if (i > 0 && i < rows) paths += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${gridColor}" stroke-width="${isMajor ? 2 : 1}" opacity="${globalAlpha}" />`;
    }

    if (s.calibrationMode !== "custom_grid" && pts.length === 5 && !isOverlay) {
      const pM = pts[4];
      const isA = sEng.activePointIndex === 4;
      const pT = transformPoint({ x: s.handleUnitsX, y: s.height }, calMatrix3x3);
      const pL = transformPoint({ x: 0, y: s.height - s.handleUnitsY }, calMatrix3x3);
      paths += `<polyline points="${pT.x},${pT.y} ${pM.x},${pM.y} ${pL.x},${pL.y}" fill="none" stroke="${isA ? "#9333ea" : gridColor}" stroke-width="4" stroke-linejoin="miter" opacity="${globalAlpha}" />`;
    }

    if (s.calibrationMode !== "custom_grid" && !isOverlay) {
      const midTop = getPointInQuad(pts, 0.5, 0);
      const midLeft = getPointInQuad(pts, 0, 0.5);
      paths += `<text x="${midTop.x}" y="${midTop.y + 55}" fill="${gridColor}" font-weight="bold" font-size="48" font-family="Inter, system-ui, sans-serif" text-anchor="middle" opacity="0.9">${Math.round(s.width)} ${s.unit}</text>`;
      paths += `<text x="0" y="0" fill="${gridColor}" font-weight="bold" font-size="48" font-family="Inter, system-ui, sans-serif" text-anchor="middle" opacity="0.9" transform="translate(${midLeft.x + 65}, ${midLeft.y}) rotate(-90)">${Math.round(s.height)} ${s.unit}</text>`;
    }
  }
  svgOverlay.innerHTML = paths;
}
