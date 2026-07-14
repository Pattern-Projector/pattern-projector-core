import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/prep-engine";
import "@/views/prep.css";
import {
  renderPrepToolbar, ToolbarActions
} from "@/views/prep-toolbar";

let activePrepTab: "stitch" | "layers" | "styles" = "stitch";

export function renderPrepView() {
  let highlightedStyleGroupId: string | null = null; // State for currently highlighted style group
  let showStylesAsGrid = false;

  // Determine mime type at a higher scope for use across functions
  const mime = state.fileData instanceof File
    ? state.fileData.type
    : (state.currentFileName.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "application/pdf");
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
    const bookmarkedGroupIds = new Set(
      styles.filter((s: any) => s.bookmarked).map((s: any) => s.id.split(":::")[0].replace("#", ""))
    );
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
      const svgWrapper = p.querySelector(".page-svg-wrapper") as HTMLElement;

      // Update SVG content only if it has changed and refreshContent is true
      if (refreshContent && p.dataset.svgHash !== svg) {
        p.dataset.svgHash = svg;
        // Using innerHTML here is safer for the diverse SVG output from MuPDF
        svgWrapper.innerHTML = svg;
        const svgEl = svgWrapper.querySelector("svg");
        if (svgEl) {
          svgEl.style.width = "100%";
          svgEl.style.height = "100%";

          const hitTargetsGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
          hitTargetsGroup.setAttribute("class", "hit-targets-group");
          hitTargetsGroup.style.pointerEvents = "auto";

          const interactiveElements = svgEl.querySelectorAll("[data-style-group-id]");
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

      const sampleDiv = chip.querySelector(".line-sample") as HTMLElement;
      if (sampleDiv) {
        if (s.type === "path") {
          if (s.fill && (!s.stroke || s.stroke === "none")) {
            sampleDiv.innerHTML = `<svg width="30" height="20"><rect x="3" y="3" width="24" height="14" fill="${s.fill}" rx="2" /></svg>`;
          } else {
            sampleDiv.innerHTML = `<svg width="30" height="20"><line x1="0" y1="10" x2="30" y2="10" stroke="${s.stroke}" stroke-width="${s.width || 2}" stroke-dasharray="${s.dash}" /></svg>`;
          }
        } else if (s.type === "text") {
          const fontSize = s.fontSize || 12;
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

      const pagesToRender = Engine.getPageNumbers(settings.currentPageRange, Engine.cachedPrepData.pageCount, settings.currentLineCount);
      const { pageWidth, pageHeight } = settings;
      const results = new Array(pagesToRender.length).fill("");
      let completedCount = 0;
      pagesToRender.forEach((idx, resultIdx) => {
        if (idx === -1) { results[resultIdx] = `<svg></svg>`; completedCount++; }
        else { results[resultIdx] = `<svg viewBox="0 0 ${pageWidth} ${pageHeight}"><rect width="100%" height="100%" fill="white"/><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="#999" font-family="sans-serif">Loading...</text></svg>`; }
      });

      // For PDFs, show placeholders immediately. For SVGs, keep existing content until processed to avoid flickering.
      if (mime !== "image/svg+xml") handleWorkerData({ type: "RESULT", svgs: [...results] });
      if (completedCount === pagesToRender.length) return;

      pagesToRender.forEach(async (idx, resultIdx) => {
        if (idx === -1) return;
        const taskId = Engine.currentSessionId;
        try {
          const data = await Engine.runTask(Engine.currentPdfBuffer!, mime, {
            type: "RENDER", enabledLayers, disabledStyleIds, pageRange: `${idx + 1}-${idx + 1}`,
            renderIndividual: true, gridDimensions: Engine.cachedPrepData!.dimensions, pageCount: Engine.cachedPrepData!.pageCount, mimeType: mime,
          });
          if (taskId !== Engine.currentSessionId) return; // Drop stale results
          results[resultIdx] = data.svgs[0];
          handleWorkerData({ type: "RESULT", svgs: [...results] });
        } catch (err) {}
      });
    }, 300);
  };

  async function handleWorkerData(data: any) {
    if (data.sessionId && data.sessionId !== Engine.currentSessionId) return;
    const { type, layers, pageCount, svgs, svg, renderIndividual, styles } = data;
    if (renderIndividual === false && Engine.currentPageSVGs.length > 1) return;
    if (type === "METADATA") {
      status.textContent = `PDF: ${pageCount} pages loaded.`;
      if (Engine.cachedPrepData) {
        Engine.cachedPrepData.pageCount = pageCount;
        Engine.cachedPrepData.dimensions = data.dimensions;
      }
      settings.pageWidth = data.dimensions.width;
      settings.pageHeight = data.dimensions.height;
      triggerRender();
    } else if (type === "LAYERS") {
      status.textContent = `Layers loaded: ${layers.length}`;
      updateLayerList(); triggerRender();
    } else if (type === "STYLES") {
      // The Engine now handles the merging of hydrated visibility state
      updateLineStyleList();
      Engine.debouncedPersist(); // Save styles to IDB as soon as they are extracted
    } else if (type === "RESULT") {
      const isFirst = !Engine.cachedPrepData?.viewTransform || (panX === 0 && panY === 0 && zoomScale === 1);
      Engine.updateCurrentSVGs(svgs || [svg]);
      if (Engine.cachedPrepData) Engine.cachedPrepData.svgs = [...Engine.currentPageSVGs];
      applyHighlightToSVGs(); // Re-apply highlights after SVG content updates
      updateGridLayout(true); (isFirst || (panX === 0 && panY === 0)) ? fitToScreen() : updateTransform();
    } else if (type === "EXPORT_RESULT") {
      let exportData = data.data;
      if (data.isSvgIntermediate) {
        status.textContent = "Finalizing PDF...";
        exportData = await Engine.convertSvgsToPdf(
          data.svgs || data.svg, 
          data.dimensions.width, 
          data.dimensions.height, 
          data.fileName
        );
      }
      const blob = new Blob([exportData], { type: data.format === "pdf" ? "application/pdf" : "image/svg+xml" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = `${data.fileName || "pattern"}.${data.format}`;
      a.click(); URL.revokeObjectURL(url);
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
    triggerExport: (format, stitch, fileName) => {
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

  const startWorkerTasks = (buf: ArrayBuffer) => {
    // Ensure cached data object exists so worker handlers can populate it
    if (!Engine.cachedPrepData) {
      Engine.setCachedPrepData({
        fileName: state.currentFileName, pdfBuffer: buf, layers: null,
        dimensions: null, lineStyles: null, pageCount: 0, svgs: null,
        viewTransform: transform,
      });
    }
    if (mime === "image/svg+xml") {
      const text = new TextDecoder().decode(buf);
      Engine.postToWorker({ type: "GET_SVG_METADATA", svgString: text, mimeType: mime });
    } else {
      Engine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    }
    Engine.postToWorker({ type: "GET_LAYERS", pdfBuffer: buf, mimeType: mime });
  };

  if (state.fileData && !Engine.currentPdfBuffer && Engine.currentPageSVGs.length === 0) {
    if (mime === "image/svg+xml") {
      state.fileData.text().then(text => {
        Engine.resetSession(state.currentFileName);
        Engine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: transform });
        const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
        if (svgEl && Engine.cachedPrepData) Engine.cachedPrepData.dimensions = { width: svgEl.viewBox.baseVal.width || 1000, height: svgEl.viewBox.baseVal.height || 1000 };
        Engine.updateCurrentSVGs([text]);
        updateGridLayout(true); fitToScreen();
        state.fileData!.arrayBuffer().then(buf => {
          Engine.setPdfBuffer(buf);
          startWorkerTasks(buf);
        });
      });
    } else {
      const fileToProcess = state.fileData instanceof File ? state.fileData : new File([state.fileData], state.currentFileName, { type: state.fileData.type });
      const reader = new FileReader();
      reader.onload = () => { 
        const buf = reader.result as ArrayBuffer;
        Engine.resetSession(state.currentFileName);
        Engine.setPdfBuffer(buf); 
        startWorkerTasks(buf);
      };
      reader.readAsArrayBuffer(fileToProcess);
    }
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
