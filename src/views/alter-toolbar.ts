import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";

export type AlterToolMode = "select" | "slash" | "spread";

export interface AlterState {
  activeTool: AlterToolMode;
}

export interface AlterActions {
  setTool: (tool: AlterToolMode) => void;
  done: () => void;
  // Will add more actions later, e.g., 'applySlash', 'reset'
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

  const content = [
    el("div", { class: "tool-instructions", style: "padding: 1rem; color: var(--text-secondary);" }, [
      state.activeTool === "select"
        ? "Drag a selection box over lines to isolate a pattern piece."
        : state.activeTool === "slash"
        ? "Draw a line across the selected piece to slash it."
        : "Select a pivot point on the slash line, then drag to spread.",
    ]),
  ];

  const globalControls: HTMLElement[] = [];

  return renderTabbedToolbar(tabs, content, globalControls);
}
