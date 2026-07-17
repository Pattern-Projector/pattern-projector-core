import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/prep-engine";
import "@/views/prep.css";
import {
  renderPrepToolbar, ToolbarActions
} from "@/views/prep-toolbar";
import { handleFileSelection } from "@/lib/file-utils";
import { invalidateLoadViewCache } from "@/views/load";
import { saveFileToIDB } from "@/lib/storage";

let activePrepTab: "stitch" | "layers" | "styles" = "stitch";

// Proxy functions to ensure background tasks update the active DOM elements, 
// even if they were started by a previous closure of renderPrepView.
let currentUpdateGridLayout: ((refresh?: boolean) => void) | null = null;
let currentApplyHighlight: (() => void) | null = null;
let currentUpdateTransform: (() => void) | null = null;
let currentFitToScreen: (() => void) | null = null;
let currentSetStatus: ((text: string) => void) | null = null;
let currentUpdateLayerList: (() => void) | null = null;
let currentUpdateLineStyleList: (() => void) | null = null;

export function renderPrepView() {
  let highlightedStyleGroupId: string | null = null; // State for currently highlighted style group
  let showStylesAsGrid = false;
  let loadPendingExport = false;

  // Determine mime type at a higher scope for use across functions
  let mime = state.fileData instanceof File ? state.fileData.type : "";
  if (!mime) mime = state.currentFileName.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "application/pdf";

  const { settings } = Engine;
  const transform = Engine.cachedPrepData?.viewTransform || { zoom: 1, x: 0, y: 0 };

  const activePointers = new Map<number, { x: number; y: number }>();
  let zoomScale = transform.zoom, panX = transform.x, panY = transform.y;
  let lastPinchDist = 0, lastPinchMidX = 0, lastPinchMidY = 0;
  let renderTimeout: number | null = null, isPanning = false, panStart = { x: 0, y: 0 };
  let overlapDragStart = { x: 0, y: 0, h: 0, v: 0, o: 0 };
  let pointerDownPos = { x: 0, y: 0 };

  const refreshView = () => state.triggerNotify();
  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);
  const layerList = el("div", { class: "layer-list toolbar-menu-content" }),
        lineStyleContainer = el("div", { class: "style-tab-container" }),
        lineStyleList = el("div", { class: "layer-list toolbar-menu-content style-list-scrollable" });
  const pageGrid = el("div", { class: "page-grid" }), zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

  /** Expands a range string (1-3,0) into a flat array of page strings (1,2,3,0) */
  const getFlatRangeArray = (range: string, total: number, cols: number): string[] => {
    const commaParts = (range || `1-${total}`).split(",");
    const result: string[] = [];
    commaParts.forEach(commaPart => {
      const parts = commaPart.split(/([>])/).map(p => p.trim()).filter(Boolean);
      parts.forEach(p => {
        if (p === ">") {
          const fillCount = (cols - (result.length % cols)) % cols;
          for (let i = 0; i < fillCount; i++) result.push("0");
        } else if (p.includes("-")) {
          const [s, e] = p.split("-");
          const start = parseInt(s) || 1, end = e === "" ? total : parseInt(e) || total;
          for (let i = start; i <= end; i++) result.push(i.toString());
        } else if (p !== "") {
          result.push(p);
        }
      });
    });
    return result;
  };

  /** Compresses a flat array of page strings back into range format (e.g. 1,2,3 -> 1-3) */
  const compressRangeArray = (flat: string[]): string => {
    if (flat.length === 0) return "";
    const result: string[] = [];
    let i = 0;
    while (i < flat.length) {
      const val = flat[i];
      const num = parseInt(val);

      // Treat blank pages (0) or non-numeric entries as sequence breaks
      if (val === "0" || isNaN(num)) {
        result.push(val);
        i++;
        continue;
      }

      let start = num;
      let last = num;
      let j = i + 1;
      while (j < flat.length) {
        const nextVal = flat[j];
        const nextNum = parseInt(nextVal);
        if (!isNaN(nextNum) && nextVal !== "0" && nextNum === last + 1) {
          last = nextNum;
          j++;
        } else { break; }
      }
      result.push(start === last ? start.toString() : `${start}-${last}`);
      i = j;
    }
    return result.join(",");
  };

  const handlePageAction = (index: number, action: "delete" | "insert" | "fillLine", offset: number = 0) => {
    const flat = getFlatRangeArray(settings.currentPageRange, settings.pageCount, settings.currentLineCount);
    if (action === "delete") {
      flat.splice(index, 1);
    } else {
      if (action === "fillLine") {
        flat.splice(index + 1, 0, ">");
      } else { // "insert" action
      const insertPos = Math.max(0, Math.min(flat.length, index + offset));
      flat.splice(insertPos, 0, "0");
      }
    }
    settings.currentPageRange = compressRangeArray(flat);
    // Manually update the toolbar input to reflect the changes
    const rangeInput = document.querySelector(".technical-input") as HTMLInputElement;
    if (rangeInput) rangeInput.value = settings.currentPageRange;
    actions.triggerRender();
  };

  const showPageMenu = (index: number, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const existing = document.querySelector(".page-context-menu");
    if (existing) existing.remove();

    const isColFlow = settings.currentLineDirection === "column";
    const lineCount = settings.currentLineCount;

    const menu = el("div", { 
      class: "page-context-menu",
      style: `left: ${e.clientX}px; top: ${e.clientY}px;`
    }, [
      el("button", { class: "menu-item danger", onclick: () => handlePageAction(index, "delete") }, [
        el("span", { class: "material-symbols-rounded" }, ["delete"]), "Delete Page"
      ]),
      el("div", { class: "menu-divider" }),
      // Relative to visual grid
      el("button", { class: "menu-item", onclick: () => handlePageAction(index, "insert", 0) }, [
        el("span", { class: "material-symbols-rounded" }, ["keyboard_tab_rtl"]), "Insert Blank Left/Before"
      ]),
      el("button", { class: "menu-item", onclick: () => handlePageAction(index, "insert", 1) }, [
        el("span", { class: "material-symbols-rounded" }, ["keyboard_tab"]), "Insert Blank Right/After"
      ]),
      el("button", { class: "menu-item", onclick: () => {
        const offset = isColFlow ? -lineCount : -1;
        handlePageAction(index, "insert", offset);
      } }, [
        el("span", { class: "material-symbols-rounded" }, ["arrow_upward"]), "Insert Blank Up"
      ]),
      el("button", { class: "menu-item", onclick: () => {
        const offset = isColFlow ? lineCount : 1;
        handlePageAction(index, "insert", offset + 1);
      } }, [
        el("span", { class: "material-symbols-rounded" }, ["arrow_downward"]), "Insert Blank Down"
      ]),
      el("div", { class: "menu-divider" }),
      el("button", { class: "menu-item", onclick: () => handlePageAction(index, "fillLine") }, [
        el("span", { class: "material-symbols-rounded" }, ["last_page"]), t(`StitchMenu.fillLine.${settings.currentLineDirection}`)
      ]),
    ]);

    document.body.appendChild(menu);
    const close = () => { menu.remove(); document.removeEventListener("click", close); };
    setTimeout(() => document.addEventListener("click", close), 10);
  };

  const updateTransform = () => {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
    // Counter-scale buttons so they remain a constant size on the screen regardless of zoom
    pageGrid.querySelectorAll<HTMLElement>(".page-more-btn").forEach(btn => {
      btn.style.transform = `translate(-50%, -50%) scale(${1 / zoomScale})`;
    });

    if (Engine.cachedPrepData) {
      Engine.cachedPrepData.viewTransform = { zoom: zoomScale, x: panX, y: panY };
    }
  };

  const fitToScreen = () => {
    const rect = preview.getBoundingClientRect();
    const gridW = pageGrid.scrollWidth, gridH = pageGrid.scrollHeight;
    if (gridW <= 0 || gridH <= 0 || rect.width <= 0 || rect.height <= 0) {
      requestAnimationFrame(fitToScreen);
      return;
    }
    const padding = 40;
    let scale = Math.min((rect.width - padding) / gridW, (rect.height - padding) / gridH);
    
    // Ensure the pattern is at least 1/3 of the screen width even if it's very tall
    const minWidthScale = (rect.width * 0.33) / gridW;
    zoomScale = Math.max(scale, minWidthScale, 0.05);

    panX = (rect.width - gridW * zoomScale) / 2; panY = (rect.height - gridH * zoomScale) / 2;
    updateTransform();
  };

  /** Applies or removes the highlight class based on highlightedStyleGroupId state. */
  const applyHighlightToSVGs = () => {
    const allSvgElements = pageGrid.querySelectorAll(".page-item svg");
    // Only apply highlights if the "Styles" tab is active
    if (activePrepTab !== "styles") {
      highlightedStyleGroupId = null; // Clear any active highlight
    }
    const styles = Engine.cachedPrepData?.lineStyles || [];
    const bookmarkedGroupIds = activePrepTab === "styles"
      ? new Set(
          styles.filter((s: any) => s.bookmarked).map((s: any) => s.id.split(":::")[0].replace("#", ""))
        )
      : new Set();
    const styleOverrides = new Map<string, { fontSize?: number, strokeWidth?: number }>();
    styles.forEach((s: any) => {
      const styleGroupId = s.id.split(":::")[0].replace("#", "");
      if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
        styleOverrides.set(styleGroupId, {
          fontSize: s.fontSizeOverride,
          strokeWidth: s.strokeWidthOverride
        });
      }
    });

    allSvgElements.forEach(svgEl => {
      const elementsToHighlight = svgEl.querySelectorAll("[data-style-group-id]");
      elementsToHighlight.forEach(el => {
        if (el.closest(".hit-targets-group")) return;
        const elementStyleGroupId = el.getAttribute("data-style-group-id");
        if (highlightedStyleGroupId && elementStyleGroupId === highlightedStyleGroupId) {
          el.classList.add("highlighted-line");
        } else {
          el.classList.remove("highlighted-line");
        }
        if (elementStyleGroupId && bookmarkedGroupIds.has(elementStyleGroupId)) {
          el.classList.add("bookmarked-line");
        } else {
          el.classList.remove("bookmarked-line");
        }

        const overrides = elementStyleGroupId ? styleOverrides.get(elementStyleGroupId) : null;
        if (overrides) {
          if (overrides.fontSize !== undefined) {
            (el as SVGElement).style.fontSize = `${overrides.fontSize}px`;
            el.querySelectorAll("tspan").forEach(t => t.style.fontSize = `${overrides.fontSize}px`);
          } else {
            (el as SVGElement).style.fontSize = "";
            el.querySelectorAll("tspan").forEach(t => t.style.fontSize = "");
          }
          if (overrides.strokeWidth !== undefined) {
            (el as SVGElement).style.strokeWidth = `${overrides.strokeWidth}px`;
          } else {
            (el as SVGElement).style.strokeWidth = "";
          }
        } else {
          (el as SVGElement).style.fontSize = "";
          el.querySelectorAll("tspan").forEach(t => t.style.fontSize = "");
          (el as SVGElement).style.strokeWidth = "";
        }
      });
    });

    // Also highlight the corresponding chip
    const allChips = lineStyleList.querySelectorAll(".element-style-chip");
    allChips.forEach(chip => {
      const chipStyleGroupId = chip.getAttribute("data-style-group-id");
      if (highlightedStyleGroupId && chipStyleGroupId === highlightedStyleGroupId) {
        chip.classList.add("hover-highlight");
      } else {
        chip.classList.remove("hover-highlight");
      }
    });

    adjustMultilineTextSpacing(pageGrid, styles);
  };

  // Helper to attach SVG event listeners once per page-svg-wrapper
  const attachSvgListeners = (svgWrapper: HTMLElement, pageIndex: number) => {
    if (svgWrapper.dataset.listenersAttached) return; // Already attached
    svgWrapper.dataset.listenersAttached = "true";

    svgWrapper.addEventListener("mouseover", (e) => {
      const target = e.target as HTMLElement;
      const styleGroupId = target.closest("[data-style-group-id]")?.getAttribute("data-style-group-id");
      if (styleGroupId) {
        highlightedStyleGroupId = styleGroupId;
        applyHighlightToSVGs();
      }
    });
    svgWrapper.addEventListener("mouseout", (e) => {
      const target = e.target as HTMLElement;
      const relatedTarget = e.relatedTarget as HTMLElement;
      if (target.closest("[data-style-group-id]") && (!relatedTarget || !relatedTarget.closest("[data-style-group-id]"))) {
         highlightedStyleGroupId = null;
         applyHighlightToSVGs();
      }
    });
  };

  const updateGridLayout = (refreshContent = true) => {
    const { pageWidth, pageHeight, currentHorizontalMargin, currentVerticalMargin } = settings;
    const trackWidth = `${pageWidth - currentHorizontalMargin}pt`, trackHeight = `${pageHeight - currentVerticalMargin}pt`;
    pageGrid.style.gridAutoFlow = settings.currentLineDirection === "column" ? "row" : "column";
    pageGrid.classList.toggle("active-tab-stitch", activePrepTab === "stitch");
    pageGrid.classList.toggle("active-tab-styles", activePrepTab === "styles");
    if (settings.currentLineDirection === "column") {
      pageGrid.style.gridTemplateColumns = `repeat(${settings.currentLineCount}, ${trackWidth})`;
      pageGrid.style.gridAutoRows = trackHeight;
    } else {
      pageGrid.style.gridTemplateRows = `repeat(${settings.currentLineCount}, ${trackHeight})`;
      pageGrid.style.gridAutoColumns = trackWidth;
    }
    pageGrid.style.transform = settings.currentVerticalAlignment === "bottom" ? "scaleY(-1)" : "";

    // Step 1: Adjust the number of page-item elements in the grid
    const currentItemCount = pageGrid.children.length;
    const targetItemCount = Engine.currentPageSVGs.length;

    // Add new page-items if needed
    for (let i = currentItemCount; i < targetItemCount; i++) {
      const newPageItem = el("div", { class: "page-item" });
      const svgWrapper = el("div", { class: "page-svg-wrapper" });
      const pageIdx = i;
      const moreBtn = el("button", { 
        class: "page-more-btn",
        onclick: (e: MouseEvent) => showPageMenu(pageIdx, e),
        // Isolate button events from pattern-level drag/pan/release logic
        onpointerdown: (e: PointerEvent) => e.stopPropagation(),
        onpointerup: (e: PointerEvent) => e.stopPropagation(),
        onpointercancel: (e: PointerEvent) => e.stopPropagation()
      }, [
        el("span", { class: "material-symbols-rounded" }, ["description"])
      ]);

      attachSvgListeners(svgWrapper, i); // Attach listeners once

      newPageItem.append(svgWrapper, moreBtn);
      pageGrid.appendChild(newPageItem);
    }

    // Remove excess page-items if needed
    while (pageGrid.children.length > targetItemCount) {
      pageGrid.lastChild?.remove();
    }

    // Step 2: Update content and styles for each existing page-item
    Array.from(pageGrid.children).forEach((child, i) => {
      const p = child as HTMLElement;
      const svg = Engine.currentPageSVGs[i];
      if (!svg) return; // Prevent crash if svgs array is short
      const svgWrapper = p.querySelector(".page-svg-wrapper") as HTMLElement;

      // Update SVG content only if it has changed and refreshContent is true
      if (refreshContent && (p as any)._svgContent !== svg) {
        (p as any)._svgContent = svg;
        if (svg.trim().startsWith("%PDF") || (!svg.includes("<svg") && svg.trim() !== "")) {
          svgWrapper.innerHTML = `<svg viewBox="0 0 1000 1000"><text x="500" y="500" text-anchor="middle" fill="red">Error: Rendered raw file data instead of SVG</text></svg>`;
          console.error("[PrepView] Attempted to render non-SVG content:", svg.substring(0, 100));
        } else {
          // Using innerHTML here is safer for the diverse SVG output from MuPDF
          svgWrapper.innerHTML = svg;
        }

        const svgEl = svgWrapper.querySelector("svg");
        if (svgEl) {
          svgEl.style.width = "100%";
          svgEl.style.height = "100%";

          const interactiveElements = svgEl.querySelectorAll("[data-style-group-id]");
          
          // For extremely complex patterns, skip creating invisible hit targets to prevent memory crashes
          if (interactiveElements.length < 10000) {
            const hitTargetsGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
            hitTargetsGroup.setAttribute("class", "hit-targets-group");
            hitTargetsGroup.style.pointerEvents = "auto";

            interactiveElements.forEach((el) => {
              const clone = el.cloneNode(true) as SVGElement;
              clone.removeAttribute("id");
              clone.style.stroke = "rgba(0, 0, 0, 0)";
              clone.style.fill = "rgba(0, 0, 0, 0)";
              const hasStroke = el.getAttribute("stroke") && el.getAttribute("stroke") !== "none";
              const isPath = el.tagName.toLowerCase() === "path";
              if (hasStroke || isPath) {
                clone.style.strokeWidth = "24px";
              }
              clone.style.pointerEvents = "all";
              hitTargetsGroup.appendChild(clone);
            });
            svgEl.appendChild(hitTargetsGroup);
          }
        }
      }

      p.style.width = `${pageWidth}pt`;
      p.style.height = `${pageHeight}pt`;
      p.style.transform = settings.currentVerticalAlignment === "bottom" ? "scaleY(-1)" : "";
    });

    applyHighlightToSVGs();
    updateTransform(); // Ensure buttons are correctly scaled after grid changes
  };

  // ... (existing updateLayerList function)
  const updateLayerList = () => {
    const layers = Engine.cachedPrepData?.layers || [];
    layerList.innerHTML = "";
    if (layers.length === 0) {
      layerList.appendChild(el("div", { 
        style: "padding: 0.5rem; color: var(--text-muted); font-style: italic; font-size: 0.85rem;" 
      }, [t("LayerMenu.noLayers")]));
      return;
    }
    const anyVisible = layers.some((l: any) => l.visible !== false);
    layerList.appendChild(el("button", { 
      class: "layer-chip toggle-all",
      onclick: () => { 
        const target = !anyVisible;
        layers.forEach((l: any) => (l.visible = target)); 
        updateLayerList(); actions.triggerRender();
      } 
    }, [anyVisible ? t("LayerMenu.hideAll") : t("LayerMenu.showAll")]));
    
    layers.forEach((l: any) => {
      const chip = el("button", { 
        class: `layer-chip ${l.visible ? "active" : ""}`, 
        onclick: () => { l.visible = !l.visible; updateLayerList(); actions.triggerRender(); } 
      }, [l.name]);
      
      chip.dataset.layerId = l.id.toString();
      layerList.appendChild(chip);
    });
  };

  const updateLineStyleList = () => {
    const savedScrollLeft = lineStyleList.scrollLeft;
    const savedScrollTop = lineStyleList.scrollTop;
    lineStyleContainer.className = `style-tab-container ${showStylesAsGrid ? "grid-layout" : ""}`;
    lineStyleList.className = `layer-list toolbar-menu-content ${showStylesAsGrid ? "grid-layout" : "style-list-scrollable"}`;
    lineStyleContainer.innerHTML = "";
    lineStyleList.innerHTML = "";
    const styles = Engine.cachedPrepData?.lineStyles || [];
    if (styles.length === 0) return;

    const anyVisible = styles.some((s: any) => s.visible !== false);
    
    const toggleAllBtn = el("button", { 
      class: "layer-chip icon-only",
      title: anyVisible ? t("LayerMenu.hideAll") : t("LayerMenu.showAll"),
      onclick: () => { 
        highlightedStyleGroupId = null;
        applyHighlightToSVGs();

        const target = !anyVisible;
        styles.forEach((s: any) => (s.visible = target)); 
        updateLineStyleList(); actions.triggerRender();
      } 
    }, [el("span", { class: "material-symbols-rounded" }, [anyVisible ? "visibility_off" : "visibility"])]);

    const isolatePinnedBtn = el("button", {
      class: "layer-chip icon-only",
      title: "Show Bookmarked",
      onclick: () => {
        highlightedStyleGroupId = null;
        applyHighlightToSVGs();

        styles.forEach((s: any) => {
          s.visible = !!s.bookmarked;
        });
        updateLineStyleList();
        actions.triggerRender();
      }
    }, [el("span", { class: "material-symbols-rounded" }, ["bookmark_added"])]);

    const toggleGridBtn = el("button", {
      class: `layer-chip icon-only ${showStylesAsGrid ? "active" : ""}`,
      title: showStylesAsGrid ? "Scroll Row" : "Grid View",
      onclick: () => {
        showStylesAsGrid = !showStylesAsGrid;
        updateLineStyleList();
      }
    }, [el("span", { class: "material-symbols-rounded" }, [showStylesAsGrid ? "view_carousel" : "grid_view"])]);

    const stickyControls = el("div", { class: "style-sticky-controls" }, [
      toggleAllBtn,
      isolatePinnedBtn,
      toggleGridBtn
    ]);

    lineStyleContainer.appendChild(stickyControls);
    lineStyleContainer.appendChild(lineStyleList);
    
    // Sort styles: images first, then by ID
    styles.sort((a: any, b: any) => {
      if (a.type === "image") return -1;
      if (b.type === "image") return 1;
      return a.id.localeCompare(b.id);
    });

    const openSettingsPopup = (s: any, triggerBtn: HTMLElement) => {
      document.querySelectorAll(".style-chip-popup").forEach(p => p.remove());

      const isText = s.type === "text";
      const currentValue = isText 
        ? (s.fontSizeOverride !== undefined ? s.fontSizeOverride : (s.fontSize || 12)) 
        : (s.strokeWidthOverride !== undefined ? s.strokeWidthOverride : (s.width || 2));
      const minVal = isText ? 4 : 0.5;
      const maxVal = isText ? 72 : 15;
      const stepVal = isText ? 1 : 0.5;
      const labelText = isText ? "Font Size" : "Line Thickness";
      const unitText = "px";

      const valueDisplay = el("span", { class: "popup-value-display" }, [`${currentValue}${unitText}`]);
      const slider = el("input", {
        type: "range",
        min: minVal.toString(),
        max: maxVal.toString(),
        step: stepVal.toString(),
        value: currentValue.toString(),
        class: "popup-slider"
      }) as HTMLInputElement;

      const triggerLiveUpdate = () => {
        const val = parseFloat(slider.value);
        if (isText) {
          s.fontSizeOverride = val;
        } else {
          s.strokeWidthOverride = val;
        }
        
        // Update DOM instantly for smooth slider dragging
        const styleGroupId = s.id.split(":::")[0].replace("#", "");
        const allSvgElements = pageGrid.querySelectorAll(".page-item svg");
        allSvgElements.forEach(svgEl => {
          const elements = svgEl.querySelectorAll(`[data-style-group-id="${styleGroupId}"]`);
          elements.forEach(el => {
            if (el.closest(".hit-targets-group")) return;
            if (isText) {
              (el as SVGElement).style.fontSize = `${val}px`;
              el.querySelectorAll("tspan").forEach(t => t.style.fontSize = `${val}px`);
            } else {
              (el as SVGElement).style.strokeWidth = `${val}px`;
            }
          });
        });

        adjustMultilineTextSpacing(pageGrid, Engine.cachedPrepData?.lineStyles || []);

        // Update sample icon on the chip
        const sampleDiv = triggerBtn.closest(".element-style-chip")?.querySelector(".line-sample") as HTMLElement;
        if (sampleDiv) {
          if (isText) {
            let displaySize = "0.7rem";
            if (val > 24) displaySize = "1.2rem";
            else if (val > 14) displaySize = "0.9rem";
            const color = s.fill === 'currentColor' ? 'black' : s.fill;
            sampleDiv.innerHTML = `<span style="font-size: ${displaySize}; font-weight: 800; color: ${color};">ABC</span>`;
          } else {
            sampleDiv.innerHTML = `<svg width="30" height="20"><line x1="0" y1="10" x2="30" y2="10" stroke="${s.stroke}" stroke-width="${val}" stroke-dasharray="${s.dash}" /></svg>`;
          }
        }
      };

      const resetBtn = el("button", {
        class: "popup-reset-btn",
        onclick: () => {
          const defaultValue = isText ? (s.fontSize || 12) : (s.width || 2);
          slider.value = defaultValue.toString();
          valueDisplay.textContent = `${defaultValue}${unitText}`;
          if (isText) {
            s.fontSizeOverride = undefined;
          } else {
            s.strokeWidthOverride = undefined;
          }
          triggerLiveUpdate();
          actions.triggerRender();
        }
      }, ["Reset"]);

      const popupContent = el("div", { class: "style-chip-popup-content" }, [
        el("div", { class: "popup-header" }, [
          el("span", { class: "popup-label" }, [labelText]),
          valueDisplay
        ]),
        el("div", { class: "popup-slider-container" }, [
          slider,
          resetBtn
        ])
      ]);

      const popup = el("div", { class: "style-chip-popup" }, [popupContent]);
      document.body.appendChild(popup);
      triggerBtn.classList.add("popup-open");

      // Position the popup
      const rect = triggerBtn.getBoundingClientRect();
      popup.style.top = `${rect.bottom + window.scrollY + 8}px`;
      popup.style.left = `${Math.max(10, rect.left + window.scrollX - 80)}px`;

      slider.oninput = () => {
        valueDisplay.textContent = `${slider.value}${unitText}`;
        triggerLiveUpdate();
      };

      slider.onchange = () => {
        actions.triggerRender();
      };

      // Close handler
      const closePopup = (e: MouseEvent) => {
        if (!popup.contains(e.target as Node) && !triggerBtn.contains(e.target as Node)) {
          popup.remove();
          triggerBtn.classList.remove("popup-open");
          document.removeEventListener("mousedown", closePopup);
        }
      };
      setTimeout(() => document.addEventListener("mousedown", closePopup), 10);
    };

    styles.forEach((s: any) => {
      const chip = el("button", { 
        class: `layer-chip element-style-chip ${s.visible ? "active" : ""} ${s.bookmarked ? "bookmarked" : ""}`, 
        onclick: (e: MouseEvent) => { 
          e.stopPropagation();
          s.visible = !s.visible; 
          updateLineStyleList(); 
          actions.triggerRender(); 
        } 
      }, [el("div", { class: "line-sample" })]);

      const bookmarkBtn = el("span", {
        class: `material-symbols-rounded style-bookmark-btn ${s.bookmarked ? "bookmarked" : ""}`,
        title: s.bookmarked ? "Unbookmark Style" : "Bookmark Style",
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          s.bookmarked = !s.bookmarked;
          if (s.bookmarked) s.visible = true;
          updateLineStyleList();
          actions.triggerRender();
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
            openSettingsPopup(s, settingsBtn);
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

      // Extract the base key for data-style-group-id
      const styleGroupId = s.id.split(":::")[0].replace("#", "");
      chip.setAttribute("data-style-group-id", styleGroupId);

      chip.addEventListener("mouseover", () => {
        highlightedStyleGroupId = styleGroupId;
        applyHighlightToSVGs();
      });
      chip.addEventListener("mouseout", () => {
        highlightedStyleGroupId = null;
        applyHighlightToSVGs();
      });
      chip.dataset.styleId = s.id;
      lineStyleList.appendChild(chip);
    });

    if (!showStylesAsGrid) {
      lineStyleList.scrollLeft = savedScrollLeft;
    } else {
      lineStyleList.scrollTop = savedScrollTop;
    }
  };

  const applyZoom = (newScale: number, originX: number, originY: number) => {
    const clamped = Math.max(0.1, Math.min(20, newScale)), ratio = clamped / zoomScale;
    panX = originX - ratio * (originX - panX); panY = originY - ratio * (originY - panY); zoomScale = clamped;
    updateTransform();
  };

  /** 
   * Throttles rendering to prevent excessive worker tasks during layout adjustments.
   * It checks the cache for existing pages and requests only new or modified 
   * content from the worker pool.
   */
  const triggerRender = async () => {
    if (renderTimeout) clearTimeout(renderTimeout);
    renderTimeout = window.setTimeout(async () => {
      if (!Engine.currentPdfBuffer || !Engine.cachedPrepData) return;
      
      highlightedStyleGroupId = null; // Clear highlights on new render cycle
      applyHighlightToSVGs();
      status.textContent = t("Core.loading");
      
      const layerChips = layerList.querySelectorAll(".layer-chip");
      const enabledLayers = layerChips.length > 0 
        ? Array.from(layerList.querySelectorAll(".layer-chip.active")).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"))
        : null;
      const disabledStyleIds = Array.from(lineStyleList.querySelectorAll(".layer-chip[data-style-id]:not(.active)")).map((chip) => (chip as HTMLElement).dataset.styleId || "");
      const getStyleOverrides = () => {
        const overrides: Record<string, { fontSize?: number, strokeWidth?: number }> = {};
        if (Engine.cachedPrepData?.lineStyles) {
          Engine.cachedPrepData.lineStyles.forEach((s: any) => {
            const styleGroupId = s.id.split(":::")[0].replace("#", "");
            if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
              overrides[styleGroupId] = {
                fontSize: s.fontSizeOverride,
                strokeWidth: s.strokeWidthOverride
              };
            }
          });
        }
        return overrides;
      };

      Engine.incrementSession(); // Cancel any pending render tasks from previous triggers

      const pagesToRender = Engine.getPageNumbers(settings.currentPageRange, Engine.cachedPrepData.pageCount, settings.currentLineCount);
      const { pageWidth, pageHeight } = settings;
      const results = new Array(pagesToRender.length).fill("");
      let completedCount = 0;
      pagesToRender.forEach((idx, resultIdx) => {
        if (idx === -1) { results[resultIdx] = `<svg></svg>`; completedCount++; }
        else { results[resultIdx] = `<svg viewBox="0 0 ${pageWidth} ${pageHeight}"><rect width="100%" height="100%" fill="white"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#999" font-family="sans-serif">Loading...</text></svg>`; }
      });

      let runMime = mime;
      if (Engine.currentPdfBuffer) {
        const bytes = new Uint8Array(Engine.currentPdfBuffer.slice(0, 12));
        const sig = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
        if (sig.startsWith("25504446")) {
          runMime = "application/pdf";
        } else {
          const textPrefix = new TextDecoder().decode(new Uint8Array(Engine.currentPdfBuffer.slice(0, 2048)));
          if (!textPrefix.includes("%PDF-") && /<svg/i.test(textPrefix)) {
            runMime = "image/svg+xml";
          }
        }
      }

      // For PDFs, show placeholders immediately. For SVGs, keep existing content until processed to avoid flickering.
      if (runMime !== "image/svg+xml") handleWorkerData({ type: "RESULT", svgs: [...results] });
      if (completedCount === pagesToRender.length) {
        return;
      }

      const taskId = Engine.currentSessionId;
      try {
        const data = await Engine.runTask(Engine.currentPdfBuffer!, runMime, {
          type: "RENDER", enabledLayers, disabledStyleIds, pageRange: settings.currentPageRange,
          renderIndividual: true, gridDimensions: Engine.cachedPrepData!.dimensions, pageCount: Engine.cachedPrepData!.pageCount, mimeType: runMime,
          styleOverrides: getStyleOverrides()
        });
        
        if (taskId !== Engine.currentSessionId) {
          // Only drop stale results if we already have real rendered SVGs. 
          // This prevents the UI from getting permanently stuck on "loading..." if session IDs drift.
          const hasPlaceholders = Engine.currentPageSVGs.length === 0 || Engine.currentPageSVGs.some(svg => svg.includes("Loading..."));
          if (!hasPlaceholders) {
            return;
          }
        }
        
        // Ensure that we inject the results correctly
        handleWorkerData({ type: "RESULT", svgs: data.svgs });
      } catch (err) {
        console.error(`[PrepView] Render failed for session ${taskId}:`, err);
      }
    }, 300);
  };

  async function handleWorkerData(data: any) {
    const { type, layers, pageCount, svgs, svg, renderIndividual, styles, sessionId } = data;
    
    if (sessionId && sessionId !== Engine.currentSessionId) {
      return;
    }
    
    if (renderIndividual === false && Engine.currentPageSVGs.length > 1) return;
    
    if (type === "METADATA") {
      if (currentSetStatus) currentSetStatus(`PDF: ${pageCount} pages loaded.`);
      if (Engine.cachedPrepData) {
        Engine.cachedPrepData.pageCount = pageCount;
        Engine.cachedPrepData.dimensions = data.dimensions;
      }
      settings.pageWidth = data.dimensions.width;
      settings.pageHeight = data.dimensions.height;
      triggerRender();
    } else if (type === "LAYERS") {
      if (currentSetStatus) currentSetStatus(`Layers loaded: ${layers.length}`);
      if (currentUpdateLayerList) currentUpdateLayerList();
      triggerRender();
    } else if (type === "STYLES") {
      // The Engine now handles the merging of hydrated visibility state
      if (currentUpdateLineStyleList) currentUpdateLineStyleList();
      triggerRender(); // Ensure the pattern is re-rendered to respect default style visibilities
      Engine.debouncedPersist(); // Save styles to IDB as soon as they are extracted
    } else if (type === "RESULT") {
      const isFirst = !Engine.cachedPrepData?.viewTransform || (panX === 0 && panY === 0 && zoomScale === 1);
      Engine.updateCurrentSVGs(svgs || [svg]);
      if (Engine.cachedPrepData) Engine.cachedPrepData.svgs = [...Engine.currentPageSVGs];
      
      if (currentApplyHighlight) currentApplyHighlight();
      if (currentUpdateGridLayout) currentUpdateGridLayout(true);
      
      if (isFirst || (panX === 0 && panY === 0)) {
        if (currentFitToScreen) currentFitToScreen();
      } else {
        if (currentUpdateTransform) currentUpdateTransform();
      }
    } else if (type === "EXPORT_RESULT") {
      let exportData = data.data;
      const lineStyles = Engine.cachedPrepData?.lineStyles || [];
      if (data.format === "svg" && exportData) {
        const svgString = new TextDecoder().decode(exportData);
        const adjustedSvg = adjustSvgTextSpacingOnMainThread(svgString, lineStyles, "svg");
        exportData = new TextEncoder().encode(adjustedSvg);
      } else if (data.isSvgIntermediate) {
        status.textContent = "Finalizing PDF...";
        let svgInput = data.svgs || data.svg;
        if (Array.isArray(svgInput)) {
          svgInput = svgInput.map((s: string) => adjustSvgTextSpacingOnMainThread(s, lineStyles, "pdf"));
        } else if (typeof svgInput === "string") {
          svgInput = adjustSvgTextSpacingOnMainThread(svgInput, lineStyles, "pdf");
        }
        exportData = await Engine.convertSvgsToPdf(
          svgInput, 
          data.dimensions.width, 
          data.dimensions.height, 
          data.fileName
        );
      }
      const blob = new Blob([exportData], { type: data.format === "pdf" ? "application/pdf" : "image/svg+xml" });
      const fileName = `${data.fileName || "pattern"}.${data.format}`;
      
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = fileName;
      a.click(); URL.revokeObjectURL(url);

      const file = new File([blob], fileName, { type: blob.type });

      if (loadPendingExport) {
        loadPendingExport = false;
        Engine.setPdfBuffer(undefined as any);
        Engine.updateCurrentSVGs([]);
        
        handleFileSelection(file, () => {
            invalidateLoadViewCache();
            state.triggerNotify();
        });
      } else {
        // Just save to IDB so it appears in recent files on the Load view
        saveFileToIDB(file).then(() => invalidateLoadViewCache());
      }
      
      status.textContent = "";
    } else if (type === "ERROR") {
      console.error("[PrepView] Worker reported error:", data.message);
      status.textContent = `Error: ${data.message}`;
      alert(`Export failed: ${data.message}`);
    }
  }

  const actions: ToolbarActions = {
    triggerRender: () => { triggerRender(); Engine.debouncedPersist(); }, 
    updateGridLayout: (refresh) => { updateGridLayout(refresh); Engine.debouncedPersist(); },
    fitToScreen: () => fitToScreen(), 
    refreshView: () => { refreshView(); Engine.debouncedPersist(); },
    triggerExport: (format, stitch, fileName, loadAfterExport) => {
      loadPendingExport = !!loadAfterExport;
      const layerChips = layerList.querySelectorAll(".layer-chip");
      const enabledLayers = layerChips.length > 0 
        ? Array.from(layerList.querySelectorAll(".layer-chip.active")).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"))
        : null;
      const disabledStyleIds = Array.from(lineStyleList.querySelectorAll(".layer-chip[data-style-id]:not(.active)")).map((chip) => (chip as HTMLElement).dataset.styleId || "");
      Engine.triggerExport(enabledLayers, disabledStyleIds, format, stitch, fileName);
    },
  };

  const updateCursor = () => {
    if (settings.isDraggingOverlap) {
      preview.style.cursor = "move";
    } else {
      preview.style.cursor = isPanning ? "grabbing" : "grab";
    }
  };
  updateCursor();

  preview.addEventListener("wheel", (e) => { e.preventDefault(); const rect = preview.getBoundingClientRect(); applyZoom(zoomScale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - rect.left, e.clientY - rect.top); });
  preview.addEventListener("pointerdown", (e) => { 
    if (e.button !== 0 && e.pointerType === "mouse") return;
    pointerDownPos = { x: e.clientX, y: e.clientY };
    preview.setPointerCapture(e.pointerId); 
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); 
    if (settings.isDraggingOverlap && activePointers.size === 1) {
      overlapDragStart = { 
        x: e.clientX, 
        y: e.clientY, 
        h: Math.round(settings.currentHorizontalMargin), 
        v: Math.round(settings.currentVerticalMargin), 
        o: Math.round(settings.currentOverlap) 
      };
      isPanning = false;
    } else if (activePointers.size === 1) { 
      isPanning = true; panStart = { x: e.clientX - panX, y: e.clientY - panY }; 
    } else if (activePointers.size === 2) { 
      isPanning = false; const [a, b] = [...activePointers.values()]; const rect = preview.getBoundingClientRect(); lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y); lastPinchMidX = (a.x + b.x) / 2 - rect.left; lastPinchMidY = (a.y + b.y) / 2 - rect.top; 
    }
    updateCursor();
  });
  preview.addEventListener("pointermove", (e) => { 
    if (!activePointers.has(e.pointerId)) return; 
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); 
    if (settings.isDraggingOverlap && activePointers.size === 1) {
      const dx = (overlapDragStart.x - e.clientX) / zoomScale;
      const dy = (overlapDragStart.y - e.clientY) / zoomScale;
      
      // Use the dominant drag axis to determine the uniform delta
      const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      const newVal = Math.max(0, Math.round(overlapDragStart.o + delta));

      settings.currentHorizontalMargin = newVal;
      settings.currentVerticalMargin = newVal;
      settings.currentOverlap = newVal;

      actions.updateGridLayout(false);

      // Update toolbar inputs directly for immediate feedback without re-rendering the whole toolbar
      const hInput = document.querySelector(".h-margin-group .stepper-input") as HTMLInputElement;
      const vInput = document.querySelector(".v-margin-group .stepper-input") as HTMLInputElement;
      const oInput = document.querySelector(".overlap-group .stepper-input") as HTMLInputElement;
      
      if (hInput) hInput.value = newVal.toString();
      if (vInput) vInput.value = newVal.toString();
      if (oInput) oInput.value = newVal.toString();
    } else if (activePointers.size === 1 && isPanning) { 
      panX = e.clientX - panStart.x; panY = e.clientY - panStart.y; updateTransform(); 
    } else if (activePointers.size === 2) { 
      const [a, b] = [...activePointers.values()]; const rect = preview.getBoundingClientRect(); const dist = Math.hypot(b.x - a.x, b.y - a.y); const midX = (a.x + b.x) / 2 - rect.left; const midY = (a.y + b.y) / 2 - rect.top; if (lastPinchDist > 0) applyZoom(zoomScale * (dist / lastPinchDist), midX, midY); panX += midX - lastPinchMidX; panY += midY - lastPinchMidY; updateTransform(); lastPinchDist = dist; lastPinchMidX = midX; lastPinchMidY = midY; 
    } 
  });
  const release = (e: PointerEvent) => { 
    activePointers.delete(e.pointerId); 
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist < 5 && activePrepTab === "styles") {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement;
      const targetElement = el?.closest("[data-style-group-id]") as HTMLElement;
      const styleGroupId = targetElement?.getAttribute("data-style-group-id")?.replace("#", "");
      if (styleGroupId) {
        const styles = Engine.cachedPrepData?.lineStyles || [];
        const groupStyles = styles.filter((s: any) => s.id.split(":::")[0].replace("#", "") === styleGroupId);
        if (groupStyles.length > 0) {
          const anyBookmarked = groupStyles.some((s: any) => s.bookmarked);
          groupStyles.forEach((s: any) => {
            s.bookmarked = !anyBookmarked;
            if (s.bookmarked) s.visible = true; // Bookmarked visible by default
          });
          updateLineStyleList();
          actions.triggerRender();
          setTimeout(() => {
            const chip = lineStyleList.querySelector(`.element-style-chip[data-style-group-id="${styleGroupId}"]`) as HTMLElement;
            if (chip) {
              chip.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
            }
          }, 50);
        }
      }
    }
    if (activePointers.size === 1) { 
      const [rem] = activePointers.values(); 
      panStart = { x: rem.x - panX, y: rem.y - panY }; 
      isPanning = !settings.isDraggingOverlap; 
    } 
    updateCursor(); 
    if (settings.isDraggingOverlap) {
      settings.isDraggingOverlap = false; // Reset mode after release
      actions.refreshView();
    }
  };
  preview.addEventListener("pointerup", release); preview.addEventListener("pointercancel", release);

  // Initialize worker listener once
  Engine.initEngine(handleWorkerData);

  currentUpdateGridLayout = updateGridLayout;
  currentApplyHighlight = applyHighlightToSVGs;
  currentUpdateTransform = updateTransform;
  currentFitToScreen = fitToScreen;
  currentUpdateLayerList = updateLayerList;
  currentUpdateLineStyleList = updateLineStyleList;
  currentSetStatus = (text: string) => { status.textContent = text; };

  const startWorkerTasks = (buf: ArrayBuffer) => {
    // Ensure cached data object exists so worker handlers can populate it
    if (!Engine.cachedPrepData) {
      Engine.setCachedPrepData({
        fileName: state.currentFileName, pdfBuffer: buf, layers: null,
        dimensions: null, lineStyles: null, pageCount: 0, svgs: null,
        viewTransform: transform,
      });
    }

    // Always determine the correct mime type from the buffer signature to avoid worker crashes
    const bytes = new Uint8Array(buf.slice(0, 12));
    const sig = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
    let actualMime = "application/pdf";
    if (!sig.startsWith("25504446")) {
      const textPrefix = new TextDecoder().decode(new Uint8Array(buf.slice(0, 2048)));
      if (!textPrefix.includes("%PDF-") && /<svg/i.test(textPrefix)) {
        actualMime = "image/svg+xml";
      }
    }
    
    mime = actualMime; // Ensure subsequent tasks like RENDER use the corrected mime type

    if (actualMime === "image/svg+xml") {
      const text = new TextDecoder().decode(buf);
      Engine.postToWorker({ type: "GET_SVG_METADATA", svgString: text, mimeType: actualMime });
    } else {
      Engine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: actualMime });
    }
    Engine.postToWorker({ type: "GET_LAYERS", pdfBuffer: buf, mimeType: actualMime });
  };

  if (state.fileData && !Engine.currentPdfBuffer && Engine.currentPageSVGs.length === 0) {
    const fileToProcess = state.fileData instanceof File ? state.fileData : new File([state.fileData], state.currentFileName, { type: state.fileData.type });
    const reader = new FileReader();
    reader.onload = () => { 
      const buf = reader.result as ArrayBuffer;
      
      // Robust detection based on file signature
      const bytes = new Uint8Array(buf.slice(0, 12));
      const sig = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
      let actualMime = "application/pdf";
      if (sig.startsWith("25504446")) {
        actualMime = "application/pdf";
      } else {
        const textPrefix = new TextDecoder().decode(new Uint8Array(buf.slice(0, 2048)));
        if (!textPrefix.includes("%PDF-") && /<svg/i.test(textPrefix)) {
          actualMime = "image/svg+xml";
        }
      }
      
      mime = actualMime; // Update local mime for any subsequent checks

      Engine.resetSession(state.currentFileName);
      
      if (actualMime === "image/svg+xml") {
        const text = new TextDecoder().decode(buf);
        Engine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: new ArrayBuffer(0), layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: transform });
        const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
        if (svgEl && Engine.cachedPrepData) Engine.cachedPrepData.dimensions = { width: svgEl.viewBox.baseVal.width || 1000, height: svgEl.viewBox.baseVal.height || 1000 };
        Engine.updateCurrentSVGs([text]);
        updateGridLayout(true); fitToScreen();
        Engine.setPdfBuffer(buf);
        startWorkerTasks(buf);
      } else {
        Engine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: buf, layers: null, pageCount: 0, lineStyles: null, dimensions: null, svgs: null, viewTransform: null });
        Engine.setPdfBuffer(buf); 
        startWorkerTasks(buf);
      }
    };
    reader.readAsArrayBuffer(fileToProcess);
  } else if (Engine.currentPdfBuffer) {
    updateLayerList(); 
    updateLineStyleList();
    
    // If we have the buffer but no metadata/layers (e.g. background task didn't finish), retry.
    if (!Engine.cachedPrepData?.pageCount || !Engine.cachedPrepData?.layers) {
      startWorkerTasks(Engine.currentPdfBuffer);
    }

    if (Engine.currentPageSVGs.length === 0 && Engine.cachedPrepData?.pageCount) {
      triggerRender();
    }
  }

  const toolbar = renderPrepToolbar(
    settings,
    actions,
    activePrepTab,
    (tab) => {
      activePrepTab = tab as any;
      if (tab === "layers") Engine.fetchLayers(refreshView);
      if (tab === "styles") Engine.fetchStyles(refreshView);
      highlightedStyleGroupId = null;
      applyHighlightToSVGs();
      refreshView();
    },
    layerList,
    lineStyleContainer
  );

  if (Engine.currentPageSVGs.length > 0) {
    updateGridLayout();
    Engine.cachedPrepData?.viewTransform ? updateTransform() : fitToScreen();
  }
  return el("div", { class: "view-prep" }, [toolbar, preview, status]);
}

