import { el } from "@/lib/dom";
import "@/components/toolbar.css";

export interface ToolbarTab {
  id: string;
  label: string;
  icon?: string;
  active: boolean;
  onclick: () => void;
}

/**
 * Renders a standard toolbar with a content area and optional global actions on the right.
 */
export function renderToolbar(content: HTMLElement | HTMLElement[], globalActions?: HTMLElement | HTMLElement[]) {
  return el("div", { class: "app-toolbar" }, [
    el("div", { class: "toolbar-section" }, [
      el("div", { class: "toolbar-menu-content" }, Array.isArray(content) ? content : [content]),
      globalActions ? el("div", { class: "global-controls-group" }, Array.isArray(globalActions) ? globalActions : [globalActions]) : ""
    ])
  ]);
}

/**
 * Renders a toolbar with a tab selector at the top, followed by the content and global actions.
 */
export function renderTabbedToolbar(tabs: ToolbarTab[], content: HTMLElement | HTMLElement[], globalActions?: HTMLElement | HTMLElement[]) {
  return el("div", { class: "app-toolbar" }, [
    el("div", { class: "toolbar-tabs" }, tabs.map(tab => 
      el("button", { 
        class: `tab-btn ${tab.active ? "active" : ""}`,
        onclick: tab.onclick
      }, [
        tab.icon ? el("span", { class: "material-symbols-rounded" }, [tab.icon]) : "",
        tab.label
      ])
    )),
    el("div", { class: "toolbar-section" }, [
      el("div", { class: "toolbar-menu-content" }, Array.isArray(content) ? content : [content]),
      globalActions ? el("div", { class: "global-controls-group" }, Array.isArray(globalActions) ? globalActions : [globalActions]) : ""
    ])
  ]);
}
