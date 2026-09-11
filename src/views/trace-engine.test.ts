import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  settings,
  loadPatternSettings,
  saveSettings,
  recordSnapshot,
  undo,
  redo,
  canUndo,
  canRedo,
  clearHistory,
  undoStack,
  redoStack,
  MAX_HISTORY,
  addPiece,
  removePiece,
  duplicatePiece,
  mirrorPiece,
  movePiece,
  alignPieceToGrainline,
  reorderPiece,
  togglePieceVisibility,
  setActivePiece,
  getActivePiece,
  setPieceFoldLine,
  togglePieceUnfold,
  getPieceFoldLine,
} from "./trace-engine";
import { state } from "@/state";
import * as storage from "@/lib/storage";

vi.mock("@/lib/storage", () => ({
  getAllRecentFiles: vi.fn(),
  updateFileMetadata: vi.fn(),
}));

describe("trace-engine settings persistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.currentFileName = "test-pattern.pdf";
    clearHistory();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("should reset settings to defaults when loading a file without traceSettings", async () => {
    (storage.getAllRecentFiles as any).mockResolvedValue([
      { name: "test-pattern.pdf", metadata: {} }
    ]);

    settings.rotation = 180;
    settings.unit = "cm";
    settings.seamAllowanceUnit = "cm";

    await loadPatternSettings("test-pattern.pdf");

    expect(settings.rotation).toBe(0);
    expect(settings.unit).toBe("in");
    expect(settings.seamAllowanceUnit).toBe("in");
    expect(settings.seamAllowanceDistance).toBe("0.5");
    expect(settings.lines).toEqual([]);
  });

  it("should load rotation, unit, and seam allowance settings from file metadata", async () => {
    (storage.getAllRecentFiles as any).mockResolvedValue([
      {
        name: "test-pattern.pdf",
        metadata: {
          traceSettings: {
            rotation: 270,
            unit: "cm",
            seamAllowanceUnit: "cm",
            seamAllowanceDistance: "1.5",
            width: 50,
            height: 30,
            lines: [{ x1: 10, y1: 20, x2: 30, y2: 40 }],
          }
        }
      }
    ]);

    await loadPatternSettings("test-pattern.pdf");

    expect(settings.rotation).toBe(270);
    expect(settings.unit).toBe("cm");
    expect(settings.seamAllowanceUnit).toBe("cm");
    expect(settings.seamAllowanceDistance).toBe("1.5");
    expect(settings.width).toBe(50);
    expect(settings.height).toBe(30);
    expect(settings.lines.length).toBe(1);
  });

  it("should persist rotation, unit, and seam allowance settings via saveSettings", async () => {
    settings.rotation = 90;
    settings.unit = "cm";
    settings.seamAllowanceUnit = "cm";
    settings.seamAllowanceDistance = "1.0";

    saveSettings();
    vi.runAllTimers();

    await vi.waitFor(() => {
      expect(storage.updateFileMetadata).toHaveBeenCalledWith(
        "test-pattern.pdf",
        expect.objectContaining({
          traceSettings: expect.objectContaining({
            rotation: 90,
            unit: "cm",
            seamAllowanceUnit: "cm",
            seamAllowanceDistance: "1.0",
          })
        })
      );
    });
  });
});

