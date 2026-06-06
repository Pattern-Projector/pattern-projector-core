import { state } from "@/state";
import { Matrix, solve } from "ml-matrix";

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

export function transformPoint(p: Point, mm: Matrix): Point {
  const m = mm.to1DArray();
  let w = p.x * m[6] + p.y * m[7] + m[8];
  w = 1 / w;
  const ox = (p.x * m[0] + p.y * m[1] + m[2]) * w;
  const oy = (p.x * m[3] + p.y * m[4] + m[5]) * w;
  return { x: ox, y: oy };
}

/**
 * Transforms a line consisting of two points using the provided perspective matrix.
 * Implementation ported from geometry.ts.
 */
export function transformSimpleLine(line: [Point, Point], m: Matrix): [Point, Point] {
  return [transformPoint(line[0], m), transformPoint(line[1], m)];
}

/**
 * Calculates perspective transform mapping a rectangle (0,0,w,h) to a quad.
 * Implementation ported from working logic in geometry.ts (Direct Linear Transform).
 */
export function getPerspectiveMatrix(dst: Point[], w: number, h: number): Matrix {
  if (dst.length < 4) return Matrix.identity(3);

  const src = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h }
  ];

  const a: number[][] = Array.from(Array(8), () => Array(8).fill(0));
  const b: number[] = new Array(8);

  for (let i = 0; i < 4; i++) {
    const sX = src[i].x, sY = src[i].y;
    const dX = dst[i].x, dY = dst[i].y;

    // System of equations mapping src points to dst points
    a[i][0] = sX; a[i][1] = sY; a[i][2] = 1;
    a[i][3] = 0;  a[i][4] = 0;  a[i][5] = 0;
    a[i][6] = -sX * dX; a[i][7] = -sY * dX;
    b[i] = dX;

    a[i+4][0] = 0;  a[i+4][1] = 0;  a[i+4][2] = 0;
    a[i+4][3] = sX; a[i+4][4] = sY; a[i+4][5] = 1;
    a[i+4][6] = -sX * dY; a[i+4][7] = -sY * dY;
    b[i+4] = dY;
  }

  const A = new Matrix(a);
  const B = Matrix.columnVector(b);
  // Solve using SVD (useSVD = true) for maximum numerical stability
  const x = solve(A, B, true);
  const coeffs = x.getColumn(0);
  coeffs.push(1); // c22 is implicitly 1

  return Matrix.from1DArray(3, 3, coeffs);
}

export function toMatrix3dString(m: Matrix): string {
  const m00 = m.get(0, 0), m01 = m.get(0, 1), m02 = m.get(0, 2);
  const m10 = m.get(1, 0), m11 = m.get(1, 1), m12 = m.get(1, 2);
  const m20 = m.get(2, 0), m21 = m.get(2, 1), m22 = m.get(2, 2);
  
  // CSS matrix3d is column-major 4x4 mapping for 2D plane:
  // [ m00 m01 0 m02 ]
  // [ m10 m11 0 m12 ]
  // [  0   0  1  0  ]
  // [ m20 m21 0 m22 ]
  return `matrix3d(${m00}, ${m10}, 0, ${m20}, ${m01}, ${m11}, 0, ${m21}, 0, 0, 1, 0, ${m02}, ${m12}, 0, ${m22})`;
}

const matTranslate = (x: number, y: number) => new Matrix([[1, 0, x], [0, 1, y], [0, 0, 1]]);
const matScale = (x: number, y: number) => new Matrix([[x, 0, 0], [0, y, 0], [0, 0, 1]]);
const matRotate = (deg: number) => {
  const rad = deg * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return new Matrix([[c, -s, 0], [s, c, 0], [0, 0, 1]]);
};

/**
 * Bakes calibration and user transforms into a single matrix3d string.
 */
export function getProjectorMatrix(s: ProjectSettings, pdfW: number, pdfH: number, pdfToCss: number): string {
  const unitFactor = s.unit === "in" ? 1 : 2.54, matDPI = 96;
  const mcx = s.width / 2, mcy = s.height / 2;

  // Matrix maps Units (inches/cm) -> Screen Pixels
  const calMatrix = getPerspectiveMatrix(s.points, s.width, s.height);
  
  // Pattern is rendered at 96 DPI (browser standard for pt). Convert px to units:
  const pxToUnits = unitFactor / matDPI;
  const pdfW_units = pdfW * pdfToCss * pxToUnits;
  const pdfH_units = pdfH * pdfToCss * pxToUnits;

  // Build User Matrix in Unit Space
  const T_pan = matTranslate(s.panX, s.panY);
  const T_mat_center = matTranslate(mcx, mcy);
  const S_to_units = matScale(pxToUnits, pxToUnits);
  const S_zoom = matScale(s.zoom, s.zoom);
  const R = matRotate(s.rotation);
  const F = matScale(s.flipH ? -1 : 1, s.flipV ? -1 : 1);
  const T_center_pdf = matTranslate(-pdfW_units / 2, -pdfH_units / 2);

  const userMatrix = T_pan.mmul(T_mat_center).mmul(S_zoom).mmul(R).mmul(F).mmul(S_to_units).mmul(T_center_pdf);
  
  // Final Projector Matrix = Calibration * User
  return toMatrix3dString(calMatrix.mmul(userMatrix));
}

export function getMatrix3d(dst: Point[], w: number, h: number): string {
  return toMatrix3dString(getPerspectiveMatrix(dst, w, h));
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
