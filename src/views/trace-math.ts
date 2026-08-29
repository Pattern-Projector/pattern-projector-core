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

export function getPpi(settings: import('./trace-engine').TraceSettings): number {
  return 96;
}

export function parseDistanceToPixels(input: string, settings: import('./trace-engine').TraceSettings): number {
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
  
  let ppi = getPpi(settings);
  
  let physicalInches = val;
  if (unit === 'cm') physicalInches = val / 2.54;
  else if ((unit as string) === 'mm') physicalInches = val / 25.4;
  
  return physicalInches * ppi;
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

export function getRectifyMatrix(
  pts: Point[], 
  width: number, 
  height: number, 
  unit: "in" | "cm" = "in"
): Matrix3x3 | null {
  if (!pts || pts.length < 4 || !isQuadConvex(pts)) return null;

  const Cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
  const Cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;

  const pixelsPerUnit = unit === "cm" ? 96 / 2.54 : 96;
  const targetW = (width > 0 ? width : 1) * pixelsPerUnit;
  const targetH = (height > 0 ? height : 1) * pixelsPerUnit;

  const dst = [
    { x: Cx - targetW / 2, y: Cy - targetH / 2 },
    { x: Cx + targetW / 2, y: Cy - targetH / 2 },
    { x: Cx + targetW / 2, y: Cy + targetH / 2 },
    { x: Cx - targetW / 2, y: Cy + targetH / 2 }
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
