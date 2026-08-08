import { el } from "@/lib/dom";
import { createSharedList } from "./shared-list";

export interface Layer {
  id: string | number;
  name: string;
  visible?: boolean;
  bookmarked?: boolean;
}

export function createLayerList(
  getLayers: () => Layer[],
  onLayerChange: () => void
) {
  const sharedList = createSharedList<Layer>({
    getItems: getLayers,
    onItemChange: onLayerChange,
    renderItem: (l: Layer, list: HTMLElement, updateList: () => void) => {
      const chip = el("button", { 
        class: `layer-chip ${l.visible ? "active" : ""} ${l.bookmarked ? "bookmarked" : ""}`, 
        onclick: (e: MouseEvent) => { 
          e.stopPropagation();
          l.visible = !l.visible; 
          updateList(); 
          onLayerChange(); 
        } 
      }, [l.name]);

      const bookmarkBtn = el("span", {
        class: `material-symbols-rounded shared-bookmark-btn ${l.bookmarked ? "bookmarked" : ""}`,
        title: l.bookmarked ? "Unbookmark Layer" : "Bookmark Layer",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          l.bookmarked = !l.bookmarked;
          if (l.bookmarked) l.visible = true;
          updateList();
          onLayerChange();
        }
      }, [l.bookmarked ? "bookmark" : "bookmark_border"]);
      chip.appendChild(bookmarkBtn);
      
      chip.dataset.layerId = l.id.toString();
      list.appendChild(chip);
    }
  });

  return sharedList;
}
