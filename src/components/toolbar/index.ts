import { el } from "@/lib/dom";
import { state } from "@/state";
import "@/components/toolbar/index.css";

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
  const contentArray = Array.isArray(content) ? content : [content];
  const actionsArray = globalActions ? (Array.isArray(globalActions) ? globalActions : [globalActions]) : [];

  // Split promotion: content stays centered, actions move right
  state.headerToolbar = el("div", { class: "toolbar-header-promotion" }, contentArray);
  state.headerActions = actionsArray;

  return el("div", { class: "app-toolbar" });
}

/**
 * Renders a toolbar with a tab selector at the top, followed by the content and global actions.
 */
export function renderTabbedToolbar(tabs: ToolbarTab[], content: HTMLElement | HTMLElement[], globalActions?: HTMLElement | HTMLElement[]) {
  const tabsEl = el("div", { class: "toolbar-tabs" }, tabs.map(tab => 
    el("button", { 
      class: `tab-btn ${tab.active ? "active" : ""}`,
      onclick: tab.onclick
    }, [
      tab.icon ? el("span", { class: "material-symbols-rounded" }, [tab.icon]) : "",
      el("span", { class: "tab-label" }, [tab.label])
    ])
  ));
  
  const actionsArray = globalActions ? (Array.isArray(globalActions) ? globalActions : [globalActions]) : [];

  // Split promotion: tabs stay centered, actions move right
  state.headerToolbar = el("div", { class: "toolbar-header-promotion" }, [tabsEl]);
  state.headerActions = actionsArray;

  const scrollContainer = el("div", { class: "toolbar-menu-content" }, Array.isArray(content) ? content : [content]);

  const updateMask = () => {
    const isAtStart = scrollContainer.scrollLeft <= 0;
    // Use a 2px threshold to account for rounding errors in scroll positioning
    const isAtEnd = scrollContainer.scrollLeft + scrollContainer.clientWidth >= scrollContainer.scrollWidth - 2;

    if (scrollContainer.scrollWidth <= scrollContainer.clientWidth) {
      scrollContainer.style.maskImage = 'none';
      scrollContainer.style.webkitMaskImage = 'none';
    } else if (isAtStart) {
      scrollContainer.style.maskImage = 'linear-gradient(to right, black calc(100% - 2rem), transparent)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, black calc(100% - 2rem), transparent)';
    } else if (isAtEnd) {
      scrollContainer.style.maskImage = 'linear-gradient(to right, transparent, black 2rem)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, transparent, black 2rem)';
    } else {
      scrollContainer.style.maskImage = 'linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent)';
      scrollContainer.style.webkitMaskImage = 'linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent)';
    }
  };

  scrollContainer.addEventListener('scroll', updateMask, { passive: true });
  // Initial check must be deferred so the DOM elements have layout
  setTimeout(updateMask, 0);
  // Also observe resize to re-check if overflowing
  new ResizeObserver(updateMask).observe(scrollContainer);

  return el("div", { class: "app-toolbar" }, [
    el("div", { class: "toolbar-section" }, [
      scrollContainer
    ])
  ]);
}
