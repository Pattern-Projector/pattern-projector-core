import { el } from "@/lib/dom";
import { t } from "@/lib/i18n";
import { openSettingsPopup } from "./style-list-popup";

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
  let showStylesAsGrid = false;
  const container = el("div", { class: "style-tab-container" });
  const list = el("div", { class: "layer-list toolbar-menu-content style-list-scrollable" });

  function render() {
    const savedScrollLeft = list.scrollLeft;
    const savedScrollTop = list.scrollTop;
    container.className = `style-tab-container ${showStylesAsGrid ? "grid-layout" : ""}`;
    list.className = `layer-list toolbar-menu-content ${showStylesAsGrid ? "grid-layout" : "style-list-scrollable"}`;
    container.innerHTML = "";
    list.innerHTML = "";
    const styles = getStyles();
    if (styles.length === 0) return;

    const anyVisible = styles.some((s: any) => s.visible !== false);
    
    const toggleAllBtn = el("button", { 
      class: "btn-ghost icon-only",
      title: anyVisible ? t("LayerMenu.hideAll") : t("LayerMenu.showAll"),
      onclick: () => { 
        callbacks.onHighlightStyle(null);

        const target = !anyVisible;
        styles.forEach((s: any) => (s.visible = target)); 
        render(); callbacks.onStyleChange();
      } 
    }, [el("span", { class: "material-symbols-rounded" }, [anyVisible ? "visibility_off" : "visibility"])]);

    const isIsolateActive = styles.length > 0 && styles.every((s: any) => (s.visible !== false) === !!s.bookmarked);

    const isolatePinnedBtn = el("button", {
      class: "btn-ghost icon-only",
      title: isIsolateActive ? "Show All" : "Show Bookmarked",
      onclick: () => {
        callbacks.onHighlightStyle(null);

        if (isIsolateActive) {
          styles.forEach((s: any) => (s.visible = true));
        } else {
          styles.forEach((s: any) => {
            s.visible = !!s.bookmarked;
          });
        }
        render();
        callbacks.onStyleChange();
      }
    }, [el("span", { class: "material-symbols-rounded" }, [isIsolateActive ? "bookmark_added" : "bookmark_border"])]);

    const toggleGridBtn = el("button", {
      class: "btn-ghost icon-only",
      title: showStylesAsGrid ? "Scroll Row" : "Grid View",
      onclick: () => {
        showStylesAsGrid = !showStylesAsGrid;
        render();
      }
    }, [el("span", { class: "material-symbols-rounded" }, [showStylesAsGrid ? "view_carousel" : "grid_view"])]);

    const stickyControls = el("div", { class: "style-sticky-controls" }, [
      toggleAllBtn,
      isolatePinnedBtn,
      toggleGridBtn
    ]);

    container.appendChild(stickyControls);
    container.appendChild(list);
    
    // Sort styles: images first, then by ID
    styles.sort((a: any, b: any) => {
      if (a.type === "image") return -1;
      if (b.type === "image") return 1;
      return a.id.localeCompare(b.id);
    });



    styles.forEach((s: any) => {
      const chip = el("button", { 
        class: `layer-chip element-style-chip ${s.visible ? "active" : ""} ${s.bookmarked ? "bookmarked" : ""}`, 
        onclick: (e: MouseEvent) => { 
          e.stopPropagation();
          s.visible = !s.visible; 
          render(); 
          callbacks.onStyleChange(); 
        } 
      }, [el("div", { class: "line-sample" })]);

      const bookmarkBtn = el("span", {
        class: `material-symbols-rounded style-bookmark-btn ${s.bookmarked ? "bookmarked" : ""}`,
        title: s.bookmarked ? "Unbookmark Style" : "Bookmark Style",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          s.bookmarked = !s.bookmarked;
          if (s.bookmarked) s.visible = true;
          render();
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
    });

    if (!showStylesAsGrid) {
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
