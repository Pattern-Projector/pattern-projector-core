import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";

export type AlterToolMode = "select" | "slash" | "spread";
export type SpreadStep = "none" | "pivot" | "spread";

export interface AlterState {
  activeTool: AlterToolMode;
  spreadStep: SpreadStep;
  spreadAmount: number;
}

export interface AlterActions {
  setTool: (tool: AlterToolMode) => void;
  isolateSelection: () => void;
  applySpread: (amountMm: number) => void;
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
      : "Enter an amount and click Apply. Positive = spread, negative = overlap.";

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
    const input = el("input", {
      id: "spread-amount-input",
      type: "number",
      value: String(state.spreadAmount),
      step: "1",
      style: "width: 80px; height: 36px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text); font-size: 1rem;",
    }, []) as HTMLInputElement;
    contentItems.push(
      el("div", { style: "display: flex; align-items: center; gap: 8px; padding: 0 1rem 0.5rem;" }, [
        el("label", { for: "spread-amount-input", style: "color: var(--text-secondary); white-space: nowrap;" }, ["Spread (mm)"]),
        input,
        el("button", {
          class: "md-btn primary",
          style: "height: 36px; padding: 0 16px;",
          onclick: () => actions.applySpread(parseFloat(input.value) || 0),
        }, ["Apply"]),
      ])
    );
  }

  return renderTabbedToolbar(tabs, contentItems as HTMLElement[]);
}
