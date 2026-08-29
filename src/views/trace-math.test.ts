import { describe, expect, it } from 'vitest';
import { getBezierPoint, getBezierNormal, findClosestT, parseDistanceToPixels, offsetPath, findConnectedPath, getRectifyMatrix } from './trace-math';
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
    
    expect(parseDistanceToPixels('0.5', settings)).toBe(48);
    expect(parseDistanceToPixels('0.5in', settings)).toBe(48);
    expect(parseDistanceToPixels('2.54cm', settings)).toBe(96);
    expect(parseDistanceToPixels('1/4in', settings)).toBe(24);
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
    expect(width / height).toBeCloseTo(2.0);
  });
});
