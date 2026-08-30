import { describe, expect, it } from 'vitest';
import { getBezierPoint, getBezierNormal, findClosestT, parseDistanceToPixels, offsetPath, findConnectedPath, getRectifyMatrix, splitLineAtT, getPpi, getPathLines, getPathVertices, movePathVertex, movePathLines } from './trace-math';
import { TraceLine, TraceSettings } from './trace-engine';
import { Point, transformPoint } from '@/lib/canvas-utils';

describe('trace-math seam allowance', () => {
  it('parses distance to pixels correctly based on calibration', () => {
    const settings: TraceSettings = {
      points: [{x: 0, y: 0}, {x: 100, y: 0}, {x: 100, y: 100}, {x: 0, y: 100}],
      handleUnitsX: 1, // 1 inch = 100 pixels
      handleUnitsY: 1,
      unit: 'in',
      lines: [], texts: [], stamps: [], activeTool: 'select', notchType: 1, grainlineArrows: 'both',
      currentText: '', textFontSize: 16, textRotation: 0, currentStampIcon: '', stampSize: 24, stampRotation: 0,
      seamAllowanceDistance: '0.5', seamAllowanceUnit: 'in', importedSvgData: '', currentTracePoints: [], selectedLineIndex: -1, selectedTextIndex: -1, selectedStampIndex: -1,
      dragHandle: null, panX: 0, panY: 0, zoomScale: 1, isPanning: false, width: 0, height: 0, calibrationMode: 'custom_grid'
    };
    
    const ppi = getPpi(settings);
    expect(parseDistanceToPixels('0.5', settings)).toBe(0.5 * ppi);
    expect(parseDistanceToPixels('0.5in', settings)).toBe(0.5 * ppi);
    expect(parseDistanceToPixels('2.54cm', settings)).toBe(1.0 * ppi);
    expect(parseDistanceToPixels('1/4in', settings)).toBe(0.25 * ppi);
  });

  it('offsets a simple square outwards', () => {
    const square: TraceLine[] = [
      { x1: 0, y1: 0, x2: 100, y2: 0 },
      { x1: 100, y1: 0, x2: 100, y2: 100 },
      { x1: 100, y1: 100, x2: 0, y2: 100 },
      { x1: 0, y1: 100, x2: 0, y2: 0 }
    ];
    // Offset by 10 pixels outwards
    const offset = offsetPath(square, 10, true);
    
    // Winding is clockwise, so outward should mean expanding the coordinates
    expect(offset.length).toBe(4);
    
    // Check mitered corners
    // Top line should go from (-10, -10) to (110, -10)
    expect(offset[0].x1).toBeCloseTo(-10);
    expect(offset[0].y1).toBeCloseTo(-10);
    expect(offset[0].x2).toBeCloseTo(110);
    expect(offset[0].y2).toBeCloseTo(-10);
    
    // Right line
    expect(offset[1].x1).toBeCloseTo(110);
    expect(offset[1].y1).toBeCloseTo(-10);
    expect(offset[1].x2).toBeCloseTo(110);
    expect(offset[1].y2).toBeCloseTo(110);
  });

  it('computes rectify matrix transforming quad to rectangle respecting aspect ratio', () => {
    const pts = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 200 },
      { x: 100, y: 200 }
    ];
    const mat = getRectifyMatrix(pts, 20, 10);
    expect(mat).not.toBeNull();
    
    // Check that transformed corners form a 2:1 rectangle
    const pTL = transformPoint(pts[0], mat!);
    const pTR = transformPoint(pts[1], mat!);
    const pBR = transformPoint(pts[2], mat!);
    const pBL = transformPoint(pts[3], mat!);

    const width = Math.hypot(pTR.x - pTL.x, pTR.y - pTL.y);
    const height = Math.hypot(pBL.x - pTL.x, pBL.y - pTL.y);
    expect(width).toBeCloseTo(20 * 96);
    expect(height).toBeCloseTo(10 * 96);
    expect(width / height).toBeCloseTo(2.0);
  });

  it('splits straight line and bezier curve correctly at t', () => {
    const straight: TraceLine = { x1: 0, y1: 0, x2: 100, y2: 100, pathId: 'p1' };
    const [s1, s2] = splitLineAtT(straight, 0.5);
    expect(s1.x1).toBe(0);
    expect(s1.y1).toBe(0);
    expect(s1.x2).toBeCloseTo(50);
    expect(s1.y2).toBeCloseTo(50);
    expect(s1.pathId).toBe('p1');
    expect(s2.x1).toBeCloseTo(50);
    expect(s2.y1).toBeCloseTo(50);
    expect(s2.x2).toBe(100);
    expect(s2.y2).toBe(100);
    expect(s2.pathId).toBe('p1');

    const curve: TraceLine = { x1: 0, y1: 0, cx1: 0, cy1: 50, cx2: 100, cy2: 50, x2: 100, y2: 100 };
    const [c1, c2] = splitLineAtT(curve, 0.5);
    expect(c1.x1).toBe(0);
    expect(c1.x2).toBeCloseTo(50);
    expect(c1.y2).toBeCloseTo(50);
    expect(c2.x1).toBeCloseTo(50);
    expect(c2.y1).toBeCloseTo(50);
    expect(c2.x2).toBe(100);
  });

  it('handles unified paths: getPathLines, getPathVertices, movePathVertex, movePathLines', () => {
    const lines: TraceLine[] = [
      { x1: 0, y1: 0, x2: 50, y2: 50, pathId: 'path_A' },
      { x1: 50, y1: 50, x2: 100, y2: 0, pathId: 'path_A' },
      { x1: 200, y1: 200, x2: 300, y2: 200, pathId: 'path_B' }
    ];

    const pathALines = getPathLines(lines, 'path_A');
    expect(pathALines.length).toBe(2);

    const vertices = getPathVertices(pathALines);
    expect(vertices.length).toBe(3);

    // Move shared vertex at (50, 50) to (60, 70)
    movePathVertex(lines, { x: 50, y: 50 }, { x: 60, y: 70 });
    expect(lines[0].x2).toBe(60);
    expect(lines[0].y2).toBe(70);
    expect(lines[1].x1).toBe(60);
    expect(lines[1].y1).toBe(70);

    // Move entire path lines
    movePathLines(pathALines, 10, -5);
    expect(lines[0].x1).toBe(10);
    expect(lines[0].y1).toBe(-5);
    expect(lines[0].x2).toBe(70);
    expect(lines[0].y2).toBe(65);
  });
});
