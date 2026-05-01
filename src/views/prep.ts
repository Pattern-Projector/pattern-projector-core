import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import MupdfWorker from "@/mupdf-worker?worker";
import { getPageNumbers } from "@/lib/pdf-logic";
import "@/views/prep.css";
import {
  renderStitchMenu,
  renderExportButton,
  showExportModal,
  ToolbarActions,
  ToolbarState,
} from "@/components/toolbar-menus";

// Utility to run a single task in a fresh worker and terminate it immediately after.
async function runTask(
  pdfBuffer: ArrayBuffer,
  mimeType: string,
  message: any,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const w = new MupdfWorker();
    w.onmessage = (e) => {
      resolve(e.data);
      w.terminate();
    };
    w.onerror = (e) => {
      reject(e);
      w.terminate();
    };
    w.postMessage({ ...message, pdfBuffer, mimeType }, [pdfBuffer.slice(0)]);
  });
}

const worker = new MupdfWorker();

let cachedPrepData: {
  fileName: string;
  pdfBuffer: ArrayBuffer | null;
  layers: any[] | null;
  pageCount: number;
  dimensions: { width: number; height: number } | null;
  svgs: string[] | null;
} | null = null;

const settings: ToolbarState = {
  currentLineCount: 1,
  currentLineDirection: "column",
  currentVerticalAlignment: "top",
  currentHorizontalMargin: 0,
  currentVerticalMargin: 0,
  currentPageRange: "1-",
  exportFormat: "svg",
  showAdvancedStitch: false,
};

let currentPdfBuffer: ArrayBuffer | null = null;
let zoomScale = 1;
let panX = 0;
let panY = 0;
let currentPageSVGs: string[] = [];
let lastFileName = "";
let lastRenderedRange = "";

const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist = 0;
let lastPinchMidX = 0;
let lastPinchMidY = 0;

let activePrepTab: "stitch" | "layers" | "lines" = "stitch";

let onWorkerMessage: ((data: any) => void) | null = null;

worker.onmessage = (event) => {
  if (onWorkerMessage) onWorkerMessage(event.data);
};

export function preRenderPDF(file: File) {
  if (cachedPrepData?.fileName === file.name) return;
  cachedPrepData = {
    fileName: file.name,
    pdfBuffer: null,
    layers: null,
    dimensions: null,
    pageCount: 0,
    svgs: null,
  };
  const reader = new FileReader();
  reader.onload = () => {
    cachedPrepData!.pdfBuffer = reader.result as ArrayBuffer;
    worker.postMessage({
      type: "GET_LAYERS",
      pdfBuffer: reader.result,
      mimeType: file.type,
    });
  };
  reader.readAsArrayBuffer(file);
}

