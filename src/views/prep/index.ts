import { parseSvgLengthToPixels } from "@/lib/unit-utils";
import { getPageNumbers } from "@/lib/pagination";
import { state, type ViewResult } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/prep/engine";
import "@/views/prep/style.css";
import {
  renderPrepToolbar, ToolbarActions
} from "@/views/prep/toolbar";
import { handleFileSelection, sniffMimeType } from "@/lib/file-utils";
import { invalidateLoadViewCache } from "@/views/load";
import { saveFileToIDB } from "@/lib/storage";
import { createLayerList } from "@/components/layer-list";
import { createStyleList } from "@/components/style-list";
import { createPageGrid } from "@/components/page-grid";
import * as Interaction from "@/views/prep/interaction";
import { convertSvgsToPdf } from "@/lib/pdf-export";
import { adjustMultilineTextSpacing, adjustSvgTextSpacingOnMainThread } from "@/lib/svg-text-spacing";

export interface PrepViewState {
  activeTab: "stitch" | "layers" | "styles";
  highlightedStyleGroupId: string | null;
  showStylesAsGrid: boolean;
  loadPendingExport: boolean;
  mime: string;
  zoomScale: number;
  panX: number;
  panY: number;
  isPanning: boolean;
  overlapDragStart: { x: number; y: number; h: number; v: number; o: number };
  renderTimeout: number | null;
  isReadingFile: boolean;
  initialTransformX: number;
  initialTransformY: number;
}


let activePrepTab: "stitch" | "layers" | "styles" = "stitch";
let isReadingFile = false;

// Proxy functions to ensure background tasks update the active DOM elements, 
// even if they were started by a previous closure of renderPrepView.
let currentUpdateGridLayout: ((refresh?: boolean) => void) | null = null;
let currentApplyHighlight: (() => void) | null = null;
let currentUpdateTransform: (() => void) | null = null;
let currentFitToScreen: (() => void) | null = null;
let currentSetStatus: ((text: string) => void) | null = null;
let currentUpdateLayerList: (() => void) | null = null;
let currentUpdateLineStyleList: (() => void) | null = null;

