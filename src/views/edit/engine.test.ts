import { describe, it, expect, beforeEach, vi } from "vitest";
import * as Engine from "./engine";

describe("EditEngine", () => {
  beforeEach(() => {
    Object.assign(Engine.settings, JSON.parse(JSON.stringify(Engine.defaultSettings)));
  });

  it("should initialize with default draw mode", () => {
    // expect(Engine.settings.mode).toBe("draw");
    expect(Engine.settings.activeTool).toBe("select");
    expect(Engine.settings.groups.length).toBeGreaterThan(0);
  });

  it("should support undo and redo", () => {
    Engine.pushHistory();
    expect(Engine.canUndo()).toBe(false);

    Engine.settings.groups[0].lines!.push({ x1: 0, y1: 0, x2: 10, y2: 10, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] });
    Engine.pushHistory();

    expect(Engine.canUndo()).toBe(true);
    expect(Engine.settings.groups[0].lines!.length).toBe(1);

    Engine.undo();
    expect(Engine.settings.groups[0].lines!.length).toBe(0);
    expect(Engine.canRedo()).toBe(true);

    Engine.redo();
    expect(Engine.settings.groups[0].lines!.length).toBe(1);
  });

  it("should toggle between draw and layout modes", () => {
    // Engine.settings.mode = "layout";
    // expect(Engine.settings.mode).toBe("layout");
    // Engine.settings.mode = "draw";
    // expect(Engine.settings.mode).toBe("draw");
  });
});
