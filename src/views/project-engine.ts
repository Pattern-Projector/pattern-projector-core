import { state } from "@/state";

export interface Point {
  x: number;
  y: number;
}

export interface CalibrateSettings {
  points: Point[];
  width: number;
  height: number;
  unit: "in" | "cm";
  calibrationMode: "2in" | "5cm" | "custom_marker" | "custom_grid";
  handleUnitsX: number;
  handleUnitsY: number;
}

export interface ProjectSettings extends CalibrateSettings {
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  zoom: number;
  panX: number;
  panY: number;
  lineWeight: number;
  lineErosions: number;
  isCalibrating: boolean;
  isMagnifying: boolean;
  showLineSettings: boolean;
  activePointIndex: number | null;
  showGrid: boolean;
  showBorder: boolean;
  showPaper: boolean;
  showFlipLines: boolean;
  showWrongSide: boolean;
  isZoomedOut: boolean;

  // Saved view for zoom-out mode
  savedZoom: number;
  savedPanX: number;
  savedPanY: number;
}

/** 3x3 Row-major matrix [c00, c01, c02, c10, c11, c12, c20, c21, c22] */
export type Matrix3x3 = number[];

export const settings: ProjectSettings = {
  // Calibration Defaults
  width: 24,
  height: 18,
  points: [],
  unit: "in",
  calibrationMode: "2in",
  handleUnitsX: 2,
  handleUnitsY: 2,

  // Projection Defaults
  rotation: 0,
  flipH: false,
  flipV: false,
  zoom: 1,
  panX: 0,
  panY: 0,
  lineWeight: 1,
  lineErosions: 0,
  isCalibrating: true,
  isMagnifying: false,
  showLineSettings: false,
  activePointIndex: null,
  showGrid: true,
  showBorder: false,
  showPaper: false,
  showFlipLines: false,
  showWrongSide: true,
  isZoomedOut: false,

  savedZoom: 1,
  savedPanX: 0,
  savedPanY: 0,
};

/**
 * Persists the current projection and calibration settings to localStorage and IndexedDB.
 */
export async function saveSettings() {
  localStorage.setItem("project-settings", JSON.stringify(settings));
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("pattern-projector");
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("config")) req.result.createObjectStore("config");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("config", "readwrite");
    // Create a copy to avoid side effects on the live settings object
    const toSave = JSON.parse(JSON.stringify(settings));
    tx.objectStore("config").put(toSave, "projector-settings");
  } catch (e) {
    console.error("Failed to save settings to IndexedDB", e);
  }
}

let settingsLoaded = false;
export async function loadSettings() {
  if (settingsLoaded) return;
  const local = localStorage.getItem("project-settings");
  if (local) {
    try { 
      Object.assign(settings, JSON.parse(local));
      settings.width = Math.round(settings.width); // Ensure width is an integer for consistent grid drawing
      settings.height = Math.round(settings.height); // Ensure height is an integer for consistent grid drawing
      // Always start in calibration mode on a fresh load
      settings.isCalibrating = true;
    } catch (e) {}
  }

  return new Promise<void>((resolve) => {
    const req = indexedDB.open("pattern-projector");
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("config")) req.result.createObjectStore("config");
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("config")) { resolve(); return; }
      const tx = db.transaction("config", "readonly");
      const getReq = tx.objectStore("config").get("projector-settings");
      getReq.onsuccess = () => {
        if (getReq.result) {
          Object.assign(settings, getReq.result);
          settings.width = Math.round(settings.width); // Ensure width is an integer for consistent grid drawing
          settings.height = Math.round(settings.height); // Ensure height is an integer for consistent grid drawing
          settings.isCalibrating = true;
        }
        settingsLoaded = true;
        resolve();
      };
      getReq.onerror = () => resolve();
    };
    req.onerror = () => resolve();
  });
}

/**
 * Resets the projection view to default (centered, no rotation).
 */
export function resetSession() {
  settings.rotation = 0;
  settings.flipH = false;
  settings.flipV = false;
  settings.zoom = 1;
  settings.panX = 0;
  settings.panY = 0;
  settings.points = [];
  saveSettings();
}

export function getPointInQuad(pts: Point[], u: number, v: number): Point {
  if (pts.length < 4) return { x: 0, y: 0 };
  const src = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const mat = getPerspectiveTransform(src, pts);
  return transformPoint({ x: u, y: v }, mat);
}

export function getNormalizedCoords(p: Point, pts: Point[]) {
  if (pts.length < 4) return { u: 0.5, v: 0.5 };
  const src = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const invMat = getPerspectiveTransform(pts, src);
  const unitP = transformPoint(p, invMat);
  return { u: Math.max(0.001, unitP.x), v: Math.max(0.001, unitP.y) };
}

/** Solves Ax = b for an 8x8 system using Gaussian elimination with partial pivoting. */
function solve8x8(a: number[][], b: number[]): number[] | null {
  const n = 8;
  for (let i = 0; i < n; i++) {
    let max = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[max][i])) max = j;
    [a[i], a[max]] = [a[max], a[i]];
    [b[i], b[max]] = [b[max], b[i]];
    if (Math.abs(a[i][i]) < 1e-10) return null;
    for (let j = i + 1; j < n; j++) {
      const f = a[j][i] / a[i][i];
      b[j] -= f * b[i];
      for (let k = i; k < n; k++) a[j][k] -= f * a[i][k];
    }
  }
  const x = new Array(8).fill(0);
  for (let i = 7; i >= 0; i--) {
    let s = 0;
    for (let j = i + 1; j < 8; j++) s += a[i][j] * x[j];
    x[i] = (b[i] - s) / a[i][i];
  }
  return x;
}

