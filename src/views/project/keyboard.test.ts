import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { setupKeyboard } from "./keyboard";
import type { ProjectInteractionContext } from "./interaction";
import * as Engine from "@/views/project/engine";

describe("setupKeyboard", () => {
  let container: HTMLElement;
  let ctx: ProjectInteractionContext;
  let cleanup: () => void;

  beforeEach(() => {
    container = document.createElement("div");
    container.className = "view-project";
    document.body.appendChild(container);

    ctx = {
      elements: {
        container,
        workspace: document.createElement("div"),
        magnifier: document.createElement("div"),
        magContent: document.createElement("div"),
        crosshair: document.createElement("div"),
        guidelinesSvg: document.createElementNS("http://www.w3.org/2000/svg", "svg"),
        draftingSvg: document.createElementNS("http://www.w3.org/2000/svg", "svg")
      },
      state: {
        isPanning: false,
        startPan: { x: 0, y: 0 },
        invCal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        panRequestRef: null,
        drawRequestRef: null,
        dragLineIndex: -1,
        dragHandleIndex: -1,
        dragRectIndex: -1,
        dragRectHandleIndex: -1,
        isShiftKey: false,
        isDrawingNewLine: false
      },
      callbacks: {
        updateTransform: vi.fn(),
        refreshView: vi.fn(),
        getStitchedDimensions: vi.fn().mockReturnValue({ totalW: 1000, totalH: 800, isSVG: false })
      }
    };

    Engine.resetSession();
    Engine.settings.isCalibrating = false;
    Engine.settings.unit = "in";
    cleanup = setupKeyboard(ctx);
  });

  afterEach(() => {
    cleanup();
    container.remove();
  });

  const sendKey = (key: string, shiftKey = false, target: HTMLElement = container) => {
    const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true });
    Object.defineProperty(event, "target", { value: target, enumerable: true });
    container.dispatchEvent(event);
  };

  it("handles basic transform shortcuts (r, h, v, c, m, z, w, d)", () => {
    expect(Engine.settings.rotation).toBe(0);
    sendKey("r");
    expect(Engine.settings.rotation).toBe(90);

    expect(Engine.settings.flipH).toBe(false);
    sendKey("h");
    expect(Engine.settings.flipH).toBe(true);

    expect(Engine.settings.flipV).toBe(false);
    sendKey("v");
    expect(Engine.settings.flipV).toBe(true);

    sendKey("c");
    expect(Engine.settings.rotation).toBe(0);
    expect(Engine.settings.flipH).toBe(false);
    expect(Engine.settings.flipV).toBe(false);

    expect(Engine.settings.isMagnifying).toBe(false);
    sendKey("m");
    expect(Engine.settings.isMagnifying).toBe(true);

    expect(Engine.settings.isZoomedOut).toBe(false);
    sendKey("z");
    expect(Engine.settings.isZoomedOut).toBe(true);

    expect(Engine.settings.showLineSettings).toBe(false);
    sendKey("w");
    expect(Engine.settings.showLineSettings).toBe(true);

    expect(Engine.settings.showDraftingToolbar).toBe(false);
    sendKey("d");
    expect(Engine.settings.showDraftingToolbar).toBe(true);

    Engine.settings.showMovement = false;
    sendKey("p");
    expect(Engine.settings.showMovement).toBe(true);
    sendKey("p");
    expect(Engine.settings.showMovement).toBe(false);
  });

  it("handles panning with arrow keys and fast panning with shift", () => {
    Engine.settings.panX = 0;
    Engine.settings.panY = 0;

    sendKey("ArrowRight");
    expect(Engine.settings.panX).toBe(1 / 8);

    sendKey("ArrowDown");
    expect(Engine.settings.panY).toBe(1 / 8);

    sendKey("ArrowLeft", true);
    expect(ctx.state.isShiftKey).toBe(true);
    expect(Engine.settings.panX).toBeCloseTo(-7 / 8);
  });

  it("handles drafting tool numbers (1, 2, 3) when drafting toolbar is active", () => {
    Engine.settings.showDraftingToolbar = true;

    sendKey("1");
    expect(Engine.settings.draftingMode).toBe("rectangle");

    sendKey("2");
    expect(Engine.settings.draftingMode).toBe("line");

    sendKey("3");
    expect(Engine.settings.draftingMode).toBe("text");
  });

  it("handles Escape to cancel / deselect", () => {
    Engine.settings.showDraftingToolbar = true;
    Engine.settings.draftingMode = "rectangle";
    Engine.settings.selectedRectangleIndex = 0;

    sendKey("Escape");
    expect(Engine.settings.showDraftingToolbar).toBe(false);
    expect(Engine.settings.draftingMode).toBe("none");
    expect(Engine.settings.selectedRectangleIndex).toBe(-1);
  });

  it("handles Delete / Backspace for guidelines and drafted elements", () => {
    Engine.settings.showGuideline = true;
    Engine.settings.lines = [
      { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], unit: "in", distance: "1", angle: "0", arrowEndIndex: 1 }
    ];
    Engine.settings.selectedLineIndex = 0;

    sendKey("Delete");
    expect(Engine.settings.lines.length).toBe(0);

    Engine.settings.showGuideline = false;
    Engine.settings.rectangles = [
      { x: 0, y: 0, w: 10, h: 10, unit: "in" }
    ];
    Engine.settings.selectedRectangleIndex = 0;

    sendKey("Backspace");
    expect(Engine.settings.rectangles.length).toBe(0);
  });

  it("ignores key events when typing inside input elements", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);

    const initialRotation = Engine.settings.rotation;
    sendKey("r", false, input);
    expect(Engine.settings.rotation).toBe(initialRotation);

    input.remove();
  });
});
