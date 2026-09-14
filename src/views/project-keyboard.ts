import * as Engine from "@/views/project-engine";
import type { ProjectInteractionContext } from "./project-interaction";
import * as Actions from "./project-actions";

export function setupKeyboard(ctx: ProjectInteractionContext) {
  const { elements: { container }, state: vs, callbacks: { updateTransform } } = ctx;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Shift" || e.shiftKey) {
      vs.isShiftKey = true;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable) return;
    if (Engine.settings.isCalibrating) return;
    
    const s = Engine.settings;
    if (e.key === "Escape") {
      Actions.cancelOrDeselect(ctx);
      e.preventDefault();
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      if (s.showGuideline && s.selectedLineIndex >= 0) {
        Actions.deleteLine(ctx);
        e.preventDefault();
        return;
      } else if (s.selectedRectangleIndex >= 0 || s.selectedDraftingLineIndex >= 0 || s.selectedDraftingTextIndex >= 0) {
        Actions.deleteSelected(ctx);
        e.preventDefault();
        return;
      }
    }

    const key = e.key.toLowerCase();

    if (s.showGuideline && s.selectedLineIndex >= 0) {
      if (key === "a") {
        Actions.alignToCenter(ctx);
        return;
      }
      if (key === "f") {
        Actions.flipAlong(ctx);
        return;
      }
      if (key === "t") {
        Actions.translatePatternByLine(ctx);
        return;
      }
    }

    if (s.showDraftingToolbar) {
      if (key === "1") {
        Actions.setDraftingMode(ctx, s.draftingMode === "rectangle" ? "none" : "rectangle");
        return;
      }
      if (key === "2") {
        Actions.setDraftingMode(ctx, s.draftingMode === "line" ? "none" : "line");
        return;
      }
      if (key === "3") {
        Actions.setDraftingMode(ctx, s.draftingMode === "text" ? "none" : "text");
        return;
      }
    }

    if (key === "r") Actions.rotate(ctx);
    if (key === "h") Actions.flipH(ctx);
    if (key === "v") Actions.flipV(ctx);
    if (key === "c") Actions.recenter(ctx);
    if (key === "l") Actions.toggleGuideline(ctx);
    if (key === "m") Actions.toggleMagnify(ctx);
    if (key === "z") Actions.toggleZoomOut(ctx);
    if (key === "w") Actions.toggleLineSettings(ctx);
    if (key === "d") Actions.toggleDraftingToolbar(ctx);

    const baseUnit = s.unit === "in" ? 1 : 2.54;
    const moveAmount = (vs.isShiftKey ? 1 : 1 / 8) * baseUnit;
    if (key === "arrowup") {
      s.panY -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowdown") {
      s.panY += moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowleft") {
      s.panX -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowright") {
      s.panX += moveAmount;
      updateTransform();
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      vs.isShiftKey = false;
    }
  };

  container.tabIndex = 0;
  container.onkeydown = onKeyDown;
  container.onkeyup = onKeyUp;
  
  return () => {
    container.onkeydown = null;
    container.onkeyup = null;
  };
}
