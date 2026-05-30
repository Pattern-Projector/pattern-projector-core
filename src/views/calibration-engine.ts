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

export function resetSettings() {
  settings.width = 20;
  settings.height = 16;
  settings.points = [];
  settings.unit = "in";
  settings.calibrationMode = "2in";
  settings.handleUnitsX = 2;
  settings.handleUnitsY = 2;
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