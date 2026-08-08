import { el } from "@/lib/dom";
import { openSettingsPopup } from "./style-list-popup";
import { createSharedList } from "./shared-list";

export interface LineStyle {
  id: string;
  type: "path" | "text" | "image";
  visible?: boolean;
  bookmarked?: boolean;
  fontSize?: number;
  width?: number;
  fontSizeOverride?: number;
  strokeWidthOverride?: number;
  fill?: string;
  stroke?: string;
  dash?: string;
}

export interface StyleListCallbacks {
  onStyleChange: () => void;
  onHighlightStyle: (styleGroupId: string | null) => void;
  onLiveUpdateStyle: (styleGroupId: string, isText: boolean, val: number) => void;
}

export function createStyleList(
  getStyles: () => LineStyle[],
  callbacks: StyleListCallbacks
) {
  const sharedList = createSharedList<LineStyle>({
    getItems: () => {
      const styles = getStyles();
      // Sort styles: images first, then by ID
      styles.sort((a, b) => {
        if (a.type === "image") return -1;
        if (b.type === "image") return 1;
        return a.id.localeCompare(b.id);
      });
      return styles;
    },
    onItemChange: callbacks.onStyleChange,
    onHighlightItem: callbacks.onHighlightStyle,
    renderItem: (s: LineStyle, list: HTMLElement, updateList: () => void) => {
      const chip = el("button", { 
        class: `layer-chip element-style-chip ${s.visible ? "active" : ""} ${s.bookmarked ? "bookmarked" : ""}`, 
        onclick: (e: MouseEvent) => { 
          e.stopPropagation();
          s.visible = !s.visible; 
          updateList(); 
          callbacks.onStyleChange(); 
        } 
      }, [el("div", { class: "line-sample" })]);

      const bookmarkBtn = el("span", {
        class: `material-symbols-rounded shared-bookmark-btn ${s.bookmarked ? "bookmarked" : ""}`,
        title: s.bookmarked ? "Unbookmark Style" : "Bookmark Style",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          s.bookmarked = !s.bookmarked;
          if (s.bookmarked) s.visible = true;
          updateList();
          callbacks.onStyleChange();
        }
      }, [s.bookmarked ? "bookmark" : "bookmark_border"]);
      chip.appendChild(bookmarkBtn);

      if (s.visible && (s.type === "text" || s.type === "path")) {
        const iconName = s.type === "text" ? "format_size" : "line_weight";
        const titleText = s.type === "text" ? "Change Font Size" : "Change Line Thickness";
        const settingsBtn = el("span", {
          class: "material-symbols-rounded style-settings-btn",
          title: titleText,
          onclick: (e: MouseEvent) => {
            e.stopPropagation();
            openSettingsPopup(s, settingsBtn, callbacks, () => {
              callbacks.onStyleChange();
            });
          }
        }, [iconName]);
        chip.appendChild(settingsBtn);
      }

      const sampleDiv = chip.querySelector(".line-sample") as HTMLElement;
      if (sampleDiv) {
        if (s.type === "path") {
          if (s.fill && (!s.stroke || s.stroke === "none")) {
            sampleDiv.innerHTML = `<svg width="30" height="20"><rect x="3" y="3" width="24" height="14" fill="${s.fill}" rx="2" /></svg>`;
          } else {
            const strokeWidth = s.strokeWidthOverride !== undefined ? s.strokeWidthOverride : (s.width || 2);
            sampleDiv.innerHTML = `<svg width="30" height="20"><line x1="0" y1="10" x2="30" y2="10" stroke="${s.stroke}" stroke-width="${strokeWidth}" stroke-dasharray="${s.dash}" /></svg>`;
          }
        } else if (s.type === "text") {
          const fontSize = s.fontSizeOverride !== undefined ? s.fontSizeOverride : (s.fontSize || 12);
          let displaySize = "0.7rem"; // Small
          if (fontSize > 24) displaySize = "1.2rem"; // Large
          else if (fontSize > 14) displaySize = "0.9rem"; // Medium
          
          const color = s.fill === 'currentColor' ? 'black' : s.fill;
          sampleDiv.innerHTML = `<span style="font-size: ${displaySize}; font-weight: 800; color: ${color};">ABC</span>`;
        } else if (s.type === "image") {
          sampleDiv.innerHTML = `<span class="material-symbols-rounded" style="font-size: 1.2rem; color: #475569;">image</span>`;
          chip.insertBefore(el("span", {}, ["Images"]), bookmarkBtn);
        }
      }

      const styleGroupId = s.id.split(":::")[0].replace("#", "");
      chip.setAttribute("data-style-group-id", styleGroupId);

      chip.addEventListener("mouseover", () => {
        callbacks.onHighlightStyle(styleGroupId);
      });
      chip.addEventListener("mouseout", () => {
        callbacks.onHighlightStyle(null);
      });
      chip.dataset.styleId = s.id;
      list.appendChild(chip);
    }
  });

  return sharedList;
}
