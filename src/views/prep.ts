import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/prep-engine";
import "@/views/prep.css";
import {
  renderPrepToolbar, ToolbarActions
} from "@/views/prep-toolbar";
import { handleFileSelection } from "@/lib/file-utils";
import { setupGestures } from "@/lib/gestures";
import { invalidateLoadViewCache } from "@/views/load";
import { saveFileToIDB } from "@/lib/storage";
import { createLayerList } from "@/components/layer-list";
import { createStyleList } from "@/components/style-list";
import { createPageGrid } from "@/components/page-grid";
import { getFlatRangeArray, compressRangeArray } from "@/lib/pagination";
import { adjustMultilineTextSpacing, adjustSvgTextSpacingOnMainThread } from "@/lib/svg-text-spacing";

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
  const layerListComponent = createLayerList(
    () => Engine.cachedPrepData?.layers || [],
    () => { actions.triggerRender(); }
  );
  const layerList = layerListComponent.element;
  const pageGridComponent = createPageGrid({
    onShowPageMenu: (pageIdx, e) => showPageMenu(pageIdx, e),
    onHighlightStyle: (styleGroupId) => {
      highlightedStyleGroupId = styleGroupId;
      applyHighlightToSVGs();
    },
    onReapplyHighlight: () => applyHighlightToSVGs(),
    onUpdateTransform: () => updateTransform()
  });
  const pageGrid = pageGridComponent.element;
  const zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const styleListComponent = createStyleList(
    () => Engine.cachedPrepData?.lineStyles || [],
    {
      onStyleChange: () => actions.triggerRender(),
      onHighlightStyle: (styleGroupId) => {
        highlightedStyleGroupId = styleGroupId;
        applyHighlightToSVGs();
      },
      onLiveUpdateStyle: (styleGroupId, isText, val) => {
        const allSvgElements = pageGrid.querySelectorAll(".page-item svg");
        allSvgElements.forEach(svgEl => {
          const elements = svgEl.querySelectorAll(`[data-style-group-id="${styleGroupId}"]`);
          elements.forEach(el => {
            if (el.closest(".hit-targets-group")) return;
            if (isText) {
              (el as SVGElement).style.fontSize = `${val}px`;
              el.querySelectorAll("tspan").forEach(t => (t as SVGElement).style.fontSize = `${val}px`);
            } else {
              (el as SVGElement).style.strokeWidth = `${val}px`;
            }
          });
        });
        adjustMultilineTextSpacing(pageGrid as HTMLElement, Engine.cachedPrepData?.lineStyles || []);
      }
    }
  );
  const lineStyleContainer = styleListComponent.container;
  const lineStyleList = styleListComponent.list;
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);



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

  const updateGridLayout = (refreshContent = true) => {
    pageGridComponent.update({
      settings,
      activePrepTab,
      svgs: Engine.currentPageSVGs
    }, refreshContent);
  };

  const updateLayerList = layerListComponent.update;

  const updateLineStyleList = styleListComponent.update;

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
      
      const layers = Engine.cachedPrepData?.layers || [];
      const enabledLayers = layers.length > 0 
        ? layers.filter((l: any) => l.visible !== false).map((l: any) => l.id)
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
      const layers = Engine.cachedPrepData?.layers || [];
      const enabledLayers = layers.length > 0 
        ? layers.filter((l: any) => l.visible !== false).map((l: any) => l.id)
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

  const cleanupGestures = setupGestures({
    element: preview,
    onZoom: (zoomDelta, midX, midY) => {
      applyZoom(zoomScale * zoomDelta, midX, midY);
    },
    onPan: (dx, dy) => {
      panX += dx;
      panY += dy;
      updateTransform();
    },
    onPointerDown: (e) => {
      if (settings.isDraggingOverlap) {
        overlapDragStart = { 
          x: e.clientX, 
          y: e.clientY, 
          h: Math.round(settings.currentHorizontalMargin), 
          v: Math.round(settings.currentVerticalMargin), 
          o: Math.round(settings.currentOverlap) 
        };
        isPanning = false;
      } else {
        isPanning = true;
      }
      updateCursor();
    },
    onDrag: (e, dx, dy) => {
      if (settings.isDraggingOverlap) {
        // Use total displacement relative to start position instead of delta for smoother dragging
        const totalDx = (overlapDragStart.x - e.clientX) / zoomScale;
        const totalDy = (overlapDragStart.y - e.clientY) / zoomScale;
        const delta = Math.abs(totalDx) > Math.abs(totalDy) ? totalDx : totalDy;
        const newVal = Math.max(0, Math.round(overlapDragStart.o + delta));

        settings.currentHorizontalMargin = newVal;
        settings.currentVerticalMargin = newVal;
        settings.currentOverlap = newVal;

        actions.updateGridLayout(false);

        // Update toolbar inputs directly
        const hInput = document.querySelector(".h-margin-group .stepper-input") as HTMLInputElement;
        const vInput = document.querySelector(".v-margin-group .stepper-input") as HTMLInputElement;
        const oInput = document.querySelector(".overlap-group .stepper-input") as HTMLInputElement;
        
        if (hInput) hInput.value = newVal.toString();
        if (vInput) vInput.value = newVal.toString();
        if (oInput) oInput.value = newVal.toString();
        return false; // Prevent panning
      }
    },
    onPointerUp: (e, clickDist) => {
      if (clickDist < 5 && activePrepTab === "styles") {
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
      isPanning = !settings.isDraggingOverlap;
      updateCursor();
      if (settings.isDraggingOverlap) {
        settings.isDraggingOverlap = false; // Reset mode after release
        actions.refreshView();
      }
    }
  });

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


