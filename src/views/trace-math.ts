import { Point, Matrix3x3, getPerspectiveTransform, isQuadConvex, matTranslate, matRotate, mmul } from "@/lib/canvas-utils";
import { TraceLine } from "./trace-engine";

export function getBezierPoint(line: TraceLine, t: number): Point {
  const p0 = { x: line.x1, y: line.y1 };
  const p3 = { x: line.x2, y: line.y2 };
  
  if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
    const p1 = { x: line.cx1, y: line.cy1 };
    const p2 = { x: line.cx2, y: line.cy2 };
    const mt = 1 - t;
    return {
      x: mt*mt*mt*p0.x + 3*mt*mt*t*p1.x + 3*mt*t*t*p2.x + t*t*t*p3.x,
      y: mt*mt*mt*p0.y + 3*mt*mt*t*p1.y + 3*mt*t*t*p2.y + t*t*t*p3.y
    };
  }
  
  const legacyLine = line as any;
  if (legacyLine.cx !== undefined && legacyLine.cy !== undefined) {
    const p1 = { x: legacyLine.cx, y: legacyLine.cy };
    const mt = 1 - t;
    return {
      x: mt*mt*p0.x + 2*mt*t*p1.x + t*t*p3.x,
      y: mt*mt*p0.y + 2*mt*t*p1.y + t*t*p3.y
    };
  }

  // Straight line
  return {
    x: p0.x + (p3.x - p0.x) * t,
    y: p0.y + (p3.y - p0.y) * t
  };
}

export function getBezierNormal(line: TraceLine, t: number): Point {
  const p0 = { x: line.x1, y: line.y1 };
  const p3 = { x: line.x2, y: line.y2 };
  let dx = 0, dy = 0;
  
  if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
    const p1 = { x: line.cx1, y: line.cy1 };
    const p2 = { x: line.cx2, y: line.cy2 };
    const mt = 1 - t;
    dx = 3*mt*mt*(p1.x - p0.x) + 6*mt*t*(p2.x - p1.x) + 3*t*t*(p3.x - p2.x);
    dy = 3*mt*mt*(p1.y - p0.y) + 6*mt*t*(p2.y - p1.y) + 3*t*t*(p3.y - p2.y);
  } else {
    const legacyLine = line as any;
    if (legacyLine.cx !== undefined && legacyLine.cy !== undefined) {
      const p1 = { x: legacyLine.cx, y: legacyLine.cy };
      const mt = 1 - t;
      dx = 2*mt*(p1.x - p0.x) + 2*t*(p3.x - p1.x);
      dy = 2*mt*(p1.y - p0.y) + 2*t*(p3.y - p1.y);
    } else {
      dx = p3.x - p0.x;
      dy = p3.y - p0.y;
    }
  }
  
  // Tangent is (dx, dy). Normal (left-facing) is (-dy, dx).
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: 0, y: 1 };
  return { x: -dy / len, y: dx / len };
}

export function findClosestT(line: TraceLine, point: Point): number {
  let bestT = 0;
  let bestDistSq = Infinity;
  const steps = 100;
  
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = getBezierPoint(line, t);
    const distSq = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestT = t;
    }
  }
  
  return bestT;
}

export function splitLineAtT(line: TraceLine, t: number): [TraceLine, TraceLine] {
  const p0 = { x: line.x1, y: line.y1 };
  const p3 = { x: line.x2, y: line.y2 };

  if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
    const p1 = { x: line.cx1, y: line.cy1 };
    const p2 = { x: line.cx2, y: line.cy2 };

    const p01 = { x: p0.x + t * (p1.x - p0.x), y: p0.y + t * (p1.y - p0.y) };
    const p12 = { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
    const p23 = { x: p2.x + t * (p3.x - p2.x), y: p2.y + t * (p3.y - p2.y) };

    const p012 = { x: p01.x + t * (p12.x - p01.x), y: p01.y + t * (p12.y - p01.y) };
    const p123 = { x: p12.x + t * (p23.x - p12.x), y: p12.y + t * (p23.y - p12.y) };

    const p0123 = { x: p012.x + t * (p123.x - p012.x), y: p012.y + t * (p123.y - p012.y) };

    const line1: TraceLine = {
      x1: p0.x, y1: p0.y,
      x2: p0123.x, y2: p0123.y,
      cx1: p01.x, cy1: p01.y,
      cx2: p012.x, cy2: p012.y,
      isGrainline: line.isGrainline,
      grainlineArrows: line.grainlineArrows,
      pathId: line.pathId
    };
    const line2: TraceLine = {
      x1: p0123.x, y1: p0123.y,
      x2: p3.x, y2: p3.y,
      cx1: p123.x, cy1: p123.y,
      cx2: p23.x, cy2: p23.y,
      isGrainline: line.isGrainline,
      grainlineArrows: line.grainlineArrows,
      pathId: line.pathId
    };
    return [line1, line2];
  }

  const mid = getBezierPoint(line, t);
  const line1: TraceLine = {
    x1: p0.x, y1: p0.y,
    x2: mid.x, y2: mid.y,
    isGrainline: line.isGrainline,
    grainlineArrows: line.grainlineArrows,
    pathId: line.pathId
  };
  const line2: TraceLine = {
    x1: mid.x, y1: mid.y,
    x2: p3.x, y2: p3.y,
    isGrainline: line.isGrainline,
    grainlineArrows: line.grainlineArrows,
    pathId: line.pathId
  };
  return [line1, line2];
}

