import * as Engine from "@/views/prep-engine";
import { setupWorkspaceGestures } from "@/lib/workspace";
import type { PrepInteractionDeps } from "./prep-actions";

export function setupPrepInteractions(deps: PrepInteractionDeps) {
  const { preview, lineStyleList, vs, actions, updateLineStyleList } = deps;
  const { settings } = Engine;

  return setupWorkspaceGestures({
    workspace: preview,
    getState: () => vs,
    updateTransform: deps.updateTransform,
    isCustomDragging: () => Engine.settings.isDraggingOverlap
  }, {
    onPointerDown: (e) => {
      const target = e.target as SVGElement;


      if (settings.isDraggingOverlap) {
        vs.overlapDragStart = { 
          x: e.clientX, 
          y: e.clientY, 
          h: Math.round(settings.currentHorizontalMargin), 
          v: Math.round(settings.currentVerticalMargin), 
          o: Math.round(settings.currentOverlap) 
        };
      }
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
        
        const conversion = settings.overlapUnit === 'in' ? 72 : settings.overlapUnit === 'cm' ? 72 / 2.54 : 1;
        const displayVal = Number((newVal / conversion).toFixed(2)).toString();
        
        if (hInput) hInput.value = displayVal;
        if (vInput) vInput.value = displayVal;
        if (oInput) oInput.value = displayVal;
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

      if (settings.isDraggingOverlap) {
        settings.isDraggingOverlap = false; // Reset mode after release
        actions.refreshView();
      }
    }
  });
}