describe("trace-engine undo / redo history stack", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.currentFileName = "test-pattern.pdf";
    clearHistory();
    settings.lines = [];
    settings.texts = [];
    settings.stamps = [];
    settings.points = [];
    settings.width = 24;
    settings.height = 16;
    settings.unit = "in";
    settings.rotation = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("should track undo and redo states when mutations occur", () => {
    expect(canUndo()).toBe(false);
    expect(canRedo()).toBe(false);

    // Initial state: 0 lines
    recordSnapshot();
    settings.lines.push({ x1: 0, y1: 0, x2: 10, y2: 10 });

    expect(canUndo()).toBe(true);
    expect(canRedo()).toBe(false);
    expect(settings.lines.length).toBe(1);

    // Undo line addition
    const undone = undo();
    expect(undone).toBe(true);
    expect(settings.lines.length).toBe(0);
    expect(canUndo()).toBe(false);
    expect(canRedo()).toBe(true);

    // Redo line addition
    const redone = redo();
    expect(redone).toBe(true);
    expect(settings.lines.length).toBe(1);
    expect(settings.lines[0]).toEqual({ x1: 0, y1: 0, x2: 10, y2: 10 });
    expect(canUndo()).toBe(true);
    expect(canRedo()).toBe(false);
  });

  it("should clear redo stack when a new action is recorded", () => {
    recordSnapshot();
    settings.lines.push({ x1: 0, y1: 0, x2: 10, y2: 10 });

    undo();
    expect(canRedo()).toBe(true);

    // New action performed
    recordSnapshot();
    settings.texts.push({ x: 5, y: 5, text: "Cut 2", fontSize: 20, rotation: 0 });

    expect(canRedo()).toBe(false);
    expect(undoStack.length).toBe(1);
  });

  it("should cap undo history at MAX_HISTORY", () => {
    for (let i = 0; i < MAX_HISTORY + 10; i++) {
      recordSnapshot();
      settings.lines.push({ x1: i, y1: i, x2: i + 1, y2: i + 1 });
    }

    expect(undoStack.length).toBe(MAX_HISTORY);
  });

  it("should return false on undo/redo when stack is empty", () => {
    expect(undo()).toBe(false);
    expect(redo()).toBe(false);
  });

  it("should clear history when clearHistory is called", () => {
    recordSnapshot();
    settings.lines.push({ x1: 0, y1: 0, x2: 10, y2: 10 });
    expect(canUndo()).toBe(true);

    clearHistory();
    expect(canUndo()).toBe(false);
    expect(canRedo()).toBe(false);
  });

  it("should restore custom snapshots when provided to recordSnapshot", () => {
    const preDragSnapshot = {
      lines: [{ x1: 1, y1: 1, x2: 2, y2: 2 }],
      texts: [],
      stamps: [],
      points: [],
      width: 24,
      height: 16,
      unit: "in" as const,
      rotation: 0,
    };

    settings.lines = [{ x1: 10, y1: 10, x2: 20, y2: 20 }];
    recordSnapshot(preDragSnapshot as any);

    undo();
    expect(settings.lines).toEqual([{ x1: 1, y1: 1, x2: 2, y2: 2 }]);
  });
});

