import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import MupdfWorker from "@/mupdf-worker?worker";
import "@/views/prep.css";

const worker = new MupdfWorker();

let cachedPrepData: {
  fileName: string;
  pdfBuffer: ArrayBuffer | null;
  layers: any[] | null;
  pageCount: number;
  svgs: string[] | null;
} | null = null;

// Persist settings across re-renders to prevent resets during background processing
let currentLineCount = 1;
let currentLineDirection: "column" | "row" = "column";
let currentVerticalAlignment: "top" | "bottom" = "top";
let currentHorizontalMargin = 0;
let currentVerticalMargin = 0;
let currentPageRange = "1-";

let activePrepTab: "stitch" | "layers" = "stitch";
let showAdvancedStitch = false;

let onWorkerMessage: ((data: any) => void) | null = null;

worker.onmessage = (event) => {
  const type = event.data.type;
  const layers = event.data.layers;
  const pageCount = event.data.pageCount;
  const svgs = event.data.svgs;
  const svg = event.data.svg;
  const renderIndividual = event.data.renderIndividual;

  if (cachedPrepData && cachedPrepData.fileName === state.currentFileName) {
    if (type === "LAYERS") {
      cachedPrepData.layers = layers;
      cachedPrepData.pageCount = pageCount;

      // Trigger background render immediately after layers are found
      const bufferCopy = cachedPrepData.pdfBuffer?.slice(0);
      if (bufferCopy) {
        worker.postMessage(
          {
            type: "RENDER",
            pdfBuffer: bufferCopy,
            enabledLayers: layers
              .filter((l: any) => l.visible)
              .map((l: any) => l.id),
            pageRange: currentPageRange,
            renderIndividual: true, // Request individual page array
          },
          [bufferCopy],
        );
      }
    } else if (type === "RESULT") {
      // Only overwrite cache if it's the high-fidelity grid data
      // or if we don't have any grid data yet.
      if (renderIndividual === true || !cachedPrepData.svgs) {
        cachedPrepData.svgs = svgs || (svg ? [svg] : null);
      }
    }
  }

  if (onWorkerMessage) onWorkerMessage(event.data);
};

