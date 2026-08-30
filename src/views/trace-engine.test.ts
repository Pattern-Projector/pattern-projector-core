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
    recordSnapshot(preDragSnapshot);

    undo();
    expect(settings.lines).toEqual([{ x1: 1, y1: 1, x2: 2, y2: 2 }]);
  });
});