describe("trace-engine piece management", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.currentFileName = "test-pattern.pdf";
    clearHistory();
    settings.pieces = [
      {
        id: "piece_1",
        name: "Piece 1",
        visible: true,
        lines: [],
        texts: [],
        stamps: [],
      },
    ];
    settings.activePieceId = "piece_1";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("should create and activate a new piece", () => {
    const piece2 = addPiece("Front Bodice");
    expect(settings.pieces.length).toBe(2);
    expect(settings.activePieceId).toBe(piece2.id);
    expect(piece2.name).toBe("Front Bodice");
    expect(getActivePiece().id).toBe(piece2.id);
  });

  it("should switch active piece and isolate lines/texts/stamps", () => {
    settings.lines.push({ x1: 0, y1: 0, x2: 10, y2: 10 });
    expect(settings.lines.length).toBe(1);

    const piece2 = addPiece("Piece 2");
    expect(settings.lines.length).toBe(0);

    settings.lines.push({ x1: 50, y1: 50, x2: 60, y2: 60 });
    expect(settings.lines.length).toBe(1);
    expect(settings.pieces[0].lines.length).toBe(1);
    expect(settings.pieces[1].lines.length).toBe(1);

    setActivePiece("piece_1");
    expect(settings.lines[0].x1).toBe(0);
  });

  it("should toggle piece visibility", () => {
    expect(settings.pieces[0].visible).toBe(true);
    togglePieceVisibility("piece_1");
    expect(settings.pieces[0].visible).toBe(false);
    togglePieceVisibility("piece_1");
    expect(settings.pieces[0].visible).toBe(true);
  });

  it("should reorder pieces", () => {
    addPiece("Piece 2");
    addPiece("Piece 3");
    expect(settings.pieces.map((p) => p.name)).toEqual(["Piece 1", "Piece 2", "Piece 3"]);

    reorderPiece(0, 2);
    expect(settings.pieces.map((p) => p.name)).toEqual(["Piece 2", "Piece 3", "Piece 1"]);
  });

  it("should remove a piece and update active piece", () => {
    const p2 = addPiece("Piece 2");
    expect(settings.activePieceId).toBe(p2.id);

    removePiece(p2.id);
    expect(settings.pieces.length).toBe(1);
    expect(settings.activePieceId).toBe("piece_1");
  });

  it("should clear the only remaining piece if removePiece is called", () => {
    settings.lines.push({ x1: 1, y1: 1, x2: 2, y2: 2 });
    removePiece("piece_1");
    expect(settings.pieces.length).toBe(1);
    expect(settings.pieces[0].lines.length).toBe(0);
  });

  it("should duplicate a piece with mirroring", () => {
    settings.lines.push({ x1: 0, y1: 0, x2: 10, y2: 10 });
    const mirrored = duplicatePiece("piece_1", true);
    expect(mirrored).not.toBeNull();
    expect(settings.pieces.length).toBe(2);
    expect(mirrored?.name).toBe("Piece 1 (Mirrored)");
    expect(settings.activePieceId).toBe(mirrored?.id);
  });

  it("should move piece elements independently", async () => {
    settings.lines.push({ x1: 10, y1: 20, x2: 30, y2: 40 });
    settings.texts.push({ x: 50, y: 50, text: "Label", fontSize: 16, rotation: 0 });
    settings.stamps.push({ x: 100, y: 100, icon: "star", size: 24, rotation: 0 });

    movePiece("piece_1", 15, -10);
    // Allow promise tick if async import
    await vi.waitFor(() => {
      expect(settings.lines[0].x1).toBe(25);
      expect(settings.lines[0].y1).toBe(10);
      expect(settings.texts[0].x).toBe(65);
      expect(settings.texts[0].y).toBe(40);
      expect(settings.stamps[0].x).toBe(115);
      expect(settings.stamps[0].y).toBe(90);
    });
  });

  it("should rotate piece elements via rotatePiece", async () => {
    const { rotatePiece } = await import("./trace-engine");
    settings.pieces = [
      {
        id: "p_rot",
        name: "Piece Rot",
        visible: true,
        lines: [{ x1: 0, y1: 0, x2: 100, y2: 0 }],
        texts: [],
        stamps: [],
      },
    ];
    settings.activePieceId = "p_rot";
    rotatePiece("p_rot", 90);
    await vi.waitFor(() => {
      expect(settings.pieces[0].lines[0].x1).toBeCloseTo(50);
      expect(settings.pieces[0].lines[0].y1).toBeCloseTo(-50);
      expect(settings.pieces[0].lines[0].x2).toBeCloseTo(50);
      expect(settings.pieces[0].lines[0].y2).toBeCloseTo(50);
    });
  });

  it("should set and toggle foldLine on a piece", () => {
    expect(settings.pieces[0].foldLine).toBeUndefined();
    togglePieceUnfold("piece_1");
    expect(settings.isSelectingFoldLine).toBe(true);

    setPieceFoldLine("piece_1", { x1: 0, y1: 0, x2: 0, y2: 100, lineIndex: 0 });
    expect(settings.pieces[0].foldLine).toEqual({ x1: 0, y1: 0, x2: 0, y2: 100, lineIndex: 0 });

    togglePieceUnfold("piece_1");
    expect(settings.pieces[0].foldLine).toBeNull();
  });

  it("should initialize corners with resetCorners and store setup dimensions", async () => {
    const { resetCorners } = await import("./trace-engine");
    settings.width = 20;
    settings.height = 10;
    resetCorners(1000, 500);

    expect(settings.setupWidth).toBe(1000);
    expect(settings.setupHeight).toBe(500);
    expect(settings.points.length).toBeGreaterThanOrEqual(4);
  });

  it("should restore setupWidth and setupHeight in loadPatternSettings", async () => {
    (storage.getAllRecentFiles as any).mockResolvedValue([
      {
        name: "test-pattern.png",
        metadata: {
          traceSettings: {
            setupWidth: 1280,
            setupHeight: 720,
            points: [{ x: 10, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 100 }, { x: 10, y: 100 }],
            pieces: [],
          },
        },
      },
    ]);

    await loadPatternSettings("test-pattern.png");
    expect(settings.setupWidth).toBe(1280);
    expect(settings.setupHeight).toBe(720);
    expect(settings.points.length).toBe(4);
  });

  it("should move a path to a new piece or existing piece via movePathToPiece", async () => {
    const { movePathToPiece } = await import("./trace-engine");
    settings.pieces = [
      {
        id: "p1",
        name: "Piece 1",
        visible: true,
        lines: [
          { x1: 0, y1: 0, x2: 10, y2: 10, pathId: "path_A" },
          { x1: 10, y1: 10, x2: 20, y2: 20, pathId: "path_A" },
          { x1: 50, y1: 50, x2: 60, y2: 60, pathId: "path_B" },
        ],
        texts: [],
        stamps: [],
      },
    ];
    settings.activePieceId = "p1";
    settings.selectedPathId = "path_A";

    // Move path_A to new piece
    const newPiece = movePathToPiece("path_A", "new");
    expect(newPiece).not.toBeNull();
    expect(settings.pieces.length).toBe(2);
    expect(settings.pieces[0].lines.length).toBe(1);
    expect(settings.pieces[0].lines[0].pathId).toBe("path_B");
    expect(settings.pieces[1].lines.length).toBe(2);
    expect(settings.activePieceId).toBe(newPiece!.id);

    // Move path_B from p1 to newPiece (p2)
    settings.activePieceId = "p1";
    settings.selectedPathId = "path_B";
    movePathToPiece("path_B", newPiece!.id);
    expect(settings.pieces[0].lines.length).toBe(0);
    expect(settings.pieces[1].lines.length).toBe(3);
    expect(settings.activePieceId).toBe(newPiece!.id);
  });
});

