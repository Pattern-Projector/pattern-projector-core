import * as Engine from "@/views/project-engine";
import * as Actions from "./project-actions";
import { setupKeyboard } from "./project-keyboard";
import { setupProjectGestures } from "./project-gestures";

export interface ProjectInteractionContext {
  elements: {
    container: HTMLElement;
    workspace: HTMLElement;
    magnifier: HTMLElement;
    magContent: HTMLElement;
    guidelinesSvg: SVGElement;
    draftingSvg: SVGElement;
  };
  state: {
    isPanning: boolean;
    startPan: { x: number; y: number };
    invCal: Engine.Matrix3x3;
    panRequestRef: number | null;
    drawRequestRef: number | null;
    dragLineIndex: number;
    dragHandleIndex: number;
    dragRectIndex: number;
    dragRectHandleIndex: number;
    isShiftKey: boolean;
    isDrawingNewLine: boolean;
  };
  callbacks: {
    updateTransform: () => void;
    refreshView: () => void;
    getStitchedDimensions: () => { totalW: number; totalH: number; isSVG: boolean };
  };
}

export function setupProjectInteractions(ctx: ProjectInteractionContext) {
  const cleanupKeyboard = setupKeyboard(ctx);
  const cleanupGestures = setupProjectGestures(ctx);

  return {
    rotate: () => Actions.rotate(ctx),
    flipH: () => Actions.flipH(ctx),
    flipV: () => Actions.flipV(ctx),
    recenter: () => Actions.recenter(ctx),
    toggleGuideline: () => Actions.toggleGuideline(ctx),
    deleteLine: () => Actions.deleteLine(ctx),
    alignToCenter: () => Actions.alignToCenter(ctx),
    flipAlong: () => Actions.flipAlong(ctx),
    translatePatternByLine: () => Actions.translatePatternByLine(ctx),
    updateLineDistance: (val: string) => Actions.updateLineDistance(ctx, val),
    updateLineAngle: (val: string) => Actions.updateLineAngle(ctx, val),
    toggleDraftingToolbar: () => Actions.toggleDraftingToolbar(ctx),
    setDraftingMode: (mode: "none" | "rectangle") => Actions.setDraftingMode(ctx, mode),
    deleteRectangle: () => Actions.deleteRectangle(ctx),
    addRectangleAtCenter: (w: string, h: string, unit?: "in" | "cm") => Actions.addRectangleAtCenter(ctx, w, h, unit),
    updateRectangleDimensions: (w: string, h: string) => Actions.updateRectangleDimensions(ctx, w, h),
    updateRectangleUnit: (unit: "in" | "cm") => Actions.updateRectangleUnit(ctx, unit),
    toggleMagnify: () => Actions.toggleMagnify(ctx),
    toggleZoomOut: () => Actions.toggleZoomOut(ctx),
    destroy: () => {
      cleanupKeyboard();
      cleanupGestures();
    }
  };
}