/**
 * Adjusts character spacing (x/dx lists), line spacing (y/dy), and inter-element spacing (sibling <text> elements)
 * to scale proportionally with the font size override.
 */
export function adjustMultilineTextSpacing(container: HTMLElement, styles: any[]) {
  const styleOverrides = new Map<string, number>();
  styles.forEach((s: any) => {
    const styleGroupId = s.id.split(":::")[0].replace("#", "");
    if (s.type === "text" && s.fontSizeOverride !== undefined) {
      styleOverrides.set(styleGroupId, s.fontSizeOverride);
    }
  });

  const getFirstCoord = (attrValue: string | null | undefined): number | null => {
    if (!attrValue) return null;
    const firstPart = attrValue.trim().split(/\s+/)[0];
    const val = parseFloat(firstPart);
    return isNaN(val) ? null : val;
  };

  const getMatrixTranslation = (transformStr: string | null): { x: number, y: number } | null => {
    if (!transformStr) return null;
    let match = transformStr.match(/matrix\(([^)]+)\)/);
    if (match) {
      const parts = match[1].split(/[\s,]+/).map(parseFloat);
      if (parts.length === 6) return { x: parts[4], y: parts[5] };
    }
    match = transformStr.match(/translate\(([^)]+)\)/);
    if (match) {
      const parts = match[1].split(/[\s,]+/).map(parseFloat);
      if (parts.length >= 1) return { x: parts[0], y: parts[1] || 0 };
    }
    return null;
  };

  const setMatrixTranslationX = (transformStr: string, newX: number): string => {
    if (transformStr.includes("matrix")) {
      return transformStr.replace(/matrix\(([^)]+)\)/, (fullMatch, matrixContent) => {
        const parts = matrixContent.split(/[\s,]+/).map(parseFloat);
        if (parts.length === 6) {
          parts[4] = newX;
          return `matrix(${parts.join(",")})`;
        }
        return fullMatch;
      });
    } else if (transformStr.includes("translate")) {
      return transformStr.replace(/translate\(([^)]+)\)/, (fullMatch, translateContent) => {
        const parts = translateContent.split(/[\s,]+/).map(parseFloat);
        if (parts.length >= 1) {
          parts[0] = newX;
          return `translate(${parts.join(",")})`;
        }
        return fullMatch;
      });
    }
    return transformStr;
  };

  const setMatrixTranslationY = (transformStr: string, newY: number): string => {
    if (transformStr.includes("matrix")) {
      return transformStr.replace(/matrix\(([^)]+)\)/, (fullMatch, matrixContent) => {
        const parts = matrixContent.split(/[\s,]+/).map(parseFloat);
        if (parts.length === 6) {
          parts[5] = newY;
          return `matrix(${parts.join(",")})`;
        }
        return fullMatch;
      });
    } else if (transformStr.includes("translate")) {
      return transformStr.replace(/translate\(([^)]+)\)/, (fullMatch, translateContent) => {
        const parts = translateContent.split(/[\s,]+/).map(parseFloat);
        if (parts.length === 1) {
          return `translate(${parts[0]},${newY})`;
        } else if (parts.length >= 2) {
          parts[1] = newY;
          return `translate(${parts.join(",")})`;
        }
        return fullMatch;
      });
    }
    return transformStr;
  };

  const helperReset = (svgEl: any) => {
    if (svgEl.getAttribute("data-original-x")) svgEl.setAttribute("x", svgEl.getAttribute("data-original-x"));
    if (svgEl.getAttribute("data-original-dx")) svgEl.setAttribute("dx", svgEl.getAttribute("data-original-dx"));
    if (svgEl.getAttribute("data-original-y")) svgEl.setAttribute("y", svgEl.getAttribute("data-original-y"));
    if (svgEl.getAttribute("data-original-dy")) svgEl.setAttribute("dy", svgEl.getAttribute("data-original-dy"));
    if (svgEl.hasAttribute("data-original-transform")) svgEl.setAttribute("transform", svgEl.getAttribute("data-original-transform") || "");
  };

  if (styleOverrides.size === 0) {
    const allTexts = container.querySelectorAll("text[data-style-group-id]");
    allTexts.forEach(textEl => {
      helperReset(textEl as any);
      textEl.querySelectorAll("tspan").forEach(tspan => helperReset(tspan as any));

      // Restore clip-paths
      let currentEl: any = textEl;
      while (currentEl && currentEl.tagName !== "svg" && currentEl.tagName !== "HTML") {
        const origClip = currentEl.getAttribute("data-original-clip-path");
        if (origClip !== null) {
          if (origClip === "") {
            currentEl.removeAttribute("clip-path");
            currentEl.style.clipPath = "";
          } else {
            currentEl.setAttribute("clip-path", origClip);
            currentEl.style.clipPath = origClip;
          }
          currentEl.removeAttribute("data-original-clip-path");
        }
        currentEl = currentEl.parentElement;
      }
    });
    return;
  }

  const scaleCoordList = (attrValue: string, scaleFactor: number, relative: boolean): string => {
    const parts = attrValue.trim().split(/\s+/);
    if (parts.length === 0 || parts[0] === "") return attrValue;
    const coords = parts.map(parseFloat);
    if (coords.some(isNaN)) return attrValue;

    if (relative) {
      return coords.map(c => c * scaleFactor).join(" ");
    } else {
      const firstVal = coords[0];
      return coords.map((c, i) => i === 0 ? c : firstVal + (c - firstVal) * scaleFactor).join(" ");
    }
  };

  // 1. Group and process <text> elements by their style group for inter-element scaling
  const textElementsByGroup = new Map<string, any[]>();
  container.querySelectorAll("text[data-style-group-id]").forEach(el => {
    const groupId = el.getAttribute("data-style-group-id");
    if (groupId) {
      if (!textElementsByGroup.has(groupId)) textElementsByGroup.set(groupId, []);
      textElementsByGroup.get(groupId)!.push(el as any);
    }
  });

  textElementsByGroup.forEach((elements, groupId) => {
    const newSize = styleOverrides.get(groupId);
    if (newSize === undefined) {
      elements.forEach(helperReset);
      elements.forEach(textEl => {
        textEl.querySelectorAll("tspan").forEach((tspan: any) => helperReset(tspan));

        // Restore clip-paths
        let currentEl: any = textEl;
        while (currentEl && currentEl.tagName !== "svg" && currentEl.tagName !== "HTML") {
          const origClip = currentEl.getAttribute("data-original-clip-path");
          if (origClip !== null) {
            if (origClip === "") {
              currentEl.removeAttribute("clip-path");
              currentEl.style.clipPath = "";
            } else {
              currentEl.setAttribute("clip-path", origClip);
              currentEl.style.clipPath = origClip;
            }
            currentEl.removeAttribute("data-original-clip-path");
          }
          currentEl = currentEl.parentElement;
        }
      });
      return;
    }

    let originalSize = 12;
    const styleObj = styles.find(s => s.id.split(":::")[0].replace("#", "") === groupId);
    if (styleObj && styleObj.fontSize) {
      originalSize = styleObj.fontSize;
    }
    const scaleFactor = newSize / originalSize;

    // Cache original attributes for all text elements and child tspans
    elements.forEach(textEl => {
      const tspans = Array.from(textEl.querySelectorAll("tspan")).map(t => t as any);
      const allNodes = [textEl, ...tspans];
      allNodes.forEach(el => {
        if (!el.getAttribute("data-original-x") && el.hasAttribute("x")) el.setAttribute("data-original-x", el.getAttribute("x") || "");
        if (!el.getAttribute("data-original-dx") && el.hasAttribute("dx")) el.setAttribute("data-original-dx", el.getAttribute("dx") || "");
        if (!el.getAttribute("data-original-y") && el.hasAttribute("y")) el.setAttribute("data-original-y", el.getAttribute("y") || "");
        if (!el.getAttribute("data-original-dy") && el.hasAttribute("dy")) el.setAttribute("data-original-dy", el.getAttribute("dy") || "");
        if (!el.getAttribute("data-original-transform") && el.hasAttribute("transform")) el.setAttribute("data-original-transform", el.getAttribute("transform") || "");
      });

      // Disable clip-paths on this text element and any of its ancestor containers
      let currentEl: any = textEl;
      while (currentEl && currentEl.tagName !== "svg" && currentEl.tagName !== "HTML") {
        if (currentEl.hasAttribute("clip-path") || (currentEl.style.clipPath && currentEl.style.clipPath !== "none")) {
          if (!currentEl.hasAttribute("data-original-clip-path")) {
            currentEl.setAttribute("data-original-clip-path", currentEl.getAttribute("clip-path") || currentEl.style.clipPath || "");
          }
          currentEl.style.clipPath = "none";
          currentEl.removeAttribute("clip-path");
        }
        currentEl = currentEl.parentElement;
      }
    });

    const shiftElement = (el: any, shiftX: number, shiftY: number) => {
      const applyShift = (node: any) => {
        if (shiftX !== 0) {
          const origXAttr = node.getAttribute("data-original-x") || node.getAttribute("x");
          if (origXAttr) {
            const scaledXAttr = scaleCoordList(origXAttr, scaleFactor, false);
            const parts = scaledXAttr.split(/\s+/).map(parseFloat);
            const newXList = parts.map(c => isNaN(c) ? 0 : c + shiftX).join(" ");
            node.setAttribute("x", newXList);
          }
        }
        if (shiftY !== 0) {
          const origYAttr = node.getAttribute("data-original-y") || node.getAttribute("y");
          if (origYAttr) {
            const scaledYAttr = scaleCoordList(origYAttr, scaleFactor, false);
            const parts = scaledYAttr.split(/\s+/).map(parseFloat);
            const newYList = parts.map(c => isNaN(c) ? 0 : c + shiftY).join(" ");
            node.setAttribute("y", newYList);
          } else {
            const origT = node.getAttribute("data-original-transform") || node.getAttribute("transform");
            const tObj = getMatrixTranslation(origT);
            if (tObj && origT) {
              node.setAttribute("transform", setMatrixTranslationY(origT, tObj.y + shiftY));
            }
          }
        }
      };

      applyShift(el);
      el.querySelectorAll("tspan").forEach(applyShift);
    };

    const elementShiftsX = new Map<any, number>();
    const elementShiftsY = new Map<any, number>();
    elements.forEach(el => {
      elementShiftsX.set(el, 0);
      elementShiftsY.set(el, 0);
    });

    // A. Scale within each individual text element (internal tspans / character coordinates)
    elements.forEach(textEl => {
      const tspans = textEl.querySelectorAll("tspan");
      const allNodes = [textEl, ...Array.from(tspans).map(t => t as any)];

      // Scale character-level coordinates (within x, dx, y, dy lists)
      allNodes.forEach(el => {
        const origX = el.getAttribute("data-original-x");
        const origDx = el.getAttribute("data-original-dx");
        const origY = el.getAttribute("data-original-y");
        const origDy = el.getAttribute("data-original-dy");

        if (origX) el.setAttribute("x", scaleCoordList(origX, scaleFactor, false));
        if (origDx) el.setAttribute("dx", scaleCoordList(origDx, scaleFactor, true));
        if (origDy) {
          const origDyTrim = origDy.trim();
          if (!origDyTrim.includes(" ") && (origDyTrim.endsWith("em") || origDyTrim.endsWith("rem"))) {
            // Skip relative unit
          } else {
            el.setAttribute("dy", scaleCoordList(origDy, scaleFactor, true));
          }
        }
        if (origY) {
          if (origY.trim().includes(" ")) {
            el.setAttribute("y", scaleCoordList(origY, scaleFactor, false));
          }
        }
      });

      // Scale internal line-level spacing (vertical distance between multiline tspans)
      if (tspans.length > 1) {
        const firstTspan = tspans[0] as SVGElement;
        const firstYAttr = firstTspan.getAttribute("data-original-y") || firstTspan.getAttribute("y");
        const firstY = getFirstCoord(firstYAttr);
        if (firstY !== null) {
          tspans.forEach((tspan: any, idx: number) => {
            if (idx === 0) return;
            const el = tspan as SVGElement;
            const origYAttr = el.getAttribute("data-original-y") || el.getAttribute("y");
            const origY = getFirstCoord(origYAttr);
            if (origY !== null) {
              const diff = origY - firstY;
              const targetY = firstY + diff * scaleFactor;
              
              const currentYAttr = el.getAttribute("data-original-y") || el.getAttribute("y") || "";
              if (currentYAttr.trim().includes(" ")) {
                const scaledYAttr = scaleCoordList(currentYAttr, scaleFactor, false);
                const parts = scaledYAttr.split(/\s+/).map(parseFloat);
                const shift = targetY - origY;
                const newYList = parts.map(c => isNaN(c) ? 0 : c + shift).join(" ");
                tspan.setAttribute("y", newYList);
              } else {
                tspan.setAttribute("y", targetY.toString());
              }
            }
          });
        }
      }

      // Scale internal word-level spacing (horizontal distance between separate tspans)
      if (tspans.length > 1) {
        const firstTspan = tspans[0] as SVGElement;
        const firstXAttr = firstTspan.getAttribute("data-original-x") || firstTspan.getAttribute("x");
        const firstX = getFirstCoord(firstXAttr);
        if (firstX !== null) {
          tspans.forEach((tspan: any, idx: number) => {
            if (idx === 0) return;
            const el = tspan as SVGElement;
            const origXAttr = el.getAttribute("data-original-x") || el.getAttribute("x");
            const origX = getFirstCoord(origXAttr);
            if (origX !== null) {
              const diff = origX - firstX;
              const targetX = firstX + diff * scaleFactor;
              
              const currentXAttr = el.getAttribute("data-original-x") || el.getAttribute("x") || "";
              if (currentXAttr.trim().includes(" ")) {
                const scaledXAttr = scaleCoordList(currentXAttr, scaleFactor, false);
                const parts = scaledXAttr.split(/\s+/).map(parseFloat);
                const shift = targetX - origX;
                const newXList = parts.map(c => isNaN(c) ? 0 : c + shift).join(" ");
                tspan.setAttribute("x", newXList);
              } else {
                tspan.setAttribute("x", targetX.toString());
              }
            }
          });
        }
      }
    });


    // 1. Calculate bounding box for each text element
    const elementBounds = new Map<any, { minX: number, maxX: number, minY: number, maxY: number, nodes: any[], tx: number }>();

    elements.forEach(el => {
      const parentTObj = getMatrixTranslation(el.getAttribute("data-original-transform") || el.getAttribute("transform"));
      const tx = parentTObj ? parentTObj.x : 0;
      const ty = parentTObj ? parentTObj.y : 0;

      const tspans = Array.from(el.querySelectorAll("tspan")).map(t => t as any);
      const nodesToProcess = tspans.length > 0 ? tspans : [el];
      
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      const nodesData: any[] = [];

      nodesToProcess.forEach(node => {
        const origXAttr = node.getAttribute("data-original-x") || node.getAttribute("x");
        let absX: number[] = [];
        if (origXAttr) {
          absX = origXAttr.trim().split(/\s+/).map(parseFloat).filter((c: number) => !isNaN(c)).map((c: number) => tx + c);
        } else if (node === el) {
          absX = [tx];
        }

        const origYAttr = node.getAttribute("data-original-y") || node.getAttribute("y");
        let absY: number[] = [];
        if (origYAttr) {
          absY = origYAttr.trim().split(/\s+/).map(parseFloat).filter((c: number) => !isNaN(c)).map((c: number) => ty + c);
        } else if (node === el) {
          absY = [ty];
        }

        if (absX.length > 0) {
          const nMinX = Math.min(...absX);
          const nMaxX = Math.max(...absX);
          
          const textContent = node.textContent || "";
          const charCount = textContent.trim().length || 1;
          const estimatedCharWidth = originalSize * 0.55;
          const nRightEdge = absX.length === 1 ? nMaxX + charCount * estimatedCharWidth : nMaxX + estimatedCharWidth;

          if (nMinX < minX) minX = nMinX;
          if (nRightEdge > maxX) maxX = nRightEdge;
        }

        if (absY.length > 0) {
          const nMinY = Math.min(...absY);
          const nMaxY = Math.max(...absY);
          if (nMinY < minY) minY = nMinY;
          if (nMaxY > maxY) maxY = nMaxY;
        }
        
        nodesData.push({ node, absX });
      });

      if (minX !== Infinity) {
        elementBounds.set(el, { minX, maxX, minY, maxY, nodes: nodesData, tx });
      }
    });

    // Scale horizontal distance radially from the center of each independent text element
    elements.forEach(el => {
      const bounds = elementBounds.get(el);
      if (!bounds) return;

      const centerX = (bounds.minX + bounds.maxX) / 2;
      
      bounds.nodes.forEach(({ node, absX }) => {
        if (absX.length > 0) {
          const newAbsX = absX.map((c: number) => centerX + (c - centerX) * scaleFactor);

          const origXAttr = node.getAttribute("data-original-x") || node.getAttribute("x");
          if (origXAttr) {
            // Write back as parent-relative coordinates by subtracting tx
            const newXList = newAbsX.map((c: number) => c - bounds.tx).join(" ");
            node.setAttribute("x", newXList);
          } else if (node === el) {
            // Write back to the matrix transform directly
            const origT = node.getAttribute("data-original-transform") || node.getAttribute("transform");
            if (origT) {
              const newTx = newAbsX[0];
              node.setAttribute("transform", setMatrixTranslationX(origT, newTx));
            }
          }
        }
      });
    });
  });
}