export function getPathLines(lines: TraceLine[], target: number | string): TraceLine[] {
  if (typeof target === "string") {
    return lines.filter(l => l.pathId === target);
  }
  if (target < 0 || target >= lines.length) return [];
  const line = lines[target];
  if (line.pathId) {
    return lines.filter(l => l.pathId === line.pathId);
  }
  return findConnectedPath(lines, target).path;
}

export function getPathVertices(pathLines: TraceLine[]): Point[] {
  const vertices: Point[] = [];
  const EPSILON = 2.0;
  const isDuplicate = (p: Point) => vertices.some(v => Math.hypot(v.x - p.x, v.y - p.y) < EPSILON);

  pathLines.forEach(l => {
    const p1 = { x: l.x1, y: l.y1 };
    const p2 = { x: l.x2, y: l.y2 };
    if (!isDuplicate(p1)) vertices.push(p1);
    if (!isDuplicate(p2)) vertices.push(p2);
  });

  return vertices;
}

export function movePathVertex(lines: TraceLine[], oldPt: Point, newPt: Point) {
  const EPSILON = 2.0;
  const dx = newPt.x - oldPt.x;
  const dy = newPt.y - oldPt.y;
  lines.forEach(l => {
    if (Math.hypot(l.x1 - oldPt.x, l.y1 - oldPt.y) < EPSILON) {
      l.x1 = newPt.x;
      l.y1 = newPt.y;
      if (l.cx1 !== undefined && l.cy1 !== undefined) {
        l.cx1 += dx;
        l.cy1 += dy;
      }
    }
    if (Math.hypot(l.x2 - oldPt.x, l.y2 - oldPt.y) < EPSILON) {
      l.x2 = newPt.x;
      l.y2 = newPt.y;
      if (l.cx2 !== undefined && l.cy2 !== undefined) {
        l.cx2 += dx;
        l.cy2 += dy;
      }
    }
  });
}

export function movePathLines(pathLines: TraceLine[], dx: number, dy: number) {
  pathLines.forEach(l => {
    l.x1 += dx;
    l.y1 += dy;
    l.x2 += dx;
    l.y2 += dy;
    if (l.cx1 !== undefined && l.cy1 !== undefined) {
      l.cx1 += dx;
      l.cy1 += dy;
    }
    if (l.cx2 !== undefined && l.cy2 !== undefined) {
      l.cx2 += dx;
      l.cy2 += dy;
    }
  });
}

/**
 * REMINDER:
 * Display scale is standard 96 CSS pixels per inch (PPI).
 * Calibration rectifies the pattern image to true 1:1 physical scale (96 DPI).
 * Do NOT shrink or resize the rectified coordinates to arbitrary viewport dimensions.
 */
export const CSS_PPI = 96;

export function getPpi(
  _settings?: import('./trace-engine').TraceSettings,
  _viewWidth?: number,
  _viewHeight?: number
): number {
  return CSS_PPI;
}

export function parseDistanceToPixels(
  input: string, 
  settings: import('./trace-engine').TraceSettings,
  _viewWidth?: number,
  _viewHeight?: number
): number {
  let val = 0;
  const str = input.toLowerCase().trim();
  let unit = settings.unit;
  
  const match = str.match(/^([\d./]+)\s*(in|cm|mm)?$/);
  if (match) {
    const numStr = match[1];
    if (match[2]) unit = match[2] as any;
    
    if (numStr.includes('/')) {
      const parts = numStr.split('/');
      val = parseFloat(parts[0]) / parseFloat(parts[1]);
    } else {
      val = parseFloat(numStr);
    }
  } else {
    val = parseFloat(str);
  }
  if (isNaN(val)) return 0;
  
  let physicalInches = val;
  if (unit === 'cm') physicalInches = val / 2.54;
  else if ((unit as string) === 'mm') physicalInches = val / 25.4;
  
  return physicalInches * CSS_PPI;
}

