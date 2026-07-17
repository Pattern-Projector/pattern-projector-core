import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";

export type AlterToolMode = "select" | "slash" | "spread";
export type SpreadStep = "none" | "pivot" | "spread";
export type SpreadUnit = "cm" | "in";
export type SpreadDirection = "add" | "remove";

export interface AlterState {
  activeTool: AlterToolMode;
  spreadStep: SpreadStep;
  spreadAmount: number;
  spreadUnit: SpreadUnit;
  spreadDirection: SpreadDirection;
}

export interface AlterActions {
  setTool: (tool: AlterToolMode) => void;
  isolateSelection: () => void;
  applySpread: (amount: number, unit: SpreadUnit, direction: SpreadDirection) => void;
  exportSvg: () => void;
  done: () => void;
}

export function renderAlterToolbar(
  state: AlterState,
  actions: AlterActions,
) {
  const tabs: ToolbarTab[] = [
    {
      id: "select",
      label: "Select",
      icon: "highlight_alt",
      active: state.activeTool === "select",
      onclick: () => actions.setTool("select"),
    },
    {
      id: "slash",
      label: "Slash",
      icon: "content_cut",
      active: state.activeTool === "slash",
      onclick: () => actions.setTool("slash"),
    },
    {
      id: "spread",
      label: "Spread",
      icon: "open_with",
      active: state.activeTool === "spread",
      onclick: () => actions.setTool("spread"),
    },
  ];

  const instructions =
    state.activeTool === "select"
      ? "Draw a loop around lines to isolate a pattern piece."
      : state.activeTool === "slash"
      ? "Draw a line across the selected piece to slash it."
      : state.spreadStep === "none"
      ? "Click anywhere on the slash line to set the pivot point."
      : state.spreadStep === "pivot"
      ? "Click elsewhere on the slash line to set the spread point."
      : "Enter an amount and click Apply.";

  const contentItems: (HTMLElement | string)[] = [
    el("div", { class: "tool-instructions", style: "padding: 0.5rem 1rem; color: var(--text-secondary);" }, [instructions]),
  ];

  if (state.activeTool === "select") {
    contentItems.push(
      el("button", {
        class: "md-btn primary",
        onclick: () => actions.isolateSelection(),
        style: "margin: 0 1rem 0.5rem; height: 36px; padding: 0 16px;",
      }, [
        el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem; margin-right: 4px;" }, ["visibility_off"]),
        "Isolate Piece"
      ])
    );
  } else if (state.activeTool === "spread" && state.spreadStep === "spread") {
    const amountInput = el("input", {
      id: "spread-amount-input",
      type: "number",
      value: String(state.spreadAmount),
      min: "0",
      step: "0.1",
      class: "technical-input toolbar-input",
      style: "width: 70px;",
      oninput: (e: Event) => {
        const val = parseFloat((e.target as HTMLInputElement).value) || 0;
        state.spreadAmount = val;
        localStorage.setItem("spreadAmount", String(val));
      }
    }, []) as HTMLInputElement;

    const unitSelect = el("select", {
      class: "technical-input toolbar-input",
      style: "width: 64px;",
      onchange: (e: Event) => {
        const val = (e.target as HTMLSelectElement).value as SpreadUnit;
        state.spreadUnit = val;
        localStorage.setItem("spreadUnit", val);
      }
    }, [
      el("option", { value: "cm", ...(state.spreadUnit === "cm" ? { selected: true } : {}) }, ["cm"]),
      el("option", { value: "in", ...(state.spreadUnit === "in" ? { selected: true } : {}) }, ["in"]),
    ]) as HTMLSelectElement;

    const dirSelect = el("select", {
      class: "technical-input toolbar-input",
      style: "width: 100px;",
      onchange: (e: Event) => {
        const val = (e.target as HTMLSelectElement).value as SpreadDirection;
        state.spreadDirection = val;
        localStorage.setItem("spreadDirection", val);
      }
    }, [
      el("option", { value: "add", ...(state.spreadDirection === "add" ? { selected: true } : {}) }, ["Add"]),
      el("option", { value: "remove", ...(state.spreadDirection === "remove" ? { selected: true } : {}) }, ["Remove"]),
    ]) as HTMLSelectElement;

    contentItems.push(
      el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.75rem; flex-wrap: wrap;" }, [
        amountInput,
        unitSelect,
        dirSelect,
        el("button", {
          class: "md-btn primary",
          style: "height: 36px; padding: 0 16px;",
          onclick: () => actions.applySpread(
            parseFloat(amountInput.value) || 0,
            unitSelect.value as SpreadUnit,
            dirSelect.value as SpreadDirection,
          ),
        }, ["Apply"]),
      ])
    );
  }

  if (state.activeTool === "spread") {
    contentItems.push(
      el("div", { style: "padding: 0 1rem 0.75rem;" }, [
        el("button", {
          class: "md-btn",
          style: "height: 36px; padding: 0 16px; gap: 6px;",
          onclick: () => actions.exportSvg(),
        }, [
          el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem;" }, ["download"]),
          "Export SVG",
        ]),
      ])
    );
  }

  return renderTabbedToolbar(tabs, contentItems as HTMLElement[]);
}