/**
 * Adjusts spacing layout coordinates and directly writes inline attributes/styles
 * for style group overrides in exported SVGs on the main thread.
 */
export function adjustSvgTextSpacingOnMainThread(svgString: string, styles: any[], format?: string): string {
  const hasOverride = styles.some((s: any) => s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined);
  if (!hasOverride) return svgString;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, "image/svg+xml");
    
    const rootSvg = doc.documentElement;
    if (rootSvg) {
      rootSvg.setAttribute("overflow", "visible");
      const existingStyle = rootSvg.getAttribute("style") || "";
      rootSvg.setAttribute("style", `${existingStyle}; overflow: visible !important;`);
    }

    adjustMultilineTextSpacing(doc.documentElement as any, styles);
    
    const styleOverrides = new Map<string, { fontSize?: number; strokeWidth?: number }>();
    styles.forEach((s: any) => {
      const styleGroupId = s.id.split(":::")[0].replace("#", "");
      if (s.fontSizeOverride !== undefined || s.strokeWidthOverride !== undefined) {
        styleOverrides.set(styleGroupId, {
          fontSize: s.fontSizeOverride,
          strokeWidth: s.strokeWidthOverride,
        });
      }
    });

    styleOverrides.forEach((values, gid) => {
      if (values.fontSize !== undefined) {
        doc.querySelectorAll(`text[data-style-group-id="${gid}"]`).forEach((el: any) => {
          el.setAttribute("font-size", values.fontSize!.toString());
          const tStyle = el.getAttribute("style") || "";
          el.setAttribute("style", `${tStyle}; font-size: ${values.fontSize}px !important;`);
          
          el.querySelectorAll("tspan").forEach((t: any) => {
            t.setAttribute("font-size", values.fontSize!.toString());
            const tsStyle = t.getAttribute("style") || "";
            t.setAttribute("style", `${tsStyle}; font-size: ${values.fontSize}px !important;`);
          });
        });
      }
      if (values.strokeWidth !== undefined) {
        const selectors = [
          `path[data-style-group-id="${gid}"]`,
          `line[data-style-group-id="${gid}"]`,
          `rect[data-style-group-id="${gid}"]`,
          `circle[data-style-group-id="${gid}"]`,
          `polygon[data-style-group-id="${gid}"]`,
          `polyline[data-style-group-id="${gid}"]`
        ];
        selectors.forEach(selector => {
          doc.querySelectorAll(selector).forEach((el: any) => {
            el.setAttribute("stroke-width", values.strokeWidth!.toString());
            const existingStyle = el.getAttribute("style") || "";
            el.setAttribute("style", `${existingStyle}; stroke-width: ${values.strokeWidth}px !important;`);
          });
        });
      }
    });

    if (format === "pdf") {
      // Split <tspan> elements with space-separated x coordinate lists into individual character-level tspans
      doc.querySelectorAll("tspan").forEach((tspan: any) => {
        const xAttr = tspan.getAttribute("x");
        const yAttr = tspan.getAttribute("y");
        if (!xAttr || !xAttr.trim().includes(" ")) return;

        const xCoords = xAttr.trim().split(/\s+/);
        const yCoords = yAttr ? yAttr.trim().split(/\s+/) : [];
        const text = tspan.textContent || "";
        
        const parent = tspan.parentNode;
        if (!parent) return;

        const docFragment = doc.createDocumentFragment();
        
        for (let i = 0; i < text.length; i++) {
          const char = text[i];
          const charTspan = doc.createElementNS("http://www.w3.org/2000/svg", "tspan");
          charTspan.textContent = char;
          
          for (let j = 0; j < tspan.attributes.length; j++) {
            const attr = tspan.attributes[j];
            charTspan.setAttribute(attr.name, attr.value);
          }

          const xVal = xCoords[i] !== undefined ? xCoords[i] : xCoords[xCoords.length - 1];
          charTspan.setAttribute("x", xVal);
          
          if (yCoords.length > 0) {
            const yVal = yCoords[i] !== undefined ? yCoords[i] : yCoords[yCoords.length - 1];
            charTspan.setAttribute("y", yVal);
          }

          docFragment.appendChild(charTspan);
        }

        parent.replaceChild(docFragment, tspan);
      });

      // Split <text> elements (without tspans) with space-separated x coordinate lists
      doc.querySelectorAll("text").forEach((textEl: any) => {
        const tspans = textEl.querySelectorAll("tspan");
        if (tspans.length > 0) return;

        const xAttr = textEl.getAttribute("x");
        const yAttr = textEl.getAttribute("y");
        if (!xAttr || !xAttr.trim().includes(" ")) return;

        const xCoords = xAttr.trim().split(/\s+/);
        const yCoords = yAttr ? yAttr.trim().split(/\s+/) : [];
        const text = textEl.textContent || "";

        textEl.textContent = "";

        for (let i = 0; i < text.length; i++) {
          const char = text[i];
          const charTspan = doc.createElementNS("http://www.w3.org/2000/svg", "tspan");
          charTspan.textContent = char;

          const xVal = xCoords[i] !== undefined ? xCoords[i] : xCoords[xCoords.length - 1];
          charTspan.setAttribute("x", xVal);

          if (yCoords.length > 0) {
            const yVal = yCoords[i] !== undefined ? yCoords[i] : yCoords[yCoords.length - 1];
            charTspan.setAttribute("y", yVal);
          }

          textEl.appendChild(charTspan);
        }
      });
    }

    // Strip internal original data attributes so the scaled coordinates become the new baseline
    // if the exported pattern is ever opened again in the app.
    const originalAttrs = ["data-original-x", "data-original-dx", "data-original-y", "data-original-dy", "data-original-transform", "data-original-clip-path"];
    originalAttrs.forEach(attr => {
      doc.querySelectorAll(`[${attr}]`).forEach(el => el.removeAttribute(attr));
    });

    const serializer = new XMLSerializer();
    return serializer.serializeToString(doc);
  } catch (e) {
    console.error("Error adjusting SVG text spacing on main thread:", e);
    return svgString;
  }
}