export function offsetPath(path: TraceLine[], distancePx: number, isClosed: boolean): TraceLine[] {
  if (path.length === 0) return [];
  if (path.length === 1 && !isClosed) {
    // Single line offset
    const curr = path[0];
    const n = getBezierNormal(curr, 0.5);
    const isBezier = curr.cx1 !== undefined;
    if (isBezier) {
      return [{
        x1: curr.x1 + n.x * distancePx, y1: curr.y1 + n.y * distancePx,
        x2: curr.x2 + n.x * distancePx, y2: curr.y2 + n.y * distancePx,
        cx1: curr.cx1! + n.x * distancePx, cy1: curr.cy1! + n.y * distancePx,
        cx2: curr.cx2! + n.x * distancePx, cy2: curr.cy2! + n.y * distancePx
      }];
    }
    return [{
      x1: curr.x1 + n.x * distancePx, y1: curr.y1 + n.y * distancePx,
      x2: curr.x2 + n.x * distancePx, y2: curr.y2 + n.y * distancePx
    }];
  }
  
  let area = 0;
  if (isClosed) {
    for (let i = 0; i < path.length; i++) {
      const l1 = path[i];
      area += (l1.x2 - l1.x1) * (l1.y2 + l1.y1);
    }
    const isClockwise = area < 0;
    if (isClockwise) distancePx = -distancePx;
  }

  const offsetLines: TraceLine[] = [];
  const miters: Point[] = [];
  
  for (let i = 0; i < path.length + (isClosed ? 0 : 1); i++) {
    if (i === 0 && !isClosed) {
      const curr = path[0];
      const n = getBezierNormal(curr, 0);
      miters.push({ x: curr.x1 + n.x * distancePx, y: curr.y1 + n.y * distancePx });
      continue;
    }
    
    if (i === path.length && !isClosed) {
      const prev = path[path.length - 1];
      const n = getBezierNormal(prev, 1);
      miters.push({ x: prev.x2 + n.x * distancePx, y: prev.y2 + n.y * distancePx });
      continue;
    }
    
    const curr = path[i % path.length];
    const prev = path[(i - 1 + path.length) % path.length];
    
    const currStartNormal = getBezierNormal(curr, 0);
    const prevEndNormal = getBezierNormal(prev, 1);
    
    let mx = currStartNormal.x + prevEndNormal.x;
    let my = currStartNormal.y + prevEndNormal.y;
    const mLen = Math.hypot(mx, my);
    
    let miterPt: Point;
    if (mLen < 1e-5) {
      miterPt = { x: curr.x1 + currStartNormal.x * distancePx, y: curr.y1 + currStartNormal.y * distancePx };
    } else {
      mx /= mLen;
      my /= mLen;
      const dot = currStartNormal.x * mx + currStartNormal.y * my;
      const miterDist = distancePx / dot;
      miterPt = { x: curr.x1 + mx * miterDist, y: curr.y1 + my * miterDist };
    }
    miters.push(miterPt);
  }
  
  for (let i = 0; i < path.length; i++) {
    const curr = path[i];
    const startMiter = miters[i];
    const endMiter = miters[i + 1] || miters[0]; // if closed, last segment goes to miter 0
    
    const isBezier = curr.cx1 !== undefined && curr.cy1 !== undefined && curr.cx2 !== undefined && curr.cy2 !== undefined;
    if (isBezier) {
      const n1 = getBezierNormal(curr, 0.33);
      const n2 = getBezierNormal(curr, 0.66);
      offsetLines.push({
        x1: startMiter.x, y1: startMiter.y,
        x2: endMiter.x, y2: endMiter.y,
        cx1: curr.cx1! + n1.x * distancePx, cy1: curr.cy1! + n1.y * distancePx,
        cx2: curr.cx2! + n2.x * distancePx, cy2: curr.cy2! + n2.y * distancePx
      });
    } else {
      offsetLines.push({
        x1: startMiter.x, y1: startMiter.y,
        x2: endMiter.x, y2: endMiter.y
      });
    }
  }
  
  return offsetLines;
}

