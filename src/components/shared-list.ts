import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";

export interface SharedListItem {
  id: string | number;
  visible?: boolean;
  bookmarked?: boolean;
}

export interface SharedListCallbacks<T extends SharedListItem> {
  getItems: () => T[];
  onItemChange: () => void;
  onHighlightItem?: (id: string | null) => void;
  renderItem: (item: T, list: HTMLElement, updateList: () => void) => void;
}

export function createSharedList<T extends SharedListItem>(
  callbacks: SharedListCallbacks<T>
) {
  let showAsGrid = true;
  const container = el("div", { class: "shared-tab-container" });
  const list = el("div", { class: "layer-list toolbar-menu-content shared-list-scrollable" });

  function render() {
    const savedScrollLeft = list.scrollLeft;
    const savedScrollTop = list.scrollTop;
    container.className = `shared-tab-container ${showAsGrid ? "grid-layout" : ""}`;
    list.className = `layer-list toolbar-menu-content ${showAsGrid ? "grid-layout" : "shared-list-scrollable"}`;
    container.innerHTML = "";
    list.innerHTML = "";
    const items = callbacks.getItems();
    
    if (items.length === 0) {
      container.appendChild(el("div", { 
        style: "padding: 0.5rem; color: var(--text-muted); font-style: italic; font-size: 0.85rem;" 
      }, [t("LayerMenu.noLayers")])); // fallback message
      return;
    }

    const anyVisible = items.some((item) => item.visible !== false);
    
    const toggleAllBtn = el("button", { 
      class: "btn-ghost icon-only",
      title: anyVisible ? t("LayerMenu.hideAll") : t("LayerMenu.showAll"),
      onclick: () => { 
        if (callbacks.onHighlightItem) callbacks.onHighlightItem(null);

        const target = !anyVisible;
        items.forEach((item) => (item.visible = target)); 
        render(); callbacks.onItemChange();
      } 
    }, [el("span", { class: "material-symbols-rounded" }, [anyVisible ? "visibility_off" : "visibility"])]);

    const isIsolateActive = items.length > 0 && items.every((item) => (item.visible !== false) === !!item.bookmarked);

    const isolatePinnedBtn = el("button", {
      class: "btn-ghost icon-only",
      title: isIsolateActive ? "Show All" : "Show Bookmarked",
      onclick: () => {
        if (callbacks.onHighlightItem) callbacks.onHighlightItem(null);

        if (isIsolateActive) {
          items.forEach((item) => (item.visible = true));
        } else {
          items.forEach((item) => {
            item.visible = !!item.bookmarked;
          });
        }
        render();
        callbacks.onItemChange();
      }
    }, [el("span", { class: "material-symbols-rounded" }, [isIsolateActive ? "bookmark_border" : "bookmark_added"])]);

    const toggleGridBtn = el("button", {
      class: "btn-ghost icon-only",
      title: showAsGrid ? "Scroll Row" : "Grid View",
      onclick: () => {
        showAsGrid = !showAsGrid;
        render();
      }
    }, [el("span", { class: "material-symbols-rounded" }, [showAsGrid ? "view_carousel" : "grid_view"])]);

    const stickyControls = el("div", { class: "shared-sticky-controls" }, [
      toggleAllBtn,
      isolatePinnedBtn,
      toggleGridBtn
    ]);

    container.appendChild(stickyControls);
    container.appendChild(list);
    
    items.forEach((item) => {
      callbacks.renderItem(item, list, render);
    });

    if (!showAsGrid) {
      list.scrollLeft = savedScrollLeft;
    } else {
      list.scrollTop = savedScrollTop;
    }
  }

  // Initial render
  render();

  return {
    container,
    list,
    update: render
  };
}
