import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import MupdfWorker from "@/mupdf-worker.ts?worker";
import { getPageNumbers } from "@/lib/pdf-logic";
import "@/views/prep.css";
import {
  renderStitchMenu,
  showExportModal,
  renderGlobalControls,
  ToolbarActions,
  ToolbarState,
} from "@/components/toolbar-menus";

/**
 * WORKER POOL & TASK ORCHESTRATION
 * Reuses MuPDF workers to eliminate boot time while maintaining render isolation.
 */
const MAX_WORKERS = Math.min(navigator.hardwareConcurrency || 3, 4);
const workerPool: { w: Worker; busy: boolean }[] = [];

function getWorkerFromPool() {
  const available = workerPool.find((slot) => !slot.busy);
  if (available) {
    available.busy = true;
    return available;
  }
  if (workerPool.length < MAX_WORKERS) {
    const w = new MupdfWorker();
    const slot = { w, busy: true };
    workerPool.push(slot);
    return slot;
  }
  return null;
}

async function runTask(
  pdfBuffer: ArrayBuffer,
  mimeType: string,
  message: any,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const poll = setInterval(() => {
      const slot = getWorkerFromPool();
      if (!slot) return;
      clearInterval(poll);

      const taskStartTime = performance.now();
      slot.w.onmessage = (e) => {
        console.log(
          `[Prep] Task ${message.type} complete in ${(performance.now() - taskStartTime).toFixed(2)}ms`,
        );
        slot.busy = false;
        resolve(e.data);
      };
      slot.w.onerror = (e) => {
        slot.busy = false;
        reject(e);
      };
      slot.w.postMessage({ ...message, pdfBuffer, mimeType }, [
        pdfBuffer.slice(0),
      ]);
    }, 10);
  });
}

const worker = new MupdfWorker();

let cachedPrepData: {
  fileName: string;
  pdfBuffer: ArrayBuffer | null;
  layers: any[] | null;
  pageCount: number;
  lineStyles: any[] | null;
  dimensions: { width: number; height: number } | null;
  svgs: string[] | null;
} | null = null;
let isFetchingStyles = false;

let settings: ToolbarState = {
  currentLineCount: 1,
  currentLineDirection: "column",
  currentVerticalAlignment: "top",
  currentHorizontalMargin: 0,
  currentVerticalMargin: 0,
  currentPageRange: "1-",
  exportFormat: "svg",
  showAdvancedStitch: false,
  pageWidth: 595, // Default A4
  pageHeight: 842, // Default A4
  pageCount: 1, // Default to 1 page
};

let currentPdfBuffer: ArrayBuffer | null = null;
let zoomScale = 1;
let panX = 0;
let panY = 0;
let currentPageSVGs: string[] = [];
let lastFileName = "";
const pageCache = new Map<number, string>();
let lastRenderKey = "";

const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist = 0;
let lastPinchMidX = 0;
let lastPinchMidY = 0;
let activePrepTab: "stitch" | "layers" | "lines" = "stitch";

let onWorkerMessage: ((data: any) => void) | null = null;

/**
 * MAIN WORKER HANDLER
 * Updates the persistent cache for the current session.
 */
worker.onmessage = (event) => {
  console.log(`[Prep] Main worker message: ${event.data.type}`);

  if (cachedPrepData && event.data.type === "LAYERS") {
    cachedPrepData.layers = event.data.layers;
    cachedPrepData.pageCount = event.data.pageCount;
    cachedPrepData.dimensions = event.data.dimensions;
    // Update settings with the actual page count and dimensions
    console.log(
      `[Prep Worker Message] Received pageCount: ${event.data.pageCount}, dimensions:`,
      event.data.dimensions,
    );
    settings.pageWidth = event.data.dimensions.width;
    settings.pageHeight = event.data.dimensions.height;
    settings.pageCount = event.data.pageCount; // Update pageCount in settings
  } else if (cachedPrepData && event.data.type === "STYLES") {
    cachedPrepData.lineStyles = event.data.styles;
    isFetchingStyles = false; // Reset flag after styles are fetched
  }

  if (onWorkerMessage) onWorkerMessage(event.data);
};

