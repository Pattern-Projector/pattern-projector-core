import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import { renderTabbedToolbar, ToolbarTab } from "@/components/toolbar";

export type AlterToolMode = "select" | "slash" | "spread";

export interface AlterState {
  activeTool: AlterToolMode;
}

export interface AlterActions {
  setTool: (tool: AlterToolMode) => void;
  isolateSelection: () => void;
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
        ? "Draw a loop around lines to isolate a pattern piece."
        : state.activeTool === "slash"
        ? "Draw a line across the selected piece to slash it."
        : "Select a pivot point on the slash line, then drag to spread.",
    ]),
  ];

  const globalControls: HTMLElement[] = [];
  if (state.activeTool === "select") {
    globalControls.push(
      el(
        "button",
        {
          class: "md-btn primary",
          onclick: () => actions.isolateSelection(),
          style: "margin-left: auto; height: 36px; padding: 0 16px;",
        },
        [
          el("span", { class: "material-symbols-rounded", style: "font-size: 1.1rem; margin-right: 4px;" }, ["visibility_off"]),
          "Isolate Piece"
        ]
      )
    );
  }

  return renderTabbedToolbar(tabs, content, globalControls);
}
