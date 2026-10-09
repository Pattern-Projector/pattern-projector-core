import { state } from "@/state";
import * as PrepEngine from "@/views/import/engine";
import * as Engine from "@/views/project/engine";
import * as Actions from "./actions";
import { setupKeyboard } from "./keyboard";
import { setupProjectGestures } from "./gestures";

const IDLE_TIMEOUT = 8000;

export function setupIdleTimer(ctx: ProjectInteractionContext) {
  let timeoutId: number | null = null;
  let isIdle = false;

  const getHeaderContainer = () => document.getElementById("header-container");
  const { container } = ctx.elements;

  const setIdleState = (idle: boolean) => {
    const s = Engine.settings;
    const hasPattern = !!(state.currentFileName || (PrepEngine.cachedPrepData && PrepEngine.cachedPrepData.pageCount > 0));
    const isModalOpen = !!document.querySelector(".modal-backdrop, .sidebar-overlay");
    const isInputFocused = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    const shouldHide = idle && !s.isCalibrating && !s.isZoomedOut && hasPattern && !isModalOpen && !isInputFocused;

    const headerContainer = getHeaderContainer();

    if (shouldHide) {
      if (!isIdle) {
        isIdle = true;
        document.documentElement.classList.add("project-idle");
        container.classList.add("idle-hidden", "idle-cursor-none");
        if (headerContainer) headerContainer.classList.add("idle-hidden");
      }
    } else {
      if (isIdle) {
        isIdle = false;
        document.documentElement.classList.remove("project-idle");
        container.classList.remove("idle-hidden", "idle-cursor-none");
        if (headerContainer) headerContainer.classList.remove("idle-hidden");
      }
    }
  };

  const resetIdle = () => {
    setIdleState(false);
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    timeoutId = window.setTimeout(() => {
      setIdleState(true);
    }, IDLE_TIMEOUT);
  };

  resetIdle();

  const onActivity = () => {
    resetIdle();
  };

  window.addEventListener("pointermove", onActivity, { passive: true });
  window.addEventListener("pointerdown", onActivity, { passive: true });
  window.addEventListener("keydown", onActivity, { passive: true });
  window.addEventListener("input", onActivity, { passive: true });
  window.addEventListener("focusin", onActivity, { passive: true });
  window.addEventListener("wheel", onActivity, { passive: true });
  window.addEventListener("touchstart", onActivity, { passive: true });

  return {
    resetIdle,
    cleanup: () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      document.documentElement.classList.remove("project-idle");
      container.classList.remove("idle-hidden", "idle-cursor-none");
      const headerContainer = getHeaderContainer();
      if (headerContainer) headerContainer.classList.remove("idle-hidden");
      window.removeEventListener("pointermove", onActivity);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("input", onActivity);
      window.removeEventListener("focusin", onActivity);
      window.removeEventListener("wheel", onActivity);
      window.removeEventListener("touchstart", onActivity);
    }
  };
}

export interface ProjectInteractionContext {
  elements: {
    container: HTMLElement;
    workspace: HTMLElement;
    magnifier: HTMLElement;
    magContent: HTMLElement;
    crosshair: HTMLElement;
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
    dragDraftingLineIndex?: number;
    dragDraftingLineHandleIndex?: number;
    dragDraftingTextIndex?: number;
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
  const idleTimer = setupIdleTimer(ctx);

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
    setDraftingMode: (mode: "none" | "rectangle" | "line" | "text") => Actions.setDraftingMode(ctx, mode),
    deleteSelected: () => Actions.deleteSelected(ctx),
    addRectangleAtCenter: (w: string, h: string, unit?: "in" | "cm") => Actions.addRectangleAtCenter(ctx, w, h, unit),
    updateRectangleDimensions: (w: string, h: string) => Actions.updateRectangleDimensions(ctx, w, h),
    updateRectangleUnit: (unit: "in" | "cm") => Actions.updateRectangleUnit(ctx, unit),
    updateDraftingLineDimensions: (length: string, weight: string) => Actions.updateDraftingLineDimensions(ctx, length, weight),
    updateDraftingLineUnit: (unit: "in" | "cm") => Actions.updateDraftingLineUnit(ctx, unit),
    updateDraftingTextFontSize: (size: string) => Actions.updateDraftingTextFontSize(ctx, size),
    addDraftingTextAt: (x: number, y: number, text?: string) => Actions.addDraftingTextAt(ctx, x, y, text),
    updateDraftingTextContent: (text: string) => Actions.updateDraftingTextContent(ctx, text),
    toggleLineSettings: () => Actions.toggleLineSettings(ctx),
    cancelOrDeselect: () => Actions.cancelOrDeselect(ctx),
    toggleMagnify: () => Actions.toggleMagnify(ctx),
    toggleZoomOut: () => Actions.toggleZoomOut(ctx),
    resetIdle: () => idleTimer.resetIdle(),
    destroy: () => {
      idleTimer.cleanup();
      cleanupKeyboard();
      cleanupGestures();
    }
  };
}
