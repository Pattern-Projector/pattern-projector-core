import { state } from "@/state";

export interface Point {
  x: number;
  y: number;
}

export type CalibrationMode = "2in" | "5cm" | "custom_marker" | "custom_grid";

export interface CalibrateSettings {
  width: number;
  height: number;
  points: Point[];
  unit: "in" | "cm";
  calibrationMode: CalibrationMode;
  handleUnitsX: number;
  handleUnitsY: number;
}

export interface ProjectSettings {
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  lineWeight: number;
  isCalibrating: boolean;
  isMagnifying: boolean;
  isZoomedOut: boolean;

  // Saved view for zoom-out mode
  savedZoom: number;
  savedPanX: number;
  savedPanY: number;

  // Unified Calibration State
  width: number;
  height: number;
  points: Point[];
  unit: "in" | "cm";
  calibrationMode: CalibrationMode;
  handleUnitsX: number;
  handleUnitsY: number;
}

export const settings: ProjectSettings = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  lineWeight: 1,
  isCalibrating: true,
  isMagnifying: false,
  isZoomedOut: false,

  savedZoom: 1,
  savedPanX: 0,
  savedPanY: 0,

  // Calibration Defaults
  width: 24,
  height: 18,
  points: [],
  unit: "in",
  calibrationMode: "2in",
  handleUnitsX: 2,
  handleUnitsY: 2,
};

export function saveSettings() {
  localStorage.setItem("project-settings", JSON.stringify(settings));
}

export function loadSettings() {
  const saved = localStorage.getItem("project-settings");
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      Object.assign(settings, parsed);
    } catch (e) {
      console.error("Failed to load project settings", e);
    }
  }
}

loadSettings();

export function convertUnits(val: number, from: "in" | "cm", to: "in" | "cm"): number {
  if (from === to) return val;
  return from === "in" ? Math.round(val * 2.54) : Math.round(val / 2.54);
}

export function getPointInQuad(pts: Point[], u: number, v: number): Point {
  if (pts.length < 4) return { x: 0, y: 0 };
  const x = (1 - u) * (1 - v) * pts[0].x + u * (1 - v) * pts[1].x + u * v * pts[2].x + (1 - u) * v * pts[3].x;
  const y = (1 - u) * (1 - v) * pts[0].y + u * (1 - v) * pts[1].y + u * v * pts[2].y + (1 - u) * v * pts[3].y;
  return { x, y };
}

export function getNormalizedCoords(p: Point, pts: Point[]): { u: number; v: number } {
  const v01 = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
  const v0p = { x: p.x - pts[0].x, y: p.y - pts[0].y };
  const magU2 = v01.x * v01.x + v01.y * v01.y;
  const u = magU2 === 0 ? 0 : (v0p.x * v01.x + v0p.y * v01.y) / magU2;

  const v03 = { x: pts[3].x - pts[0].x, y: pts[3].y - pts[0].y };
  const magV2 = v03.x * v03.x + v03.y * v03.y;
  const v = magV2 === 0 ? 0 : (v0p.x * v03.x + v0p.y * v03.y) / magV2;

  return { u: Math.max(0.001, u), v: Math.max(0.001, v) };
}

/**
 * Calculates perspective transform mapping a rectangle (0,0,w,h) to a quad.
 * Implementation ported from working logic in geometry.ts (Direct Linear Transform).
 */
export function getMatrix3d(dst: Point[], w: number, h: number): string {
  if (dst.length < 4) return "none";

  const src = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h }
  ];

  const a: number[][] = Array.from(Array(8), () => Array(9).fill(0));

  for (let i = 0; i < 4; i++) {
    const sX = src[i].x, sY = src[i].y;
    const dX = dst[i].x, dY = dst[i].y;

    a[i][0] = sX; a[i][1] = sY; a[i][2] = 1;
    a[i][3] = 0;  a[i][4] = 0;  a[i][5] = 0;
    a[i][6] = -sX * dX; a[i][7] = -sY * dX;
    a[i][8] = dX;

    a[i+4][0] = 0;  a[i+4][1] = 0;  a[i+4][2] = 0;
    a[i+4][3] = sX; a[i+4][4] = sY; a[i+4][5] = 1;
    a[i+4][6] = -sX * dY; a[i+4][7] = -sY * dY;
    a[i+4][8] = dY;
  }

  const coeffs = solve8x8(a);
  if (!coeffs) return "none";

  return `matrix3d(${coeffs[0]}, ${coeffs[3]}, 0, ${coeffs[6]}, ${coeffs[1]}, ${coeffs[4]}, 0, ${coeffs[7]}, 0, 0, 1, 0, ${coeffs[2]}, ${coeffs[5]}, 0, 1)`;
}

export function solve8x8(matrix: number[][]): number[] | null {
  const n = 8;
  for (let i = 0; i < n; i++) {
    let max = i;
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(matrix[j][i]) > Math.abs(matrix[max][i])) max = j;
    }
    [matrix[i], matrix[max]] = [matrix[max], matrix[i]];
    if (Math.abs(matrix[i][i]) < 1e-10) return null;

    for (let j = i + 1; j < n; j++) {
      const factor = matrix[j][i] / matrix[i][i];
      for (let k = i; k <= n; k++) matrix[j][k] -= factor * matrix[i][k];
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = 0;
    for (let j = i + 1; j < n; j++) sum += matrix[i][j] * x[j];
    x[i] = (matrix[i][n] - sum) / matrix[i][i];
  }
  return x;
}

export function resetPoints(width: number, height: number, customSettings = settings) {
  const tw = customSettings.width;
  const th = customSettings.height;
  const scale = Math.min((width * 0.8) / tw, (height * 0.8) / th);
  const w = tw * scale;
  const h = th * scale;
  const ox = (width - w) / 2;
  const oy = (height - h) / 2;

  customSettings.points = [
    { x: ox, y: oy },
    { x: ox + w, y: oy },
    { x: ox + w, y: oy + h },
    { x: ox, y: oy + h },
  ];
  if (customSettings.calibrationMode !== "custom_grid") {
    customSettings.points.push(getPointInQuad(customSettings.points, customSettings.handleUnitsX / tw, customSettings.handleUnitsY / th));
  }
}

export function resetSession() {
  settings.zoom = 1;
  settings.panX = 0;
  settings.panY = 0;
  settings.rotation = 0;
  settings.flipH = false;
  settings.flipV = false;
  settings.isCalibrating = true;
  settings.isMagnifying = false;
  settings.isZoomedOut = false;
  settings.points = [];
  saveSettings();
}
