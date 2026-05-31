export interface Point {
  x: number;
  y: number;
}

export interface CalibrationSettings {
  width: number;
  height: number;
  points: Point[];
  unit: "in" | "cm";
  calibrationMode: "2in" | "5cm" | "custom_marker" | "custom_grid";
  handleUnitsX: number;
  handleUnitsY: number;
}

export const settings: CalibrationSettings = {
  width: 20,
  height: 16,
  points: [],
  unit: "in",
  calibrationMode: "2in",
  handleUnitsX: 2,
  handleUnitsY: 2,
};

export function saveSettings() {
  localStorage.setItem("calibration-settings", JSON.stringify(settings));
}

export function loadSettings() {
  const saved = localStorage.getItem("calibration-settings");
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      // Ensure we don't overwrite the settings object reference
      Object.assign(settings, parsed);
    } catch (e) {
      console.error("Failed to load calibration settings", e);
    }
  }
}

// Load settings immediately on module import
loadSettings();

export function resetSettings() {
  settings.width = 20;
  settings.height = 16;
  settings.points = [];
  settings.unit = "in";
  settings.calibrationMode = "2in";
  settings.handleUnitsX = 2;
  settings.handleUnitsY = 2;
  saveSettings();
}

export function convertUnits(val: number, from: "in" | "cm", to: "in" | "cm"): number {
  if (from === to) return val;
  return from === "in" ? Math.round(val * 2.54) : Math.round(val / 2.54);
}

/** Returns the physical point at normalized coordinates (u, v) using bilinear interpolation */
export function getPointInQuad(pts: Point[], u: number, v: number): Point {
  const x = (1 - u) * (1 - v) * pts[0].x + u * (1 - v) * pts[1].x + u * v * pts[2].x + (1 - u) * v * pts[3].x;
  const y = (1 - u) * (1 - v) * pts[0].y + u * (1 - v) * pts[1].y + u * v * pts[2].y + (1 - u) * v * pts[3].y;
  return { x, y };
}

/** Returns normalized (u, v) coordinates for a point P relative to quad corners pts[0..3] */
export function getNormalizedCoords(p: Point, pts: Point[]): { u: number; v: number } {
  // Approximation using projection onto edges for UI feedback
  const v01 = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
  const v0p = { x: p.x - pts[0].x, y: p.y - pts[0].y };
  const magU2 = v01.x * v01.x + v01.y * v01.y;
  const u = magU2 === 0 ? 0 : (v0p.x * v01.x + v0p.y * v01.y) / magU2;

  const v03 = { x: pts[3].x - pts[0].x, y: pts[3].y - pts[0].y };
  const magV2 = v03.x * v03.x + v03.y * v03.y;
  const v = magV2 === 0 ? 0 : (v0p.x * v03.x + v0p.y * v03.y) / magV2;

  return { u: Math.max(0.001, u), v: Math.max(0.001, v) };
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

/**
 * Calculates a homography matrix that maps a rectangle (0,0) to (w,h) 
 * to the four points in p. Returns a CSS matrix3d string.
 */
export function getMatrix3d(p: Point[], w: number, h: number): string {
  if (p.length < 4) return "none";
  
  const x0 = p[0].x, y0 = p[0].y;
  const x1 = p[1].x, y1 = p[1].y;
  const x2 = p[2].x, y2 = p[2].y;
  const x3 = p[3].x, y3 = p[3].y;

  const dx1 = x1 - x2, dy1 = y1 - y2;
  const dx2 = x3 - x2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;

  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-6) return "none";

  const g = (sx * dy2 - dx2 * sy) / det;
  const h_ = (dx1 * sy - sx * dy1) / det;

  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h_ * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h_ * y3;
  const f = y0;

  // CSS matrix3d is column-major: m00, m10, m20, m30, m01, m11, m21, m31...
  return `matrix3d(${a/w}, ${d/w}, 0, ${g/w}, ${b/h}, ${e/h}, 0, ${h_/h}, 0, 0, 1, 0, ${c}, ${f}, 0, 1)`;
}