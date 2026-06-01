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
  width: 20,
  height: 16,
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

export function getMatrix3d(p: Point[], w: number, h: number): string {
  if (p.length < 4) return "none";
  const x0 = p[0].x, y0 = p[0].y, x1 = p[1].x, y1 = p[1].y, x2 = p[2].x, y2 = p[2].y, x3 = p[3].x, y3 = p[3].y;
  const dx1 = x1 - x2, dy1 = y1 - y2, dx2 = x3 - x2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-6) return "none";
  const g = (sx * dy2 - dx2 * sy) / det, h_ = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h_ * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h_ * y3, f = y0;
  return `matrix3d(${a/w}, ${d/w}, 0, ${g/w}, ${b/h}, ${e/h}, 0, ${h_/h}, 0, 0, 1, 0, ${c}, ${f}, 0, 1)`;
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