export function findConnectedPath(lines: TraceLine[], hitIndex: number): { path: TraceLine[], isClosed: boolean } {
  if (hitIndex < 0 || hitIndex >= lines.length) return { path: [], isClosed: false };
  
  const EPSILON = 10.0; // max pixel distance to consider endpoints connected
  const isConnected = (p1: Point, p2: Point) => Math.hypot(p1.x - p2.x, p1.y - p2.y) < EPSILON;
  
  const hitLine = lines[hitIndex];
  const visited = new Set<number>();
  visited.add(hitIndex);
  
  let rightPath: TraceLine[] = [];
  let rightEnd = { x: hitLine.x2, y: hitLine.y2 };
  
  // Walk forwards
  while (true) {
    let nextIndex = -1;
    let nextReversed = false;
    for (let i = 0; i < lines.length; i++) {
      if (visited.has(i)) continue;
      const candidate = lines[i];
      if (isConnected(rightEnd, { x: candidate.x1, y: candidate.y1 })) {
        nextIndex = i; nextReversed = false; break;
      } else if (isConnected(rightEnd, { x: candidate.x2, y: candidate.y2 })) {
        nextIndex = i; nextReversed = true; break;
      }
    }
    if (nextIndex === -1) break;
    
    visited.add(nextIndex);
    const nextLine = lines[nextIndex];
    if (nextReversed) {
      rightPath.push({ ...nextLine, x1: nextLine.x2, y1: nextLine.y2, x2: nextLine.x1, y2: nextLine.y1, cx1: nextLine.cx2, cy1: nextLine.cy2, cx2: nextLine.cx1, cy2: nextLine.cy1 });
      rightEnd = { x: nextLine.x1, y: nextLine.y1 };
    } else {
      rightPath.push(nextLine);
      rightEnd = { x: nextLine.x2, y: nextLine.y2 };
    }
  }

  let leftPath: TraceLine[] = [];
  let leftEnd = { x: hitLine.x1, y: hitLine.y1 };
  
  // Walk backwards
  while (true) {
    let nextIndex = -1;
    let nextReversed = false;
    for (let i = 0; i < lines.length; i++) {
      if (visited.has(i)) continue;
      const candidate = lines[i];
      if (isConnected(leftEnd, { x: candidate.x2, y: candidate.y2 })) {
        nextIndex = i; nextReversed = false; break;
      } else if (isConnected(leftEnd, { x: candidate.x1, y: candidate.y1 })) {
        nextIndex = i; nextReversed = true; break;
      }
    }
    if (nextIndex === -1) break;
    
    visited.add(nextIndex);
    const nextLine = lines[nextIndex];
    if (nextReversed) {
      // It was connected at candidate.x1, so candidate goes x1 -> x2. 
      // But we are walking left, so the new line should flow into the current leftEnd.
      leftPath.unshift({ ...nextLine, x1: nextLine.x1, y1: nextLine.y1, x2: nextLine.x2, y2: nextLine.y2 });
      leftEnd = { x: nextLine.x2, y: nextLine.y2 };
    } else {
      // It was connected at candidate.x2, so candidate goes x2 -> x1.
      leftPath.unshift({ ...nextLine, x1: nextLine.x2, y1: nextLine.y2, x2: nextLine.x1, y2: nextLine.y1, cx1: nextLine.cx2, cy1: nextLine.cy2, cx2: nextLine.cx1, cy2: nextLine.cy1 });
      leftEnd = { x: nextLine.x1, y: nextLine.y1 };
    }
  }
  
  const fullPath = [...leftPath, hitLine, ...rightPath];
  const isClosed = fullPath.length > 2 && isConnected(leftEnd, rightEnd);
  
  return { path: fullPath, isClosed };
}

/**
 * REMINDER:
 * The calibration quad `pts` represents a physical rectangle of `width x height` in `unit`.
 * In standard CSS coordinates, 1 inch = 96px (CSS_PPI = 96).
 * We rectify `pts` into a fixed rectangle [0, 0] -> [targetW, targetH] in document space,
 * where targetW = widthInInches * 96 and targetH = heightInInches * 96.
 * This coordinate system is completely independent of dynamic viewport dimensions so that drawings
 * never shift relative to the background image when resizing or reopening patterns.
 */
export function getRectifyMatrix(
  pts: Point[], 
  width: number, 
  height: number, 
  unit: "in" | "cm" = "in",
  _viewWidth?: number,
  _viewHeight?: number
): Matrix3x3 | null {
  if (!pts || pts.length < 4 || !isQuadConvex(pts)) return null;

  const w = width > 0 ? width : 24;
  const h = height > 0 ? height : 16;
  const widthInInches = unit === "cm" ? w / 2.54 : w;
  const heightInInches = unit === "cm" ? h / 2.54 : h;

  const targetW = widthInInches * CSS_PPI;
  const targetH = heightInInches * CSS_PPI;

  const dst: Point[] = [
    { x: 0, y: 0 },
    { x: targetW, y: 0 },
    { x: targetW, y: targetH },
    { x: 0, y: targetH }
  ];

  return getPerspectiveTransform(pts, dst);
}

export function getRotationMatrix(rot: number, cx: number, cy: number): Matrix3x3 {
  if (!rot) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const T1 = matTranslate(cx, cy);
  const R = matRotate(rot);
  const T2 = matTranslate(-cx, -cy);
  return mmul(T1, mmul(R, T2));
}