/** Calculates a perspective transform from four pairs of corresponding points. */
export function getPerspectiveTransform(src: Point[], dst: Point[]): Matrix3x3 {
  const a: number[][] = Array.from(Array(8), () => new Array(8).fill(0));
  const b: number[] = new Array(8);
  for (let i = 0; i < 4; i++) {
    const sX = src[i].x, sY = src[i].y, dX = dst[i].x, dY = dst[i].y;
    a[i][0] = sX; a[i][1] = sY; a[i][2] = 1;
    a[i][6] = -sX * dX; a[i][7] = -sY * dX;
    b[i] = dX;
    a[i + 4][3] = sX; a[i + 4][4] = sY; a[i + 4][5] = 1;
    a[i + 4][6] = -sX * dY; a[i + 4][7] = -sY * dY;
    b[i + 4] = dY;
  }
  const res = solve8x8(a, b);
  return res ? [...res, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

/** Row-major 3x3 matrix multiplication (a * b) */
export function mmul(a: Matrix3x3, b: Matrix3x3): Matrix3x3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]
  ];
}

const matTranslate = (x: number, y: number): Matrix3x3 => [1, 0, x, 0, 1, y, 0, 0, 1];
const matScale = (sx: number, sy: number): Matrix3x3 => [sx, 0, 0, 0, sy, 0, 0, 0, 1];
const matRotate = (deg: number): Matrix3x3 => {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

export function transformPoint(p: Point, m: Matrix3x3): Point {
  let w = p.x * m[6] + p.y * m[7] + m[8];
  w = 1 / w;
  return {
    x: (p.x * m[0] + p.y * m[1] + m[2]) * w,
    y: (p.x * m[3] + p.y * m[4] + m[5]) * w
  };
}

export function transformSimpleLine(line: [Point, Point], m: Matrix3x3): [Point, Point] {
  return [transformPoint(line[0], m), transformPoint(line[1], m)];
}

export function getPerspectiveMatrix(dst: Point[], w: number, h: number, reverse = false): Matrix3x3 {
  if (dst.length < 4) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const src = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  return reverse ? getPerspectiveTransform(dst, src) : getPerspectiveTransform(src, dst);
}

export function toMatrix3dString(m: Matrix3x3): string {
  return `matrix3d(${m[0]}, ${m[3]}, 0, ${m[6]}, ${m[1]}, ${m[4]}, 0, ${m[7]}, 0, 0, 1, 0, ${m[2]}, ${m[5]}, 0, ${m[8]})`;
}

export function getProjectorMatrix(s: ProjectSettings, pdfW: number, pdfH: number, pdfToCss: number, includePerspective = true): string {
  const unitFactor = s.unit === "in" ? 1 : 2.54, matDPI = 96;
  const mcx = s.width / 2, mcy = s.height / 2;

  const calMatrix = includePerspective ? getPerspectiveMatrix(s.points, s.width, s.height) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  
  const pxToUnits = unitFactor / matDPI;
  const pdfW_units = pdfW * pdfToCss * pxToUnits;
  const pdfH_units = pdfH * pdfToCss * pxToUnits;

  const T_pan = matTranslate(s.panX, s.panY);
  const T_mat_center = matTranslate(mcx, mcy);
  const S_to_units = matScale(pxToUnits, pxToUnits);
  const S_zoom = matScale(s.zoom, s.zoom);
  const R = matRotate(s.rotation);
  const F = matScale(s.flipH ? -1 : 1, s.flipV ? -1 : 1);
  const T_center_pdf = matTranslate(-pdfW_units / 2, -pdfH_units / 2);

  const userMatrix = mmul(T_pan, mmul(T_mat_center, mmul(S_zoom, mmul(R, mmul(F, mmul(T_center_pdf, S_to_units))))));
  
  return toMatrix3dString(mmul(calMatrix, userMatrix));
}

/**
 * Generates the CSS filter string for image erosion.
 * This now simply points to a single, dynamically updated SVG filter.
 */
export function getQualityFilter(weight: number, isMagnifying: boolean): string {
  if (isMagnifying || weight <= 0) return "none";
  return "url(#image-erode)";
}

/**
 * Generates a CSS filter string for theme-based thickening and coloring.
 */
export function getThemeFilter(recolourHex?: string): string {
  const result = ["url(#push-darks)", "contrast(1.5)"]; // These are always applied for theme
  if (recolourHex) result.push("url(#recolor)");
  return result.join(" ");
}

/**
 * The getLineFilter function is no longer needed as quality and theme filters are applied separately,
 * and line weight is handled by a direct stroke-width CSS property.
 */

/** Calculates feColorMatrix values to map black to target hex and white to black */
export function getRecolourMatrix(hex: string): string {
  const v = hex.replace("#", "");
  const n = v.length === 3 ? `${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}` : v;
  const p = parseInt(n, 16);
  const r = ((p >> 16) & 255) / 255, g = ((p >> 8) & 255) / 255, b = (p & 255) / 255;

  return [
    `${(-r * 0.2126).toFixed(4)} ${(-r * 0.7152).toFixed(4)} ${(-r * 0.0722).toFixed(4)} 0 ${r.toFixed(4)}`,
    `${(-g * 0.2126).toFixed(4)} ${(-g * 0.7152).toFixed(4)} ${(-g * 0.0722).toFixed(4)} 0 ${g.toFixed(4)}`,
    `${(-b * 0.2126).toFixed(4)} ${(-b * 0.7152).toFixed(4)} ${(-b * 0.0722).toFixed(4)} 0 ${b.toFixed(4)}`,
    "0 0 0 1 0",
  ].join("\n");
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
  const ox = (width - w) / 2, oy = (height - h) / 2;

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
