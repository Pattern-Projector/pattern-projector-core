import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { settings, loadPatternSettings, saveSettings } from "./trace-engine";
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
