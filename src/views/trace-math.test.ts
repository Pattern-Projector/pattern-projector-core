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
      rotation: 0,
      pieces: [{ id: 'piece_1', name: 'Piece 1', visible: true, lines: [], texts: [], stamps: [] }],
      activePieceId: 'piece_1',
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

  it('perspective transforms skewed/perspective quad into proper rectangle (snapshot test)', () => {
    // A perspective-distorted quad (keystone/perspective projection)
    const perspectiveQuad: Point[] = [
      { x: 120, y: 150 }, // top-left
      { x: 480, y: 110 }, // top-right
      { x: 550, y: 380 }, // bottom-right
      { x: 80, y: 410 }   // bottom-left
    ];

    const targetWidthInches = 24;
    const targetHeightInches = 16;
    const mat = getRectifyMatrix(perspectiveQuad, targetWidthInches, targetHeightInches, "in");
    expect(mat).not.toBeNull();

    const transformedCorners = perspectiveQuad.map((pt) => {
      const transformed = transformPoint(pt, mat!);
      return {
        x: Math.round(transformed.x * 100) / 100,
        y: Math.round(transformed.y * 100) / 100,
      };
    });

    const targetW = targetWidthInches * 96;
    const targetH = targetHeightInches * 96;

    // Verify all 4 corners map directly to (0,0), (targetW, 0), (targetW, targetH), (0, targetH)
    expect(transformedCorners[0].x).toBeCloseTo(0);
    expect(transformedCorners[0].y).toBeCloseTo(0);
    expect(transformedCorners[1].x).toBeCloseTo(targetW);
    expect(transformedCorners[1].y).toBeCloseTo(0);
    expect(transformedCorners[2].x).toBeCloseTo(targetW);
    expect(transformedCorners[2].y).toBeCloseTo(targetH);
    expect(transformedCorners[3].x).toBeCloseTo(0);
    expect(transformedCorners[3].y).toBeCloseTo(targetH);

    // Snapshot test matrix and transformed geometry
    expect({
      matrix: mat?.map((v) => Math.round(v * 10000) / 10000),
      transformedCorners,
      targetW,
      targetH,
    }).toMatchSnapshot();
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

describe('trace-math piece operations', () => {
  it('calculates piece bounds accurately', async () => {
    const { getPieceBounds } = await import('./trace-math');
    const piece = {
      lines: [
        { x1: 10, y1: 20, x2: 110, y2: 20 },
        { x1: 110, y1: 20, x2: 110, y2: 120 },
      ],
      texts: [{ x: 60, y: 70, text: 'Front', fontSize: 20, rotation: 0 }],
      stamps: [{ x: 50, y: 50, icon: 'favorite', size: 24, rotation: 0 }],
    };

    const bounds = getPieceBounds(piece);
    expect(bounds.minX).toBeLessThanOrEqual(10);
    expect(bounds.maxX).toBeGreaterThanOrEqual(110);
    expect(bounds.minY).toBeLessThanOrEqual(20);
    expect(bounds.maxY).toBeGreaterThanOrEqual(120);
    expect(bounds.cx).toBeCloseTo((bounds.minX + bounds.maxX) / 2);
    expect(bounds.cy).toBeCloseTo((bounds.minY + bounds.maxY) / 2);
  });

  it('mirrors piece elements horizontally and vertically', async () => {
    const { mirrorPieceElements } = await import('./trace-math');
    const piece = {
      lines: [
        { x1: 0, y1: 0, x2: 100, y2: 0, cx1: 50, cy1: 50 },
      ],
      texts: [],
      stamps: [],
    };

    // Piece bounding box center is cx: 50
    mirrorPieceElements(piece, 'horizontal');
    expect(piece.lines[0].x1).toBeCloseTo(100);
    expect(piece.lines[0].x2).toBeCloseTo(0);
    expect(piece.lines[0].cx1).toBeCloseTo(50);
  });

  it('rotates piece elements around center', async () => {
    const { rotatePieceElements } = await import('./trace-math');
    const piece = {
      lines: [{ x1: 0, y1: 0, x2: 100, y2: 0 }],
      texts: [],
      stamps: [],
    };

    // Rotate 90 degrees around center (50, 0)
    rotatePieceElements(piece, 90, { x: 50, y: 0 });
    expect(piece.lines[0].x1).toBeCloseTo(50);
    expect(piece.lines[0].y1).toBeCloseTo(-50);
    expect(piece.lines[0].x2).toBeCloseTo(50);
    expect(piece.lines[0].y2).toBeCloseTo(50);
  });

  it('calculates grainline angle correctly', async () => {
    const { getGrainlineAngle } = await import('./trace-math');
    const horizLine: TraceLine = { x1: 0, y1: 0, x2: 100, y2: 0, isGrainline: true };
    expect(getGrainlineAngle(horizLine)).toBeCloseTo(0);

    const vertLine: TraceLine = { x1: 0, y1: 100, x2: 0, y2: 0, isGrainline: true };
    expect(getGrainlineAngle(vertLine)).toBeCloseTo(-90);
  });

  it('moves piece elements by delta offset', async () => {
    const { movePieceElements } = await import('./trace-math');
    const piece = {
      lines: [{ x1: 10, y1: 20, x2: 30, y2: 40, cx1: 15, cy1: 25 }],
      texts: [{ x: 50, y: 60, text: 'Piece', fontSize: 16, rotation: 0 }],
      stamps: [{ x: 70, y: 80, icon: 'star', size: 24, rotation: 0 }],
    };

    movePieceElements(piece, 20, -5);
    expect(piece.lines[0].x1).toBe(30);
    expect(piece.lines[0].y1).toBe(15);
    expect(piece.lines[0].x2).toBe(50);
    expect(piece.lines[0].y2).toBe(35);
    expect(piece.lines[0].cx1).toBe(35);
    expect(piece.lines[0].cy1).toBe(20);
    expect(piece.texts[0].x).toBe(70);
    expect(piece.texts[0].y).toBe(55);
    expect(piece.stamps[0].x).toBe(90);
    expect(piece.stamps[0].y).toBe(75);
  });

  it('detects point inside polygon and piece correctly', async () => {
    const { isPointInPolygon, isPointInPiece } = await import('./trace-math');
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(isPointInPolygon({ x: 50, y: 50 }, square)).toBe(true);
    expect(isPointInPolygon({ x: 150, y: 50 }, square)).toBe(false);

    const piece = {
      lines: [
        { x1: 0, y1: 0, x2: 100, y2: 0, pathId: 'p1' },
        { x1: 100, y1: 0, x2: 100, y2: 100, pathId: 'p1' },
        { x1: 100, y1: 100, x2: 0, y2: 100, pathId: 'p1' },
        { x1: 0, y1: 100, x2: 0, y2: 0, pathId: 'p1' },
      ],
      texts: [],
      stamps: [],
    };

    expect(isPointInPiece({ x: 50, y: 50 }, piece)).toBe(true);
    expect(isPointInPiece({ x: 200, y: 200 }, piece)).toBe(false);
  });

  it('reflects points and elements across arbitrary fold line', async () => {
    const { reflectPointAcrossLine, getMirroredElements, getUnfoldedPieceBounds } = await import('./trace-math');
    const foldLine = { x1: 100, y1: 0, x2: 100, y2: 200 }; // Vertical line at x=100

    const p = reflectPointAcrossLine({ x: 20, y: 50 }, foldLine);
    expect(p.x).toBeCloseTo(180);
    expect(p.y).toBeCloseTo(50);

    const piece = {
      lines: [{ x1: 20, y1: 10, x2: 100, y2: 10, cx1: 60, cy1: 30 }],
      texts: [{ x: 50, y: 50, text: 'Label', fontSize: 16, rotation: 0 }],
      stamps: [{ x: 40, y: 40, icon: 'star', size: 24, rotation: 0 }],
    };

    const mirrored = getMirroredElements(piece, foldLine);
    expect(mirrored.lines[0].x1).toBeCloseTo(180);
    expect(mirrored.lines[0].y1).toBeCloseTo(10);
    expect(mirrored.lines[0].x2).toBeCloseTo(100);
    expect(mirrored.texts.length).toBe(0);
    expect(mirrored.stamps[0].x).toBeCloseTo(160);

    const bounds = getUnfoldedPieceBounds({ ...piece, foldLine });
    expect(bounds.minX).toBeLessThanOrEqual(20);
    expect(bounds.maxX).toBeGreaterThanOrEqual(180);

    const { isPointInPiece } = await import('./trace-math');
    // Original side point
    expect(isPointInPiece({ x: 25, y: 10 }, { ...piece, foldLine })).toBe(true);
    // Point far away
    expect(isPointInPiece({ x: 300, y: 300 }, { ...piece, foldLine })).toBe(false);
  });

  it('correctly maps setup container quad coordinates to source image coordinates', async () => {
    const { getImageQuadCoords } = await import('./trace-math');
    // Setup container: 1000 x 800
    // Image intrinsic: 1000 x 500 (aspect ratio 2:1)
    // Scale = 1000/1000 = 1, drawn = 1000x500, offsetX = 0, offsetY = (800-500)/2 = 150
    const pts = [
      { x: 100, y: 200 },
      { x: 900, y: 200 },
      { x: 900, y: 600 },
      { x: 100, y: 600 }
    ];
    const imgPts = getImageQuadCoords(pts, 1000, 800, 1000, 500);
    expect(imgPts[0]).toEqual({ x: 100, y: 50 });
    expect(imgPts[1]).toEqual({ x: 900, y: 50 });
    expect(imgPts[2]).toEqual({ x: 900, y: 450 });
    expect(imgPts[3]).toEqual({ x: 100, y: 450 });
  });

  it('computes full transformed image bounds for sub-quad calibration', async () => {
    const { getWarpBounds } = await import('./trace-math');
    // 1000 x 1000 image, sub-quad centered at 250..750
    const sourceQuad = [
      { x: 250, y: 250 },
      { x: 750, y: 250 },
      { x: 750, y: 750 },
      { x: 250, y: 750 }
    ];
    const bounds = getWarpBounds(1000, 1000, sourceQuad, 960, 960);
    expect(bounds.minX).toBeLessThanOrEqual(0);
    expect(bounds.minY).toBeLessThanOrEqual(0);
    expect(bounds.maxX).toBeGreaterThanOrEqual(960);
    expect(bounds.maxY).toBeGreaterThanOrEqual(960);
    expect(bounds.width).toBeGreaterThan(960);
    expect(bounds.height).toBeGreaterThan(960);
  });

  it('correctly maps setup container quad coordinates with rotation', async () => {
    const { getImageQuadCoords } = await import('./trace-math');
    // Setup container: 1000 x 1000, Image: 1000 x 500
    // Center is at (500, 500), rotation 90 deg
    const pts = [
      { x: 750, y: 0 },
      { x: 750, y: 1000 },
      { x: 250, y: 1000 },
      { x: 250, y: 0 }
    ];
    const imgPts = getImageQuadCoords(pts, 1000, 1000, 1000, 500, 90);
    expect(imgPts[0].x).toBeCloseTo(0);
    expect(imgPts[0].y).toBeCloseTo(0);
    expect(imgPts[1].x).toBeCloseTo(1000);
    expect(imgPts[1].y).toBeCloseTo(0);
    expect(imgPts[2].x).toBeCloseTo(1000);
    expect(imgPts[2].y).toBeCloseTo(500);
    expect(imgPts[3].x).toBeCloseTo(0);
    expect(imgPts[3].y).toBeCloseTo(500);
  });
});