export function renderPrepView() {
  let renderTimeout: number | null = null;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };

  if (lastFileName !== state.currentFileName) {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    currentPageSVGs = [];
    lastFileName = state.currentFileName;
  }

  const refreshView = () => state.triggerNotify();

  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);
  const layerList = el("div", { class: "layer-list" });
  const lineStyleList = el("div", { class: "layer-list" });
  const pageGrid = el("div", { class: "page-grid" });
  const zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

  let lineStyles: any[] | null = null;

  const actions: ToolbarActions = {
    triggerRender: () => triggerRender(),
    updateGridLayout: () => updateGridLayout(),
    fitToScreen: () => fitToScreen(),
    triggerExport: (f, s, fn) => triggerExport(f, s, fn),
    refreshView: () => refreshView(),
  };

  // 2. Sub-Logic
  function updateTransform() {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
  }

  function fitToScreen() {
    const rect = preview.getBoundingClientRect();

    // scrollWidth/Height provide the layout size ignoring current CSS transforms
    const gridW = pageGrid.scrollWidth;
    const gridH = pageGrid.scrollHeight;

    if (gridW <= 0 || gridH <= 0) {
      // Retry measurement a few times to account for SVG parsing/layout latency.
      const retryCount = (pageGrid as any)._fitRetry || 0;
      if (retryCount < 20) {
        (pageGrid as any)._fitRetry = retryCount + 1;
        requestAnimationFrame(fitToScreen);
      }
      return;
    }
    (pageGrid as any)._fitRetry = 0;

    const padding = 40;
    const scale = Math.min(
      (rect.width - padding) / gridW,
      (rect.height - padding) / gridH,
    );

    // Prevent the pattern from becoming too small to see (min 5% scale)
    zoomScale = Math.max(scale, 0.05);
    panX = Math.max(padding / 2, (rect.width - gridW * zoomScale) / 2);
    panY = Math.max(padding / 2, (rect.height - gridH * zoomScale) / 2);
    updateTransform();
  }

  function updateGridLayout() {
    // Use dimensions provided by the worker to avoid regex errors and stretching
    const pageWidth = cachedPrepData?.dimensions?.width || 595; // Default to A4 if missing
    const pageHeight = cachedPrepData?.dimensions?.height || 842;

    // Track sizes are the page dimensions minus the desired overlap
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
      pageGrid.style.gridTemplateRows = "";
    } else {
      pageGrid.style.gridTemplateRows = `repeat(${settings.currentLineCount}, ${trackHeight})`;
      pageGrid.style.gridAutoColumns = trackWidth;
      pageGrid.style.gridTemplateColumns = "";
    }

    // Reset gaps since we are using track sizing for overlap
    pageGrid.style.columnGap = "0";
    pageGrid.style.rowGap = "0";

    pageGrid.style.transform =
      settings.currentVerticalAlignment === "bottom" ? "scaleY(-1)" : "";

    pageGrid.replaceChildren(
      ...currentPageSVGs.map((svgMarkup) => {
        const page = el("div", {
          class: "page-item",
          style: `
            ${settings.currentVerticalAlignment === "bottom" ? "transform: scaleY(-1);" : ""}
            ${pageWidth > 0 ? `width: ${pageWidth}pt; height: ${pageHeight}pt;` : ""}
            display: flex;
            align-items: flex-start;
            justify-content: flex-start;
          `,
        });
        page.innerHTML = svgMarkup;
        return page;
      }),
    );
  }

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
      if (!currentPdfBuffer || !cachedPrepData) return;

      const enabledLayers = Array.from(
        layerList.querySelectorAll(".layer-chip.active"),
      ).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"));

      const disabledStyleIds = Array.from(
        lineStyleList.querySelectorAll(
          ".layer-chip[data-style-id]:not(.active)",
        ),
      ).map((chip) => (chip as HTMLElement).dataset.styleId || "");

      status.textContent = t("Core.loading");

      const pagesToRender = getPageNumbers(
        settings.currentPageRange,
        cachedPrepData.pageCount,
      );

      // Parallelize: Spawn a fresh worker for EVERY page to ensure absolute isolation
      const renderPromises = pagesToRender.map((idx) => {
        if (idx === -1) {
          const pageWidth = cachedPrepData!.dimensions?.width || 595;
          const pageHeight = cachedPrepData!.dimensions?.height || 842;
          return Promise.resolve(
            `<svg width="${pageWidth}" height="${pageHeight}" xmlns="http://www.w3.org/2000/svg"></svg>`,
          );
        }
        return runTask(currentPdfBuffer!, "application/pdf", {
          type: "RENDER",
          enabledLayers,
          disabledStyleIds,
          pageRange: `${idx + 1}-${idx + 1}`,
          renderIndividual: true,
          gridDimensions: cachedPrepData!.dimensions,
        }).then((data) => data.svgs[0]);
      });

      try {
        const results = await Promise.all(renderPromises);
        handleWorkerData({ type: "RESULT", svgs: results });
      } catch (err) {
        handleWorkerData({ type: "ERROR", message: (err as Error).message });
      }
    }, 300);
  };

  const triggerExport = (
    format: "pdf" | "svg",
    stitch: boolean,
    fileName: string,
  ) => {
    if (!currentPdfBuffer) return;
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
        stitch: stitch,
        fileName: fileName,
        gridDimensions: cachedPrepData?.dimensions,
      },
      [bufferCopy],
    );
  };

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

  const updateLineStyleList = () => {
    lineStyleList.innerHTML = "";
    if (!lineStyles) return;

    const allHidden = lineStyles.every((s: any) => !s.visible);

    // Add the special Toggle All chip for Lines/Styles
    lineStyleList.appendChild(
      el(
        "button",
        {
          class: "layer-chip toggle-all",
          onclick: () => {
            const newState = allHidden;
            lineStyles!.forEach((s: any) => (s.visible = newState));
            updateLineStyleList();
            triggerRender();
          },
        },
        [allHidden ? t("LayerMenu.showAll") : t("LayerMenu.hideAll")],
      ),
    );

    lineStyles.forEach((s: any) => {
      const isPath = s.type === "path";
      const sampleContent = isPath
        ? `<svg width="30" height="20" viewBox="0 0 30 20">
            <line x1="0" y1="10" x2="30" y2="10" 
              stroke="${s.stroke}" 
              stroke-width="${Math.min(parseFloat(s.width || "1"), 4)}" 
              stroke-dasharray="${s.dash || "none"}" />
          </svg>`
        : `<div style="color: ${s.fill}; font-family: ${s.fontFamily}; font-size: 12px; line-height: 20px; text-align: center; width: 100%; font-weight: bold;">Abc</div>`;

      const chip = el(
        "button",
        {
          class: `layer-chip element-style-chip ${s.visible ? "active" : ""}`,
          title: !isPath ? `${s.fontFamily} (${s.fontSize}pt)` : "",
          onclick: () => {
            s.visible = !s.visible;
            updateLineStyleList();
            triggerRender();
          },
        },
        [
          el("div", { class: "line-sample" }),
          !isPath ? el("span", { class: "style-label" }, [s.fontFamily]) : "",
        ],
      );
      const sample = chip.querySelector(".line-sample") as HTMLElement;
      if (sample) sample.innerHTML = sampleContent;
      chip.dataset.styleId = s.id;
      lineStyleList.appendChild(chip);
    });
  };

  async function handleWorkerData(data: any) {
    const { type, layers, pageCount, svgs, svg, message, renderIndividual } =
      data;
    if (renderIndividual === false && currentPageSVGs.length > 1) return;
    if (type === "LAYERS") {
      if (cachedPrepData) {
        cachedPrepData.layers = layers;
        cachedPrepData.pageCount = pageCount;
      }
      status.textContent = `PDF: ${pageCount} pages, ${layers.length} layers.`;
      const indices = getPageNumbers(settings.currentPageRange, pageCount);
      const sampleIndices = indices.slice(0, 5);
      const stylePromises = sampleIndices.map((idx) =>
        idx === -1
          ? Promise.resolve([])
          : runTask(currentPdfBuffer!, "application/pdf", {
              type: "GET_STYLES",
              pageIndex: idx,
            }).then((d) => d.styles),
      );
      const dimPromise = indices.some((i) => i !== -1)
        ? runTask(currentPdfBuffer!, "application/pdf", {
            type: "GET_DIMENSIONS",
            pageIndex: indices.find((i) => i !== -1)!,
          })
        : Promise.resolve({ width: 595, height: 842 });

      const [styleResults, dimResults] = await Promise.all([
        Promise.all(stylePromises),
        dimPromise,
      ]);
      if (cachedPrepData) {
        cachedPrepData.dimensions = {
          width: dimResults.width,
          height: dimResults.height,
        };
      }
      const allStyles = styleResults.flat();
      const consolidated = new Map<string, any>();
      allStyles.forEach((s: any) => {
        const key = (s.id || "").split(":::")[0];
        if (!consolidated.has(key)) {
          consolidated.set(key, { ...s, variants: new Set(s.variants || []) });
        } else {
          const existing = consolidated.get(key);
          (s.variants || []).forEach((v: string) => existing.variants.add(v));
        }
      });
      lineStyles = Array.from(consolidated.values()).map((s) => ({
        ...s,
        id: `${s.id}:::${Array.from(s.variants).join(";")}`,
      }));
      updateLineStyleList();
      updateGridLayout();
      updateTransform();
      const updateLayerList = () => {
        layerList.innerHTML = "";
        const allHidden = layers.every((l: any) => !l.visible);
        layerList.appendChild(
          el(
            "button",
            {
              class: "layer-chip toggle-all",
              onclick: () => {
                const newState = allHidden;
                layers.forEach((l: any) => (l.visible = newState));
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
      updateLayerList();
      triggerRender();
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
    } else if (type === "RESULT") {
      const isFirstRender = currentPageSVGs.length === 0;
      currentPageSVGs = svgs || (svg ? [svg] : []);
      if (cachedPrepData) cachedPrepData.svgs = currentPageSVGs;
      status.textContent = "Render complete.";
      updateGridLayout();
      if (isFirstRender) fitToScreen();
      else updateTransform();
    } else if (type === "ERROR") {
      status.textContent = `Error: ${message}`;
    }
  }

  // 3. UI Construction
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
          ? el("div", { class: "toolbar-menu-content" }, [layerList])
          : el("div", { class: "toolbar-menu-content" }, [lineStyleList]),
      renderExportButton(() => showExportModal(settings, actions)),
    ]),
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    toolbar,
    preview,
    status,
  ]);

  // Initialize from cache if possible
  if (
    cachedPrepData?.fileName === state.currentFileName &&
    cachedPrepData.pdfBuffer
  ) {
    currentPdfBuffer = cachedPrepData.pdfBuffer;
    if (cachedPrepData.layers) {
      handleWorkerData({
        type: "LAYERS",
        layers: cachedPrepData.layers,
        pageCount: cachedPrepData.pageCount,
        dimensions: cachedPrepData.dimensions,
      });
    }
    // Silently restore SVGs and styles from cache
    if (cachedPrepData.svgs && currentPageSVGs.length === 0) {
      currentPageSVGs = cachedPrepData.svgs;
    }
    if (cachedPrepData.lineStyles) {
      lineStyles = cachedPrepData.lineStyles;
      updateLineStyleList();
    }
  } else if (state.fileData) {
    // Cache miss or pending: start reading and processing
    const fileToProcess =
      state.fileData instanceof File
        ? state.fileData
        : new File([state.fileData], state.currentFileName, {
            type: state.fileData.type,
          });

    const reader = new FileReader();
    reader.onload = () => {
      currentPdfBuffer = reader.result as ArrayBuffer;
      if (cachedPrepData?.fileName === state.currentFileName) {
        cachedPrepData.pdfBuffer = currentPdfBuffer;
      }
      worker.postMessage({
        type: "GET_LAYERS",
        pdfBuffer: currentPdfBuffer,
        mimeType: fileToProcess.type,
        pageRange: settings.currentPageRange,
      });
    };
    reader.readAsArrayBuffer(fileToProcess);
  }
  if (currentPageSVGs.length > 0) {
    updateGridLayout();
    updateTransform();
  }

  return viewPrep;
}