export function preRenderPDF(file: File) {
  if (cachedPrepData?.fileName === file.name) return;

  cachedPrepData = {
    fileName: file.name,
    pdfBuffer: null,
    layers: null,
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
  let currentPdfBuffer: ArrayBuffer | null = null;
  let renderTimeout: number | null = null;
  let zoomScale = 1;
  let panX = 0;
  let panY = 0;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };

  const activePointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;
  let lastPinchMidX = 0;
  let lastPinchMidY = 0;

  const refreshView = () => state.triggerNotify();

  // 1. Declare UI Elements first to avoid ReferenceErrors in logic functions
  const rangeInput = el("input", {
    type: "text",
    value: currentPageRange,
    placeholder: "e.g. 1-5,0,6",
    oninput: () => {
      currentPageRange = rangeInput.value;
      triggerRender();
    },
  }) as HTMLInputElement;
  const directionSelect = el(
    "select",
    { onchange: () => updateGridLayout(false) },
    [
      el("option", { value: "column" }, [t("StitchMenu.columnCount")]),
      el("option", { value: "row" }, [t("StitchMenu.rowCount")]),
    ],
  ) as HTMLSelectElement;
  directionSelect.value = currentLineDirection;
  const lineCountInput = el("input", {
    type: "number",
    value: currentLineCount.toString(),
    min: "1",
    oninput: () => updateGridLayout(false),
  }) as HTMLInputElement;
  const alignmentSelect = el(
    "select",
    { onchange: () => updateGridLayout(false) },
    [
      el("option", { value: "top" }, [t("StitchMenu.topAlignment")]),
      el("option", { value: "bottom" }, [t("StitchMenu.bottomAlignment")]),
    ],
  ) as HTMLSelectElement;
  alignmentSelect.value = currentVerticalAlignment;
  const horizontalInput = el("input", {
    type: "number",
    value: currentHorizontalMargin.toString(),
    oninput: () => updateGridLayout(false),
  }) as HTMLInputElement;
  const verticalInput = el("input", {
    type: "number",
    value: currentVerticalMargin.toString(),
    oninput: () => updateGridLayout(false),
  }) as HTMLInputElement;
  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);
  const layerList = el("div", { class: "layer-list" });
  const pageGrid = el("div", { class: "page-grid" });
  const zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

  // 1a. Toolbar Tabs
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
        t("Core.viewPrep"),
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
  ]);

  // 1b. Section Content
  const renderStitchMenu = () => {
    return el("div", { class: "toolbar-section" }, [
      el("div", { class: "control-group" }, [
        el("label", {}, [t("StitchMenu.pageRange")]),
        rangeInput,
      ]),
      el("div", { class: "control-group inline" }, [
        directionSelect,
        lineCountInput,
      ]),
      el(
        "button",
        {
          class: `btn-ghost toggle-advanced ${showAdvancedStitch ? "active" : ""}`,
          onclick: () => {
            showAdvancedStitch = !showAdvancedStitch;
            refreshView();
          },
        },
        [
          el("span", { class: "material-symbols-rounded" }, [
            showAdvancedStitch ? "expand_less" : "settings",
          ]),
        ],
      ),
      showAdvancedStitch
        ? el("div", { class: "advanced-controls" }, [
            alignmentSelect,
            el("div", { class: "overlap-inputs" }, [
              el("div", { class: "control-group" }, [
                el("label", {}, ["H"]),
                horizontalInput,
              ]),
              el("div", { class: "control-group" }, [
                el("label", {}, ["V"]),
                verticalInput,
              ]),
            ]),
          ])
        : "",
      el("div", { class: "toolbar-actions" }, [
        el(
          "button",
          { class: "btn-ghost icon-only", onclick: () => fitToScreen() },
          [
            el("span", { class: "material-symbols-rounded" }, [
              "fullscreen_exit",
            ]),
          ],
        ),
        el("button", { class: "btn-primary icon-only", onclick: () => {} }, [
          el("span", { class: "material-symbols-rounded" }, ["save"]),
        ]),
      ]),
    ]);
  };

  const renderLayersMenu = () => {
    const section = el("div", { class: "toolbar-section" }, [layerList]);

    const scroll = (dir: number) => {
      section.scrollBy({
        left: section.clientWidth * 0.7 * dir,
        behavior: "smooth",
      });
    };

    const prevBtn = el(
      "button",
      {
        class: "btn-ghost icon-only layer-nav-btn left hidden",
        onclick: () => scroll(-1),
      },
      [el("span", { class: "material-symbols-rounded" }, ["chevron_left"])],
    );

    const nextBtn = el(
      "button",
      {
        class: "btn-ghost icon-only layer-nav-btn right",
        onclick: () => scroll(1),
      },
      [el("span", { class: "material-symbols-rounded" }, ["chevron_right"])],
    );

    section.onscroll = () => {
      const isAtStart = section.scrollLeft <= 5;
      const isAtEnd =
        section.scrollLeft >= section.scrollWidth - section.clientWidth - 5;
      prevBtn.classList.toggle("hidden", isAtStart);
      nextBtn.classList.toggle("hidden", isAtEnd);
    };

    // Check initial state after DOM has had a moment to render
    setTimeout(() => {
      if (section.scrollWidth <= section.clientWidth) {
        nextBtn.classList.add("hidden");
      }
    }, 100);

    return el("div", { class: "toolbar-section-wrapper" }, [
      prevBtn,
      section,
      nextBtn,
    ]);
  };

  const toolbar = el("div", { class: "prep-toolbar" }, [
    tabControls,
    activePrepTab === "stitch" ? renderStitchMenu() : renderLayersMenu(),
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    toolbar,
    preview,
    status,
  ]);

  let currentPageSVGs: string[] = cachedPrepData?.svgs || [];

  // 2. Logic Functions (Hoisted)
  onWorkerMessage = handleWorkerData;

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
    panX = (rect.width - gridW * zoomScale) / 2;
    panY = (rect.height - gridH * zoomScale) / 2;
    updateTransform();
  }

  function updateGridLayout(autoFit: boolean = false) {
    currentLineCount = parseInt(lineCountInput.value) || 1;
    currentLineDirection = directionSelect.value as "column" | "row";
    currentVerticalAlignment = alignmentSelect.value as "top" | "bottom";
    currentHorizontalMargin = parseInt(horizontalInput.value) || 0;
    currentVerticalMargin = parseInt(verticalInput.value) || 0;
    currentPageRange = rangeInput.value;

    // Robust extraction of page dimensions from SVG attributes or viewBox
    const firstSvg = currentPageSVGs.find(
      (s) => s.includes("width=") || s.includes("viewBox="),
    );

    // Improved regex to handle decimals in viewBox and various units in width/height
    const wMatch =
      firstSvg?.match(/width=["']([\d.]+)(?:pt|px|mm|cm|in)?["']/) ||
      firstSvg?.match(/viewBox=["'][\d.-]+\s+[\d.-]+\s+([\d.]+)/);
    const hMatch =
      firstSvg?.match(/height=["']([\d.]+)(?:pt|px|mm|cm|in)?["']/) ||
      firstSvg?.match(/viewBox=["'][\d.-]+\s+[\d.-]+\s+[\d.-]+\s+([\d.]+)/);

    // Fallback to 0 if not found; CSS tracks will use max-content
    const pageWidth = wMatch ? parseFloat(wMatch[1]) : 0;
    const pageHeight = hMatch ? parseFloat(hMatch[1]) : 0;

    // Track sizes are the page dimensions minus the desired overlap
    const trackWidth =
      pageWidth > 0
        ? `${pageWidth - currentHorizontalMargin}pt`
        : "max-content";
    const trackHeight =
      pageHeight > 0
        ? `${pageHeight - currentVerticalMargin}pt`
        : "max-content";

    pageGrid.style.gridAutoFlow =
      currentLineDirection === "column" ? "row" : "column";

    if (currentLineDirection === "column") {
      pageGrid.style.gridTemplateColumns = `repeat(${currentLineCount}, ${trackWidth})`;
      pageGrid.style.gridAutoRows = trackHeight;
      pageGrid.style.gridTemplateRows = "";
    } else {
      pageGrid.style.gridTemplateRows = `repeat(${currentLineCount}, ${trackHeight})`;
      pageGrid.style.gridAutoColumns = trackWidth;
      pageGrid.style.gridTemplateColumns = "";
    }

    // Reset gaps since we are using track sizing for overlap
    pageGrid.style.columnGap = "0";
    pageGrid.style.rowGap = "0";

    pageGrid.style.transform =
      currentVerticalAlignment === "bottom" ? "scaleY(-1)" : "";

    pageGrid.replaceChildren(
      ...currentPageSVGs.map((svgMarkup) => {
        const page = el("div", {
          class: "page-item",
          style: `
            ${currentVerticalAlignment === "bottom" ? "transform: scaleY(-1);" : ""}
            ${pageWidth > 0 ? `width: ${pageWidth}pt; height: ${pageHeight}pt;` : ""}
          `,
        });
        page.innerHTML = svgMarkup;
        return page;
      }),
    );
    if (autoFit) setTimeout(fitToScreen, 0);
  }

  const applyZoom = (newScale: number, originX: number, originY: number) => {
    const clampedScale = Math.max(0.1, Math.min(20, newScale));
    const scaleRatio = clampedScale / zoomScale;
    panX = originX - scaleRatio * (originX - panX);
    panY = originY - scaleRatio * (originY - panY);
    zoomScale = clampedScale;
    updateTransform();
  };

  const triggerRender = () => {
    if (renderTimeout) clearTimeout(renderTimeout);
    renderTimeout = window.setTimeout(() => {
      if (!currentPdfBuffer) return;

      // Query active chips instead of checkboxes
      const enabledLayers = Array.from(
        layerList.querySelectorAll(".layer-chip.active"),
      ).map((chip) => parseInt((chip as HTMLElement).dataset.layerId || "0"));

      status.textContent = t("Core.loading");
      const bufferCopy = currentPdfBuffer.slice(0);
      worker.postMessage(
        {
          type: "RENDER",
          pdfBuffer: bufferCopy,
          enabledLayers,
          pageRange: currentPageRange,
          renderIndividual: true,
        },
        [bufferCopy],
      );
    }, 300);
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

  function handleWorkerData(data: any) {
    const type = data.type;
    const layers = data.layers;
    const pageCount = data.pageCount;
    const svgs = data.svgs;
    const svg = data.svg;
    const message = data.message;
    const renderIndividual = data.renderIndividual;

    // Prevent single-page preview results from overwriting a multi-page interactive grid.
    // This resolves the race condition between background thumbnails and grid rendering.
    if (renderIndividual === false && currentPageSVGs.length > 1) {
      return;
    }

    if (type === "LAYERS") {
      status.textContent = `PDF: ${pageCount} pages, ${layers.length} layers.`;

      const updateLayerList = () => {
        layerList.innerHTML = "";
        const allHidden = layers.every((l: any) => !l.visible);

        // Add the special Toggle All chip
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
    } else if (type === "RESULT") {
      currentPageSVGs = svgs || (svg ? [svg] : []);
      status.textContent = "Render complete.";

      updateGridLayout(true);
    } else if (type === "ERROR") {
      status.textContent = `Error: ${message}`;
    }
  }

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
      });
    }
    if (cachedPrepData.svgs) {
      handleWorkerData({ type: "RESULT", svgs: cachedPrepData.svgs });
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
      });
    };
    reader.readAsArrayBuffer(fileToProcess);
  }

  // Apply layout if pattern SVGs are already in memory
  if (currentPageSVGs.length > 0) {
    updateGridLayout(true);
  }

  return viewPrep;
}
