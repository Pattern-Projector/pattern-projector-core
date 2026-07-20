import { el } from "@/lib/dom";
import { ProjectSettings, Line } from "@/views/project-engine";

export interface GuidelineToolbarActions {
  onDeleteLine: () => void;
  onAlignToCenter: () => void;
  onFlipAlong: () => void;
  onTranslatePatternByLine: () => void;
  onUpdateLineDistance: (val: string) => void;
  onUpdateLineAngle: (val: string) => void;
  getTransformedLineAngle: (line: Line) => number;
}

export function renderGuidelineToolbar(
  settings: ProjectSettings,
  actions: GuidelineToolbarActions
) {
  if (!settings.showGuideline || settings.selectedLineIndex < 0 || settings.isCalibrating) {
    return el("div", { style: "display: none" });
  }

  const selectedLine = settings.lines[settings.selectedLineIndex];
  
  const distanceInput = el("input", {
    type: "text",
    value: selectedLine.distance,
    class: "toolbar-input distance-input",
    style: "width: 70px; margin-left: 0.5rem; text-align: center; border: 1px solid var(--border-main); background: var(--bg-main); color: var(--text-main); border-radius: 4px;",
    onchange: (e: Event) => {
      const val = (e.target as HTMLInputElement).value;
      actions.onUpdateLineDistance(val);
    }
  }) as HTMLInputElement;

  const angleInput = el("input", {
    type: "text",
    value: actions.getTransformedLineAngle(selectedLine).toString(),
    class: "toolbar-input angle-input",
    style: "width: 50px; margin-left: 0.5rem; text-align: center; border: 1px solid var(--border-main); background: var(--bg-main); color: var(--text-main); border-radius: 4px;",
    onchange: (e: Event) => {
      const val = (e.target as HTMLInputElement).value;
      actions.onUpdateLineAngle(val);
    }
  }) as HTMLInputElement;

  return el("div", { class: "line-settings-toolbar guideline-toolbar" }, [
    el("div", { class: "toolbar-text", style: "display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 0.8rem; line-height: 1; margin-right: 0.5rem;" }, [
      el("span", { style: "font-weight: bold;" }, [settings.lines.length.toString()]),
      el("span", {}, [settings.lines.length === 1 ? "line" : "lines"]),
    ]),
    el("button", {
      class: "btn-ghost",
      title: "Delete Line",
      onclick: () => actions.onDeleteLine()
    }, [el("span", { class: "material-symbols-rounded" }, ["delete"])]),
    el("button", {
      class: "btn-ghost",
      title: "Align to Center",
      onclick: () => actions.onAlignToCenter()
    }, [el("svg", { width: "24", height: "24", viewBox: "0 -960 960 960", style: "fill: currentColor; stroke: currentColor;" }, [
      el("path", { d: "m621-321-160-160 56-56 64 64v-7c0-66.667-23.5-123.33-70.5-170s-104.17-70-171.5-70c-17.333 0-34.333 2-51 6s-33 10-49 18l-60-60c25.333-14.667 51.333-25.667 78-33s54-11 82-11c89.333 0 165.33 31 228 93s94 137.67 94 227v7l64-64 56 56z" }),
      el("path", { d: "m179-187.12h602", "stroke-width": "83.761" })
    ])]),
    el("button", {
      class: "btn-ghost",
      title: "Flip Pattern Along Line",
      onclick: () => actions.onFlipAlong()
    }, [el("span", { class: "material-symbols-rounded", style: "transform: rotate(45deg);" }, ["flip"])]),
    el("button", {
      class: "btn-ghost",
      title: "Move Pattern by Line Length",
      onclick: () => actions.onTranslatePatternByLine()
    }, [el("svg", { width: "24", height: "24", viewBox: "0 -960 960 960", style: "fill: currentColor;" }, [
      el("path", { d: "m700-300-57-56 84-84H120v-80h607l-83-84 57-56 179 180-180 180Z" })
    ])]),
    el("div", { style: "display: flex; align-items: center; gap: 0.25rem; font-size: 0.9rem;" }, [
      distanceInput,
      el("span", {}, [selectedLine.unit]),
    ]),
    el("div", { style: "display: flex; align-items: center; gap: 0.25rem; font-size: 0.9rem;" }, [
      angleInput,
      el("span", {}, ["°"]),
    ])
  ]);
}
