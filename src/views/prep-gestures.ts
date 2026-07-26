import * as Engine from "@/views/prep-engine";
import { setupGestures } from "@/lib/gestures";
import { applyZoom, type PrepInteractionDeps } from "./prep-actions";

export function updateCursor(deps: PrepInteractionDeps) {
  if (Engine.settings.isDraggingOverlap) {
    deps.preview.style.cursor = "move";
  } else {
    deps.preview.style.cursor = deps.vs.isPanning ? "grabbing" : "grab";
  }
}

export function setupPrepInteractions(deps: PrepInteractionDeps) {
  const { preview, lineStyleList, vs, actions, updateLineStyleList } = deps;
  const { settings } = Engine;

  return setupGestures({
    element: preview,
    onZoom: (zoomDelta, midX, midY) => {
      applyZoom(deps, vs.zoomScale * zoomDelta, midX, midY);
    },
    onPan: (dx, dy) => {
      vs.panX += dx;
      vs.panY += dy;
      deps.updateTransform();
    },
    onPointerDown: (e) => {
      if (settings.isDraggingOverlap) {
        vs.overlapDragStart = { 
          x: e.clientX, 
          y: e.clientY, 
          h: Math.round(settings.currentHorizontalMargin), 
          v: Math.round(settings.currentVerticalMargin), 
          o: Math.round(settings.currentOverlap) 
        };
        vs.isPanning = false;
      } else {
        vs.isPanning = true;
      }
      updateCursor(deps);
    },
    onDrag: (e, dx, dy) => {
      if (settings.isDraggingOverlap) {
        // Use total displacement relative to start position instead of delta for smoother dragging
        const totalDx = (vs.overlapDragStart.x - e.clientX) / vs.zoomScale;
        const totalDy = (vs.overlapDragStart.y - e.clientY) / vs.zoomScale;
        const delta = Math.abs(totalDx) > Math.abs(totalDy) ? totalDx : totalDy;
        const newVal = Math.max(0, Math.round(vs.overlapDragStart.o + delta));

        settings.currentHorizontalMargin = newVal;
        settings.currentVerticalMargin = newVal;
        settings.currentOverlap = newVal;

        actions.updateGridLayout(false);

        // Update toolbar inputs directly
        const hInput = document.querySelector(".h-margin-group .stepper-input") as HTMLInputElement;
        const vInput = document.querySelector(".v-margin-group .stepper-input") as HTMLInputElement;
        const oInput = document.querySelector(".overlap-group .stepper-input") as HTMLInputElement;
        
        if (hInput) hInput.value = newVal.toString();
        if (vInput) vInput.value = newVal.toString();
        if (oInput) oInput.value = newVal.toString();
        return false; // Prevent panning
      }
    },
    onPointerUp: (e, clickDist) => {
      if (clickDist < 5 && vs.activeTab === "styles") {
        const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement;
        const targetElement = el?.closest("[data-style-group-id]") as HTMLElement;
        const styleGroupId = targetElement?.getAttribute("data-style-group-id")?.replace("#", "");
        if (styleGroupId) {
          const styles = Engine.cachedPrepData?.lineStyles || [];
          const groupStyles = styles.filter((s: any) => s.id.split(":::")[0].replace("#", "") === styleGroupId);
          if (groupStyles.length > 0) {
            const anyBookmarked = groupStyles.some((s: any) => s.bookmarked);
            groupStyles.forEach((s: any) => {
              s.bookmarked = !anyBookmarked;
              if (s.bookmarked) s.visible = true; // Bookmarked visible by default
            });
            updateLineStyleList();
            actions.triggerRender();
            setTimeout(() => {
              const chip = lineStyleList.querySelector(`.element-style-chip[data-style-group-id="${styleGroupId}"]`) as HTMLElement;
              if (chip) {
                chip.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
              }
            }, 50);
          }
        }
      }
      vs.isPanning = !settings.isDraggingOverlap;
      updateCursor(deps);
      if (settings.isDraggingOverlap) {
        settings.isDraggingOverlap = false; // Reset mode after release
        actions.refreshView();
      }
    }
  });
}
