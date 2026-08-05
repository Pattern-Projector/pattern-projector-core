import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { renderStepper } from "@/components/stepper";
import { renderDropdown } from "@/components/dropdown";
import type { ProjectSettings } from "@/views/project-engine";

export interface DraftingToolbarActions {
  onSetMode: (mode: "none" | "rectangle") => void;
  onAddRectangleAtCenter: (w: string, h: string, unit: "in" | "cm") => void;
  onUpdateRectangleDimensions: (w: string, h: string) => void;
  onUpdateRectangleUnit: (unit: "in" | "cm") => void;
  onDeleteRectangle: () => void;
}

export function renderDraftingToolbar(s: ProjectSettings, actions: DraftingToolbarActions): HTMLElement {
  const container = el("div", { class: "line-settings-toolbar", style: `display: ${s.showDraftingToolbar && !s.isCalibrating ? "flex" : "none"}` });

  const rectBtn = el("button", {
    class: `btn-ghost ${s.draftingMode === "rectangle" ? "active" : ""}`,
    title: t("Core.rectangle") || "Rectangle",
    onclick: () => actions.onSetMode(s.draftingMode === "rectangle" ? "none" : "rectangle")
  }, [el("span", { class: "material-symbols-rounded" }, ["crop_square"])]);

  container.append(rectBtn);

  if (s.selectedRectangleIndex >= 0) {
    const rect = s.rectangles[s.selectedRectangleIndex];
    const rectW = rect.w / 96 * (rect.unit === "cm" ? 2.54 : 1);
    const rectH = rect.h / 96 * (rect.unit === "cm" ? 2.54 : 1);

    const wStepper = renderStepper(rectW, 0.1, null, (val) => {
      actions.onUpdateRectangleDimensions(val.toString(), "");
    }, 0.1);

    const hStepper = renderStepper(rectH, 0.1, null, (val) => {
      actions.onUpdateRectangleDimensions("", val.toString());
    }, 0.1);

    const delBtn = el("button", {
      class: "btn-ghost",
      title: t("Core.delete") || "Delete",
      onclick: () => actions.onDeleteRectangle()
    }, [el("span", { class: "material-symbols-rounded" }, ["delete"])]);

    const unitDropdown = renderDropdown(
      [
        { value: "in", label: "in" },
        { value: "cm", label: "cm" }
      ],
      rect.unit,
      (val) => actions.onUpdateRectangleUnit(val as "in" | "cm")
    );

    container.append(
      el("div", { class: "control-group" }, [
        el("label", {}, [t("Header.width") || "W:"]),
        wStepper
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, [t("Header.height") || "H:"]),
        hStepper
      ]),
      unitDropdown,
      delBtn
    );
  } else if (s.draftingMode === "rectangle") {
    // Mode is rectangle, no selection. Show inputs to add at center.
    let addW = 10;
    let addH = 10;
    let addUnit = s.unit;
    
    const wStepper = renderStepper(addW, 0.1, null, (val) => { addW = val; }, 0.1);
    const hStepper = renderStepper(addH, 0.1, null, (val) => { addH = val; }, 0.1);
    
    const unitDropdown = renderDropdown(
      [
        { value: "in", label: "in" },
        { value: "cm", label: "cm" }
      ],
      addUnit,
      (val) => { addUnit = val as "in" | "cm"; }
    );

    const addBtn = el("button", {
      class: "btn-primary",
      onclick: () => {
        actions.onAddRectangleAtCenter(addW.toString(), addH.toString(), addUnit);
      }
    }, [t("Core.add") || "Add"]);

    container.append(
      el("div", { class: "control-group" }, [
        el("label", {}, [t("Header.width") || "W:"]),
        wStepper
      ]),
      el("div", { class: "control-group" }, [
        el("label", {}, [t("Header.height") || "H:"]),
        hStepper
      ]),
      unitDropdown,
      addBtn
    );
  }

  return container;
}