export function preRenderPDF(file: File) {
  console.log("[Prep] preRenderPDF starting");
  if (cachedPrepData?.fileName === file.name) return;

  // Reset settings for new pattern
  settings.currentPageRange = "1-";
  settings.currentLineCount = 1;
  settings.pageWidth = 595; // Reset to default
  settings.pageHeight = 842; // Reset to default
  settings.pageCount = 1;

  cachedPrepData = {
    fileName: file.name,
    pdfBuffer: null,
    layers: null,
    dimensions: null,
    lineStyles: null,
    pageCount: 0,
    svgs: null,
    // Ensure initial settings are reflected in cachedPrepData
  };
  const reader = new FileReader();
  reader.onload = () => {
    cachedPrepData!.pdfBuffer = reader.result as ArrayBuffer;
    // Also update the local currentPdfBuffer if we are currently in the prep view
    if (state.currentFileName === file.name) {
      currentPdfBuffer = cachedPrepData!.pdfBuffer;
    }
    worker.postMessage({
      type: "GET_LAYERS",
      pdfBuffer: reader.result,
      mimeType: file.type,
      // No pageRange needed here, as it's for initial metadata fetching
    });
  };
  reader.readAsArrayBuffer(file);
}

export function renderPrepView() {
  const viewInitStartTime = performance.now();
  let renderTimeout: number | null = null;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };

  if (lastFileName !== state.currentFileName) {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    pageCache.clear();
    lastRenderKey = "";
    currentPageSVGs = [];
    // Reset settings to defaults when a new file is loaded
    lastFileName = state.currentFileName;
  }

  const refreshView = () => state.triggerNotify();
  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);

  // Apply the shared menu class to lists so they behave as siblings to Global Controls
  const layerList = el("div", { class: "layer-list toolbar-menu-content" }),
    lineStyleList = el("div", { class: "layer-list toolbar-menu-content" });

  const pageGrid = el("div", { class: "page-grid" }),
    zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);
  let lineStyles: any[] | null = null;

  /** UI UPDATE FUNCTIONS **/
  const updateTransform = () => {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
  };

  const fitToScreen = () => {
    const rect = preview.getBoundingClientRect();
    const gridW = pageGrid.scrollWidth,
      gridH = pageGrid.scrollHeight;
    if (gridW <= 0 || gridH <= 0) {
      requestAnimationFrame(fitToScreen);
      return;
    }
    const padding = 40;
    const scale = Math.min(
      (rect.width - padding) / gridW,
      (rect.height - padding) / gridH,
    );
    zoomScale = Math.max(scale, 0.05);
    panX = (rect.width - gridW * zoomScale) / 2;
    panY = (rect.height - gridH * zoomScale) / 2;
    updateTransform();
  };

  const updateGridLayout = (refreshContent = true) => {
    const pageWidth = settings.pageWidth,
      pageHeight = settings.pageHeight;
    const trackWidth =
      pageWidth > 0
        ? `${pageWidth - settings.currentHorizontalMargin}pt`
        : "max-content";
    const trackHeight =
      pageHeight > 0
        ? `${pageHeight - settings.currentVerticalMargin}pt`
        : "max-content";
    pageGrid.style.gridAutoFlow =
      settings.currentLineDirection === "column" ? "row" : "column";
    if (settings.currentLineDirection === "column") {
      pageGrid.style.gridTemplateColumns = `repeat(${settings.currentLineCount}, ${trackWidth})`;
      pageGrid.style.gridAutoRows = trackHeight;
    } else {
      pageGrid.style.gridTemplateRows = `repeat(${settings.currentLineCount}, ${trackHeight})`;
      pageGrid.style.gridAutoColumns = trackWidth;
    }
    pageGrid.style.transform =
      settings.currentVerticalAlignment === "bottom" ? "scaleY(-1)" : "";

    // Optimization: Skip expensive DOM injection if we are only adjusting layout (overlap/columns)
    if (
      !refreshContent &&
      pageGrid.children.length === currentPageSVGs.length
    ) {
      return;
    }

    pageGrid.replaceChildren(
      ...currentPageSVGs.map((svg) => {
        const p = el("div", {
          class: "page-item",
          style: `${settings.currentVerticalAlignment === "bottom" ? "transform: scaleY(-1);" : ""} width: ${pageWidth}pt; height: ${pageHeight}pt;`,
        });
        p.innerHTML = svg;
        return p;
      }),
    );
  };

  const updateLayerList = () => {
    const layers = cachedPrepData?.layers || [];
    layerList.innerHTML = "";
    const allHidden = layers.every((l: any) => !l.visible);
    layerList.appendChild(
      el(
        "button",
        {
          class: "layer-chip toggle-all",
          onclick: () => {
            layers.forEach((l: any) => (l.visible = !allHidden));
            updateLayerList();
            triggerRender();
          },
        },
        [allHidden ? t("LayerMenu.showAll") : t("LayerMenu.hideAll")],
      ),
    );
    layers.forEach((l: any) => {
      const chip = el(
        "button",
        {
          class: `layer-chip ${l.visible ? "active" : ""}`,
          onclick: () => {
            l.visible = !l.visible;
            updateLayerList();
            triggerRender();
          },
        },
        [l.name],
      );
      chip.dataset.layerId = l.id.toString();
      layerList.appendChild(chip);
    });
  };

  const updateLineStyleList = () => {
    lineStyleList.innerHTML = "";
    if (!lineStyles) return;
    const allHidden = lineStyles.every((s: any) => !s.visible);
    lineStyleList.appendChild(
      el(
        "button",
        {
          class: "layer-chip toggle-all",
          onclick: () => {
            lineStyles!.forEach((s: any) => (s.visible = !allHidden));
            updateLineStyleList();
            triggerRender();
          },
        },
        [allHidden ? t("LayerMenu.showAll") : t("LayerMenu.hideAll")],
      ),
    );
    lineStyles.forEach((s: any) => {
      const isPath = s.type === "path";
      const chip = el(
        "button",
        {
          class: `layer-chip element-style-chip ${s.visible ? "active" : ""}`,
          onclick: () => {
            s.visible = !s.visible;
            updateLineStyleList();
            triggerRender();
          },
        },
        [el("div", { class: "line-sample" })],
      );
      const sampleDiv = chip.querySelector(".line-sample") as HTMLElement;
      if (sampleDiv) {
        sampleDiv.innerHTML = isPath
          ? `<svg width="30" height="20" viewBox="0 0 30 20"><line x1="0" y1="10" x2="30" y2="10" stroke="${s.stroke}" stroke-width="2" stroke-dasharray="${s.dash}" /></svg>`
          : `<div style="color: ${s.fill}; font-weight: bold;">Abc</div>`;
        if (s.type === "text") sampleDiv.style.color = s.fill;
      }
      chip.dataset.styleId = s.id;
      lineStyleList.appendChild(chip);
    });
  };

  /** RENDERING LOGIC **/
  const applyZoom = (newScale: number, originX: number, originY: number) => {
    const clampedScale = Math.max(0.1, Math.min(20, newScale));
    const scaleRatio = clampedScale / zoomScale;
    panX = originX - scaleRatio * (originX - panX);
    panY = originY - scaleRatio * (originY - panY);
    zoomScale = clampedScale;
    updateTransform();
  };

  const triggerRender = async () => {
    if (renderTimeout) clearTimeout(renderTimeout);
    renderTimeout = window.setTimeout(async () => {
      console.log(
        "[Prep] triggerRender starting parallel render with cache check",
      );
      if (!currentPdfBuffer || !cachedPrepData) return;
      status.textContent = t("Core.loading");
      const enabledLayers = Array.from(
        layerList.querySelectorAll(".layer-chip.active"),
      ).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"));
      const disabledStyleIds = Array.from(
        lineStyleList.querySelectorAll(
          ".layer-chip[data-style-id]:not(.active)",
        ),
      ).map((chip) => (chip as HTMLElement).dataset.styleId || "");

      const currentRenderKey = JSON.stringify({
        enabledLayers,
        disabledStyleIds,
      });
      if (currentRenderKey !== lastRenderKey) {
        pageCache.clear();
        lastRenderKey = currentRenderKey;
      }

      const pagesToRender = getPageNumbers(
        settings.currentPageRange,
        cachedPrepData.pageCount,
      );
      const results = new Array(pagesToRender.length).fill("");
      let completedCount = 0;

      pagesToRender.forEach((idx, resultIdx) => {
        const pageWidth = cachedPrepData!.dimensions?.width || 595;
        const pageHeight = cachedPrepData!.dimensions?.height || 842;
        if (idx === -1) {
          results[resultIdx] =
            `<svg width="${pageWidth}" height="${pageHeight}" xmlns="http://www.w3.org/2000/svg"></svg>`;
          completedCount++;
        } else if (pageCache.has(idx)) {
          results[resultIdx] = pageCache.get(idx)!;
          completedCount++;
        } else {
          results[resultIdx] =
            `<svg width="${pageWidth}" height="${pageHeight}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#eee"/><text x="50%" y="50%" text-anchor="middle" font-family="sans-serif">Loading...</text></svg>`;
        }
      });
      handleWorkerData({ type: "RESULT", svgs: [...results] });

      if (completedCount === pagesToRender.length) return;

      pagesToRender.forEach(async (idx, resultIdx) => {
        if (idx === -1 || pageCache.has(idx)) return;
        try {
          const data = await runTask(currentPdfBuffer!, "application/pdf", {
            type: "RENDER",
            enabledLayers,
            disabledStyleIds,
            pageRange: `${idx + 1}-${idx + 1}`,
            renderIndividual: true,
            gridDimensions: cachedPrepData!.dimensions,
            pageCount: cachedPrepData!.pageCount,
          });
          const svgContent = data.svgs[0];
          pageCache.set(idx, svgContent);
          results[resultIdx] = svgContent;
          completedCount++;
          handleWorkerData({ type: "RESULT", svgs: [...results] });
        } catch (err) {
          console.error(`[Prep] Failed to render page ${idx}:`, err);
        }
      });
    }, 300);
  };

  const triggerExport = (
    format: "pdf" | "svg",
    stitch: boolean,
    fileName: string,
  ) => {
    if (!currentPdfBuffer) {
      console.error("[Prep] Cannot export: currentPdfBuffer is null");
      alert("Pattern data is not ready. Please wait a moment and try again.");
      return;
    }
    status.textContent = t("Core.loading");
    const enabledLayers = Array.from(
      layerList.querySelectorAll(".layer-chip.active"),
    ).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"));
    const disabledStyleIds = Array.from(
      lineStyleList.querySelectorAll(".layer-chip[data-style-id]:not(.active)"),
    ).map((chip) => (chip as HTMLElement).dataset.styleId || "");
    const bufferCopy = currentPdfBuffer.slice(0);
    worker.postMessage(
      {
        type: "EXPORT",
        pdfBuffer: bufferCopy,
        format,
        enabledLayers,
        disabledStyleIds,
        cols: settings.currentLineCount,
        marginPt: settings.currentHorizontalMargin,
        pageRange: settings.currentPageRange,
        lineDirection: settings.currentLineDirection,
        verticalAlignment: settings.currentVerticalAlignment,
        stitch,
        fileName,
        gridDimensions: cachedPrepData?.dimensions,
      },
      [bufferCopy],
    );
  };

  async function handleWorkerData(data: any) {
    const handlerStartTime = performance.now();
    const {
      type,
      layers,
      pageCount,
      svgs,
      svg,
      renderIndividual,
      dimensions,
      styles,
    } = data;
    if (renderIndividual === false && currentPageSVGs.length > 1) return;
    if (type === "LAYERS") {
      if (cachedPrepData)
        Object.assign(cachedPrepData, { layers, pageCount, dimensions });
      // Initialize default page range to include full count
      if (settings.currentPageRange === "1-") {
        settings.currentPageRange = `1-${pageCount}`;
      }
      // Update settings with the actual page count and dimensions
      settings.pageCount = pageCount;
      settings.pageWidth = dimensions.width;
      settings.pageHeight = dimensions.height;
      status.textContent = `PDF: ${pageCount} pages, ${layers.length} layers.`;
      const indices = getPageNumbers(settings.currentPageRange, pageCount);
      const sampleIndices = indices.filter((i) => i !== -1).slice(0, 5);
      updateLayerList();
      triggerRender();
      refreshView(); // This will now correctly re-render the toolbar with updated settings
    } else if (type === "STYLES") {
      isFetchingStyles = false;
      const consolidated = new Map<string, any>();
      styles.forEach((s: any) => {
        const key = s.id || Math.random().toString(36);
        if (!consolidated.has(key))
          consolidated.set(key, { ...s, variants: new Set(s.variants || []) });
        else if (s.variants)
          s.variants.forEach((v: string) =>
            consolidated.get(key).variants.add(v),
          );
      });
      lineStyles = Array.from(consolidated.values()).map((s) => ({
        ...s,
        id: `${s.id}:::${Array.from(s.variants).join(";")}`,
      }));
      if (cachedPrepData) cachedPrepData.lineStyles = lineStyles;
      updateLineStyleList();
    } else if (type === "RESULT") {
      const isFirstRender = currentPageSVGs.length === 0;
      currentPageSVGs = svgs || (svg ? [svg] : []);
      if (cachedPrepData) cachedPrepData.svgs = currentPageSVGs;
      status.textContent = "Render complete.";
      updateGridLayout(true);
      isFirstRender ? fitToScreen() : updateTransform();
    } else if (type === "EXPORT_RESULT") {
      const blob = new Blob([data.data], {
        type: data.format === "pdf" ? "application/pdf" : "image/svg+xml",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${data.fileName || "pattern"}.${data.format}`;
      a.click();
      URL.revokeObjectURL(url);
      status.textContent = "Export complete.";
    } else if (type === "ERROR") {
      status.textContent = `Error: ${data.message}`;
    }
    console.log(
      `[Prep] handleWorkerData ${type} complete in ${(performance.now() - handlerStartTime).toFixed(2)}ms`,
    );
  }

  const actions: ToolbarActions = {
    triggerRender: () => triggerRender(),
    updateGridLayout: (refreshContent) => updateGridLayout(refreshContent),
    fitToScreen: () => fitToScreen(),
    triggerExport: (f, s, fn) => triggerExport(f, s, fn),
    refreshView: () => refreshView(),
  };

  /** EVENTS **/
  preview.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = preview.getBoundingClientRect();
    applyZoom(
      zoomScale * (e.deltaY < 0 ? 1.1 : 1 / 1.1),
      e.clientX - rect.left,
      e.clientY - rect.top,
    );
  });

  preview.addEventListener("pointerdown", (e) => {
    preview.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      isPanning = true;
      panStart = { x: e.clientX - panX, y: e.clientY - panY };
    } else if (activePointers.size === 2) {
      isPanning = false;
      const [a, b] = [...activePointers.values()];
      const rect = preview.getBoundingClientRect();
      lastPinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      lastPinchMidX = (a.x + b.x) / 2 - rect.left;
      lastPinchMidY = (a.y + b.y) / 2 - rect.top;
    }
  });

  preview.addEventListener("pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1 && isPanning) {
      panX = e.clientX - panStart.x;
      panY = e.clientY - panStart.y;
      updateTransform();
    } else if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      const rect = preview.getBoundingClientRect();
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2 - rect.left;
      const midY = (a.y + b.y) / 2 - rect.top;
      if (lastPinchDist > 0)
        applyZoom(zoomScale * (dist / lastPinchDist), midX, midY);
      panX += midX - lastPinchMidX;
      panY += midY - lastPinchMidY;
      updateTransform();
      lastPinchDist = dist;
      lastPinchMidX = midX;
      lastPinchMidY = midY;
    }
  });

  const release = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 1) {
      const [rem] = activePointers.values();
      panStart = { x: rem.x - panX, y: rem.y - panY };
      isPanning = true;
    }
  };
  preview.addEventListener("pointerup", release);
  preview.addEventListener("pointercancel", release);

  onWorkerMessage = handleWorkerData;

  const tabControls = el("div", { class: "prep-tabs" }, [
    el(
      "button",
      {
        class: `tab-btn ${activePrepTab === "stitch" ? "active" : ""}`,
        onclick: () => {
          activePrepTab = "stitch";
          refreshView();
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, ["grid_on"]),
        t("Core.viewStitch"),
      ],
    ),
    el(
      "button",
      {
        class: `tab-btn ${activePrepTab === "layers" ? "active" : ""}`,
        onclick: () => {
          activePrepTab = "layers";
          refreshView();
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, ["layers"]),
        t("LayerMenu.title"),
      ],
    ),
    el(
      "button",
      {
        class: `tab-btn ${activePrepTab === "lines" ? "active" : ""}`,
        onclick: () => {
          activePrepTab = "lines";
          refreshView();
        },
      },
      [
        el("span", { class: "material-symbols-rounded" }, ["line_style"]),
        "Lines",
      ],
    ),
  ]);

  const toolbar = el("div", { class: "prep-toolbar" }, [
    tabControls,
    el("div", { class: "toolbar-section main-controls" }, [
      activePrepTab === "stitch"
        ? renderStitchMenu(settings, actions)
        : activePrepTab === "layers"
          ? layerList
          : lineStyleList,
      renderGlobalControls(settings, actions),
    ]),
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    toolbar,
    preview,
    status,
  ]);

  /** INITIALIZATION **/
  if (
    cachedPrepData?.fileName === state.currentFileName &&
    cachedPrepData.pdfBuffer
  ) {
    console.log("[Prep] Initializing from cache");
    currentPdfBuffer = cachedPrepData.pdfBuffer;
    if (cachedPrepData.layers) {
      // Synchronize settings with cached metadata
      console.log(
        `[Prep Init Cache] Cached pageCount: ${cachedPrepData.pageCount}, current settings.currentPageRange: ${settings.currentPageRange}`,
      );
      if (settings.currentPageRange === "1-") {
        settings.currentPageRange = `1-${cachedPrepData.pageCount}`;
        console.log(
          `[Prep Init Cache] Updated settings.currentPageRange to: ${settings.currentPageRange}`,
        );
      }
      settings.pageCount = cachedPrepData.pageCount;
      if (cachedPrepData.dimensions) {
        settings.pageWidth = cachedPrepData.dimensions.width;
        settings.pageHeight = cachedPrepData.dimensions.height;
      }

      status.textContent = `PDF: ${cachedPrepData.pageCount} pages, ${cachedPrepData.layers.length} layers.`;
      // No need to call updateLayerList() here, as refreshView() will handle it
      updateLayerList();
      if (!cachedPrepData.svgs) triggerRender();
    }
    if (cachedPrepData.svgs) currentPageSVGs = cachedPrepData.svgs;
    if (cachedPrepData.lineStyles) {
      lineStyles = cachedPrepData.lineStyles;
      updateLineStyleList(); // This will re-render the line style chips
    } else if (cachedPrepData.layers && !isFetchingStyles) {
      isFetchingStyles = true;
      const indices = getPageNumbers(
        settings.currentPageRange,
        cachedPrepData.pageCount,
      );
      worker.postMessage({
        type: "GET_STYLES",
        pdfBuffer: currentPdfBuffer,
        pageIndices: indices.filter((i) => i !== -1).slice(0, 5),
      });
      refreshView(); // Re-render to show "Loading styles..." or similar if needed
    }
  } else if (state.fileData) {
    const fileToProcess =
      state.fileData instanceof File
        ? state.fileData
        : new File([state.fileData], state.currentFileName, {
            type: state.fileData.type,
          });
    const reader = new FileReader();
    reader.onload = () => {
      currentPdfBuffer = reader.result as ArrayBuffer;
      if (cachedPrepData?.fileName === state.currentFileName)
        cachedPrepData.pdfBuffer = currentPdfBuffer;
      worker.postMessage({
        type: "GET_LAYERS",
        pdfBuffer: currentPdfBuffer,
        mimeType: fileToProcess.type,
        pageRange: settings.currentPageRange,
        // No need to set pageRange here, as it's handled by settings.currentPageRange
      });
    };
    reader.readAsArrayBuffer(fileToProcess);
  }

  if (currentPageSVGs.length > 0) {
    updateGridLayout(true);
    fitToScreen(); // Ensure pattern is visible and scaled to screen on load
  }

  return viewPrep;
}
