import * as Engine from "@/views/project-engine";
import type { ProjectInteractionContext } from "./project-interaction";
import * as Actions from "./project-actions";

export function setupKeyboard(ctx: ProjectInteractionContext) {
  const { elements: { container }, state: vs, callbacks: { updateTransform } } = ctx;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      vs.isShiftKey = true;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (Engine.settings.isCalibrating) return;
    
    const key = e.key.toLowerCase();
    if (key === "r") Actions.rotate(ctx);
    if (key === "h") Actions.flipH(ctx);
    if (key === "v") Actions.flipV(ctx);
    if (key === "c") Actions.recenter(ctx);
    if (key === "l") Actions.toggleGuideline(ctx);
    if (key === "m") Actions.toggleMagnify(ctx);
    if (key === "z") Actions.toggleZoomOut(ctx);

    const moveAmount = Engine.settings.unit === "in" ? 1 / 8 : (1 / 8) * 2.54; // 1/8 inch converted to current units
    if (key === "arrowup") {
      Engine.settings.panY -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowdown") {
      Engine.settings.panY += moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowleft") {
      Engine.settings.panX -= moveAmount;
      updateTransform();
      e.preventDefault();
    } else if (key === "arrowright") {
      Engine.settings.panX += moveAmount;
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