export function renderPrepView(): ViewResult {
  const transform = Engine.cachedPrepData?.viewTransform || { zoom: 1, x: 0, y: 0 };
  const vs: PrepViewState = {
    activeTab: activePrepTab,
    highlightedStyleGroupId: null,
    showStylesAsGrid: false,
    loadPendingExport: false,
    mime: state.fileData instanceof File ? state.fileData.type : "",
    zoomScale: Engine.cachedPrepData?.viewTransform?.zoom || 1,
    panX: Engine.cachedPrepData?.viewTransform?.x || 0,
    panY: Engine.cachedPrepData?.viewTransform?.y || 0,
    isReadingFile: false,
    isPanning: false,
    overlapDragStart: { x: 0, y: 0, h: 0, v: 0, o: 0 },
    renderTimeout: null,
    initialTransformX: 0,
    initialTransformY: 0,
  };

  if (!vs.mime) vs.mime = state.currentFileName.toLowerCase().endsWith(".svg") ? "image/svg+xml" : "application/pdf";

  const { settings } = Engine;
  const activePointers = new Map<number, { x: number; y: number }>();

  const refreshView = () => state.triggerNotify();
  const spinner = el("span", { class: "material-symbols-rounded spinning spinner" }, ["progress_activity"]);
  const loadingText = el("div", { class: "loading-text" }, [t("Core.loading")]);
  const status = el("div", { class: "full-page-loader" }, [spinner, loadingText]);
  const layerListComponent = createLayerList(
    () => Engine.cachedPrepData?.layers || [],
    () => { actions.triggerRender(); }
  );
  const layerList = layerListComponent.container;
  
  let deps: Interaction.PrepInteractionDeps;
const pageGridComponent = createPageGrid({
    onShowPageMenu: (pageIdx, e) => Interaction.showPageMenu(deps, pageIdx, e),
    onHighlightStyle: (styleGroupId) => {
      vs.highlightedStyleGroupId = styleGroupId;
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
        vs.highlightedStyleGroupId = styleGroupId;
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





  const updateTransform = (saveToCache: boolean = true) => {
    zoomWrapper.style.transform = `translate(${vs.panX}px, ${vs.panY}px) scale(${vs.zoomScale})`;
    // Counter-scale buttons so they remain a constant size on the screen regardless of zoom
    pageGrid.querySelectorAll<HTMLElement>(".page-more-btn").forEach(btn => {
      btn.style.transform = `translate(-50%, -50%) scale(${1 / vs.zoomScale})`;
    });

    if (saveToCache && Engine.cachedPrepData) {
      Engine.cachedPrepData.viewTransform = { zoom: vs.zoomScale, x: vs.panX, y: vs.panY };
    }
  };

  

  /** Applies or removes the highlight class based on vs.highlightedStyleGroupId state. */
  const applyHighlightToSVGs = () => {
    const allSvgElements = pageGrid.querySelectorAll(".page-item svg");
    // Only apply highlights if the "Styles" tab is active
    if (vs.activeTab !== "styles") {
      vs.highlightedStyleGroupId = null; // Clear any active highlight
    }
    const styles = Engine.cachedPrepData?.lineStyles || [];
    const bookmarkedGroupIds = vs.activeTab === "styles"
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

    const disabledStyleGroupIds = new Set(
      styles
        .filter((s: any) => s.visible === false)
        .map((s: any) => s.id.split(":::")[0].replace("#", ""))
    );

    allSvgElements.forEach(svgEl => {
      const elementsToHighlight = svgEl.querySelectorAll("[data-style-group-id]");
      elementsToHighlight.forEach(el => {
        const elementStyleGroupId = el.getAttribute("data-style-group-id");
        const isHidden = elementStyleGroupId ? disabledStyleGroupIds.has(elementStyleGroupId) : false;
        (el as SVGElement).style.display = isHidden ? "none" : "";
        if (el.closest(".hit-targets-group")) return;
        if (vs.highlightedStyleGroupId && elementStyleGroupId === vs.highlightedStyleGroupId) {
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
      if (vs.highlightedStyleGroupId && chipStyleGroupId === vs.highlightedStyleGroupId) {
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
      activePrepTab: vs.activeTab,
      svgs: Engine.currentPageSVGs
    }, refreshContent);
  };

  const updateLayerList = layerListComponent.update;

  const updateLineStyleList = styleListComponent.update;

  

  /** 
   * Throttles rendering to prevent excessive worker tasks during layout adjustments.
   * It checks the cache for existing pages and requests only new or modified 
   * content from the worker pool.
   */
  const triggerRender = () => {
    vs.highlightedStyleGroupId = null; // Clear highlights on new render cycle
    applyHighlightToSVGs();

    const expectedPages = Engine.cachedPrepData?.pageCount
      ? getPageNumbers(settings.currentPageRange, Engine.cachedPrepData.pageCount, settings.currentLineCount).length
      : 0;
    const hasExistingContent = Engine.currentPageSVGs.length > 0 &&
      Engine.currentPageSVGs.length === expectedPages &&
      !Engine.currentPageSVGs.some(s => s.includes("Loading..."));

    if (!hasExistingContent) {
      status.style.display = "flex";
      loadingText.textContent = t("Core.loading") || "";
    }
    
    const disabledStyleIds = Array.from(lineStyleList.querySelectorAll(".layer-chip[data-style-id]:not(.active)")).map((chip) => (chip as HTMLElement).dataset.styleId || "");
    
    let runMime = vs.mime;
    if (Engine.currentPdfBuffer) {
      runMime = sniffMimeType(Engine.currentPdfBuffer) || vs.mime;
    }

    Engine.requestRender(runMime, disabledStyleIds, (placeholders) => {
      if (!hasExistingContent) {
        handleWorkerData({ type: "RESULT", svgs: placeholders });
      }
    });
  };

  const handleMetadata = (data: any) => {
    if (currentSetStatus) currentSetStatus(`PDF: ${data.pageCount} pages loaded.`);
    if (Engine.cachedPrepData) {
      Engine.cachedPrepData.pageCount = data.pageCount;
      Engine.cachedPrepData.dimensions = data.dimensions;
    }
    settings.pageWidth = data.dimensions.width;
    settings.pageHeight = data.dimensions.height;
    triggerRender();
  };

  const handleLayers = (data: any) => {
    if (currentSetStatus) currentSetStatus(`Layers loaded: ${data.layers.length}`);
    if (currentUpdateLayerList) currentUpdateLayerList();
    triggerRender();
  };

  const handleStyles = (data: any) => {
    // The Engine now handles the merging of hydrated visibility state
    if (currentUpdateLineStyleList) currentUpdateLineStyleList();
    triggerRender(); // Ensure the pattern is re-rendered to respect default style visibilities
    Engine.debouncedPersist(); // Save styles to IDB as soon as they are extracted
  };

  const handleResult = (data: any) => {
    const isFirst = !Engine.cachedPrepData?.viewTransform || (vs.panX === 0 && vs.panY === 0 && vs.zoomScale === 1);
    Engine.updateCurrentSVGs(data.svgs || [data.svg]);
    if (Engine.cachedPrepData) Engine.cachedPrepData.svgs = [...Engine.currentPageSVGs];
    
    if (currentApplyHighlight) currentApplyHighlight();
    if (currentUpdateGridLayout) currentUpdateGridLayout(true);

    if (isFirst || (vs.panX === 0 && vs.panY === 0)) {
      if (currentFitToScreen) currentFitToScreen();
    } else {
      if (currentUpdateTransform) currentUpdateTransform();
    }
    
    // Workaround for Chromium SVG rendering bug:
    // Forcing `GET_STYLES` + DOM recreation fixes the initial paint on the stitch tab
    // because it forces Chromium to rebuild the layout after heavy worker activity.
    // NOTE: This hack relies on DOM mutations (like toggling our loader overlay) 
    // to force Chromium to recalculate layout and correctly paint the complex SVG content.
    if (vs.activeTab === "stitch" && Engine.cachedPrepData && Engine.cachedPrepData.lineStyles === null) {
      setTimeout(() => {
        Engine.fetchStyles(refreshView);
      }, 500);
    } else {
      status.style.display = "none";
    }
  };

  const handleExportResult = async (data: any) => {
    let exportData = data.data;
    const lineStyles = Engine.cachedPrepData?.lineStyles || [];
    if (data.format === "svg" && exportData) {
      const svgString = new TextDecoder().decode(exportData);
      const adjustedSvg = adjustSvgTextSpacingOnMainThread(svgString, lineStyles, "svg");
      exportData = new TextEncoder().encode(adjustedSvg);
    } else if (data.isSvgIntermediate) {
      status.style.display = "flex";
      loadingText.textContent = "Finalizing PDF...";
      let svgInput = data.svgs || data.svg;
      if (Array.isArray(svgInput)) {
        svgInput = svgInput.map((s: string) => adjustSvgTextSpacingOnMainThread(s, lineStyles, "pdf"));
      } else if (typeof svgInput === "string") {
        svgInput = adjustSvgTextSpacingOnMainThread(svgInput, lineStyles, "pdf");
      }
      exportData = await convertSvgsToPdf(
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

    if (vs.loadPendingExport) {
      vs.loadPendingExport = false;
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
    
    status.style.display = "none";
  };

  const handleError = (data: any) => {
    console.error("[PrepView] Worker reported error:", data.message);
    status.style.display = "flex";
    loadingText.textContent = `Error: ${data.message}`;
    alert(`Export failed: ${data.message}`);
  };

  async function handleWorkerData(data: any) {
    if (data.sessionId && data.sessionId !== Engine.currentSessionId) return;
    if (data.renderIndividual === false && Engine.currentPageSVGs.length > 1) return;
    
    switch (data.type) {
      case "METADATA": handleMetadata(data); break;
      case "LAYERS": handleLayers(data); break;
      case "STYLES": handleStyles(data); break;
      case "RESULT": handleResult(data); break;
      case "EXPORT_RESULT": await handleExportResult(data); break;
      case "ERROR": handleError(data); break;
    }
  }

  const actions: ToolbarActions = {
    triggerRender: () => { triggerRender(); Engine.debouncedPersist(); }, 
    updateGridLayout: (refresh) => { updateGridLayout(refresh); Engine.debouncedPersist(); },
    fitToScreen: () => Interaction.fitToScreen(deps), 
    refreshView: () => { refreshView(); Engine.debouncedPersist(); },
    triggerExport: (format, stitch, fileName, loadAfterExport) => {
      vs.loadPendingExport = !!loadAfterExport;
      const layers = Engine.cachedPrepData?.layers || [];
      const enabledLayers = layers.length > 0 
        ? layers.filter((l: any) => l.visible !== false).map((l: any) => l.id)
        : null;
      const disabledStyleIds = Array.from(lineStyleList.querySelectorAll(".layer-chip[data-style-id]:not(.active)")).map((chip) => (chip as HTMLElement).dataset.styleId || "");
      Engine.triggerExport(enabledLayers, disabledStyleIds, format, stitch, fileName);
    },
  };


  deps = {
    vs, preview, pageGrid, lineStyleList: styleListComponent.list, 
    actions, updateTransform, updateLineStyleList: styleListComponent.update
  };
  const cleanupGestures = Interaction.setupPrepInteractions(deps);

  

  


  // Initialize worker listener once
  Engine.initEngine(handleWorkerData);

  currentUpdateGridLayout = updateGridLayout;
  currentApplyHighlight = applyHighlightToSVGs;
  currentUpdateTransform = updateTransform;
  currentFitToScreen = () => Interaction.fitToScreen(deps);
  currentUpdateLayerList = updateLayerList;
  currentUpdateLineStyleList = updateLineStyleList;
  currentSetStatus = (text: string) => { 
    status.style.display = "flex";
    loadingText.textContent = text; 
  };

  const startWorkerTasks = (buf: ArrayBuffer) => {
    // Ensure cached data object exists so worker handlers can populate it
    if (!Engine.cachedPrepData) {
      Engine.setCachedPrepData({
        fileName: state.currentFileName, pdfBuffer: buf, layers: null,
        dimensions: null, lineStyles: null, pageCount: 0, svgs: null,
        viewTransform: transform,
      });
    }

    // Always determine the correct vs.mime type from the buffer signature to avoid worker crashes
    let actualMime = sniffMimeType(buf) || "application/pdf";
    
    vs.mime = actualMime; // Ensure subsequent tasks like RENDER use the corrected vs.mime type

    if (actualMime === "image/svg+xml") {
      const text = new TextDecoder().decode(buf);
      Engine.postToWorker({ type: "GET_SVG_METADATA", svgString: text, mimeType: actualMime });
    } else {
      Engine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: actualMime });
    }
    Engine.postToWorker({ type: "GET_LAYERS", pdfBuffer: buf, mimeType: actualMime });
  };

  // Check if we need to load a new file
  const isNewFile = state.fileData && Engine.cachedPrepData?.fileName !== state.currentFileName;
  
  if (isNewFile) {
    if (isReadingFile) {
       // Already reading, just show loading state
       status.style.display = "flex";
       loadingText.textContent = t("Core.loading") || "";
    } else {
    
    isReadingFile = true;
    if (state.fileData) {
      const fileToProcess = state.fileData instanceof File ? state.fileData : new File([state.fileData], state.currentFileName, { type: state.fileData.type });
      
      // Clear old state before reading new file
      Engine.resetSession(state.currentFileName);
    
      const reader = new FileReader();
      reader.onerror = () => { isReadingFile = false; };
      reader.onload = () => { 
        isReadingFile = false;
        const buf = reader.result as ArrayBuffer;
        let actualMime = sniffMimeType(buf) || "application/pdf";
        vs.mime = actualMime;

        if (actualMime === "image/svg+xml") {
          const text = new TextDecoder().decode(buf);
          Engine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: new ArrayBuffer(0), layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: transform });
          const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
          if (svgEl && Engine.cachedPrepData) {
            const vb = svgEl.viewBox.baseVal;
            let w = vb.width || 1000;
            let h = vb.height || 1000;
            w = parseSvgLengthToPixels(svgEl.getAttribute("width"), w);
            h = parseSvgLengthToPixels(svgEl.getAttribute("height"), h);
            Engine.cachedPrepData.dimensions = { width: w, height: h };
          }
          Engine.updateCurrentSVGs([text]);
          updateGridLayout(true); Interaction.fitToScreen(deps);
          Engine.setPdfBuffer(buf);
          startWorkerTasks(buf);
        } else {
          Engine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: buf, layers: null, pageCount: 0, lineStyles: null, dimensions: null, svgs: null, viewTransform: null });
          Engine.setPdfBuffer(buf); 
          startWorkerTasks(buf);
        }
      };
      reader.readAsArrayBuffer(fileToProcess);
      status.style.display = "flex";
      loadingText.textContent = t("Core.loading") || "";
    } else {
      isReadingFile = false;
    }
    }
  } else if (Engine.currentPdfBuffer) {
    updateLayerList(); 
    updateLineStyleList();
    
    // If we have the buffer but no metadata/layers (e.g. background task didn't finish), retry.
    if (!Engine.cachedPrepData?.pageCount || !Engine.cachedPrepData?.layers) {
      startWorkerTasks(Engine.currentPdfBuffer);
    }

    const expectedPages = getPageNumbers(settings.currentPageRange, Engine.cachedPrepData?.pageCount || 1).length;
    if (Engine.currentPageSVGs.length !== expectedPages && Engine.cachedPrepData?.pageCount) {
      triggerRender();
    }
  }

  const toolbar = renderPrepToolbar(
    settings,
    actions,
    vs.activeTab,
    (tab) => {
      activePrepTab = tab as any;
      vs.activeTab = tab as any;
      if (tab === "layers") Engine.fetchLayers(refreshView);
      if (tab === "styles") Engine.fetchStyles(refreshView);
      const isStyleTab = vs.activeTab === "styles";
      vs.highlightedStyleGroupId = isStyleTab ? vs.highlightedStyleGroupId : null;
      applyHighlightToSVGs();
      refreshView();
    },
    layerList,
    lineStyleContainer
  );

  if (Engine.currentPageSVGs.length > 0) {
    updateGridLayout();
    const isFullyLoaded = !Engine.currentPageSVGs.some(svg => svg.includes("Loading..."));
    Engine.cachedPrepData?.viewTransform ? updateTransform() : Interaction.fitToScreen(deps, isFullyLoaded);
    if (isFullyLoaded) {
      status.style.display = "none";
    }
  }
  const element = el("div", { class: "view-prep" }, [toolbar, preview, status]) as HTMLElement;
  return {
    element,
    destroy: () => {
      cleanupGestures();
      currentUpdateGridLayout = null;
      currentApplyHighlight = null;
      currentUpdateTransform = null;
      currentFitToScreen = null;
      currentSetStatus = null;
      currentUpdateLayerList = null;
      currentUpdateLineStyleList = null;
    },
  };
}


