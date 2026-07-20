import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/prep-engine";
import { ToolbarActions } from "@/views/prep-toolbar";
import { setupGestures } from "@/lib/gestures";
import { getFlatRangeArray, compressRangeArray } from "@/lib/pagination";
import type { PrepViewState } from "@/views/prep";

export interface PrepInteractionDeps {
  vs: PrepViewState;
  preview: HTMLElement;
  pageGrid: HTMLElement;
  lineStyleList: HTMLElement;
  actions: ToolbarActions;
  updateTransform: () => void;
  updateLineStyleList: () => void;
}

export function handlePageAction(deps: PrepInteractionDeps, index: number, action: "delete" | "insert" | "fillLine", offset: number = 0) {
  const { settings } = Engine;
  const flat = getFlatRangeArray(settings.currentPageRange, settings.pageCount, settings.currentLineCount);
  if (action === "delete") {
    flat.splice(index, 1);
  } else {
    if (action === "fillLine") {
      flat.splice(index + 1, 0, ">");
    } else { // "insert" action
      const insertPos = Math.max(0, Math.min(flat.length, index + offset));
      flat.splice(insertPos, 0, "0");
    }
  }
  settings.currentPageRange = compressRangeArray(flat);
  // Manually update the toolbar input to reflect the changes
  const rangeInput = document.querySelector(".technical-input") as HTMLInputElement;
  if (rangeInput) rangeInput.value = settings.currentPageRange;
  deps.actions.triggerRender();
}

export function showPageMenu(deps: PrepInteractionDeps, index: number, e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  const existing = document.querySelector(".page-context-menu");
  if (existing) existing.remove();

  const { settings } = Engine;
  const isColFlow = settings.currentLineDirection === "column";
  const lineCount = settings.currentLineCount;

  const menu = el("div", { 
    class: "page-context-menu",
    style: `left: ${e.clientX}px; top: ${e.clientY}px;`
  }, [
    el("button", { class: "menu-item danger", onclick: () => handlePageAction(deps, index, "delete") }, [
      el("span", { class: "material-symbols-rounded" }, ["delete"]), "Delete Page"
    ]),
    el("div", { class: "page-divider" }),
    // Relative to visual grid
    el("button", { class: "menu-item", onclick: () => handlePageAction(deps, index, "insert", 0) }, [
      el("span", { class: "material-symbols-rounded" }, ["keyboard_tab_rtl"]), "Insert Blank Left/Before"
    ]),
    el("button", { class: "menu-item", onclick: () => handlePageAction(deps, index, "insert", 1) }, [
      el("span", { class: "material-symbols-rounded" }, ["keyboard_tab"]), "Insert Blank Right/After"
    ]),
    el("button", { class: "menu-item", onclick: () => {
      const offset = isColFlow ? -lineCount : -1;
      handlePageAction(deps, index, "insert", offset);
    } }, [
      el("span", { class: "material-symbols-rounded" }, ["arrow_upward"]), "Insert Blank Up"
    ]),
    el("button", { class: "menu-item", onclick: () => {
      const offset = isColFlow ? lineCount : 1;
      handlePageAction(deps, index, "insert", offset + 1);
    } }, [
      el("span", { class: "material-symbols-rounded" }, ["arrow_downward"]), "Insert Blank Down"
    ]),
    el("div", { class: "page-divider" }),
    el("button", { class: "menu-item", onclick: () => handlePageAction(deps, index, "fillLine") }, [
      el("span", { class: "material-symbols-rounded" }, ["last_page"]), t(`StitchMenu.fillLine.${settings.currentLineDirection}`)
    ]),
  ]);

  document.body.appendChild(menu);
  const close = () => { menu.remove(); document.removeEventListener("click", close); };
  setTimeout(() => document.addEventListener("click", close), 10);
}

export function fitToScreen(deps: PrepInteractionDeps) {
  const { preview, pageGrid, vs, updateTransform } = deps;
  const rect = preview.getBoundingClientRect();
  const gridW = pageGrid.scrollWidth, gridH = pageGrid.scrollHeight;
  if (gridW <= 0 || gridH <= 0 || rect.width <= 0 || rect.height <= 0) {
    requestAnimationFrame(() => fitToScreen(deps));
    return;
  }
  const padding = 40;
  let scale = Math.min((rect.width - padding) / gridW, (rect.height - padding) / gridH);
  
  // Ensure the pattern is at least 1/3 of the screen width even if it's very tall
  const minWidthScale = (rect.width * 0.33) / gridW;
  vs.zoomScale = Math.max(scale, minWidthScale, 0.05);

  vs.panX = (rect.width - gridW * vs.zoomScale) / 2; vs.panY = (rect.height - gridH * vs.zoomScale) / 2;
  updateTransform();
}

export function applyZoom(deps: PrepInteractionDeps, newScale: number, originX: number, originY: number) {
  const { vs, updateTransform } = deps;
  const clamped = Math.max(0.1, Math.min(20, newScale)), ratio = clamped / vs.zoomScale;
  vs.panX = originX - ratio * (originX - vs.panX); vs.panY = originY - ratio * (originY - vs.panY); vs.zoomScale = clamped;
  updateTransform();
}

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
