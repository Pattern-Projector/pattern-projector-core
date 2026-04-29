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
let exportFormat: "pdf" | "svg" = "svg";
let currentPdfBuffer: ArrayBuffer | null = null;
let zoomScale = 1;
let panX = 0;
let panY = 0;
let currentPageSVGs: string[] = [];
let lastFileName = "";

const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist = 0;
let lastPinchMidX = 0;
let lastPinchMidY = 0;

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

  // Input Helper Components
  function renderDropdown(
    options: { value: string; label: string }[],
    currentValue: string,
    onchange: (val: string) => void,
  ) {
    const currentLabel =
      options.find((o) => o.value === currentValue)?.label || currentValue;
    let dropdownNode: HTMLElement;

    const closeHandler = (e: MouseEvent) => {
      if (!dropdownNode.contains(e.target as Node)) {
        dropdownNode.classList.remove("open");
        document.removeEventListener("click", closeHandler);
      }
    };

    const dropdownClass = "custom-dropdown";

    dropdownNode = el("div", { class: dropdownClass }, [
      el(
        "div",
        {
          class: "dropdown-trigger",
          onclick: (e) => {
            e.stopPropagation();
            const isOpen = dropdownNode.classList.toggle("open");
            if (isOpen) document.addEventListener("click", closeHandler);
          },
        },
        [
          el("span", {}, [currentLabel]),
          el("span", { class: "material-symbols-rounded" }, ["expand_more"]),
        ],
      ),
      el(
        "div",
        { class: "dropdown-menu" },
        options.map((o) =>
          el(
            "div",
            {
              class: `dropdown-item ${o.value === currentValue ? "active" : ""}`,
              onclick: () => {
                onchange(o.value);
                dropdownNode.classList.remove("open");
              },
            },
            [o.label],
          ),
        ),
      ),
    ]);
    return dropdownNode;
  }

  function renderStepper(
    value: number,
    min: number | null,
    oninput: (val: number) => void,
  ) {
    const input = el("input", {
      type: "number",
      value: value.toString(),
      class: "stepper-input",
    }) as HTMLInputElement;
    if (min !== null) input.min = min.toString();

    const update = (val: number) => {
      if (min !== null && val < min) val = min;
      input.value = val.toString();
      oninput(val);
    };

    input.oninput = () => update(parseInt(input.value) || 0);

    return el("div", { class: "stepper" }, [
      el(
        "button",
        {
          class: "stepper-btn",
          onclick: () => update(parseInt(input.value) - 1),
        },
        [el("span", { class: "material-symbols-rounded" }, ["remove"])],
      ),
      input,
      el(
        "button",
        {
          class: "stepper-btn",
          onclick: () => update(parseInt(input.value) + 1),
        },
        [el("span", { class: "material-symbols-rounded" }, ["add"])],
      ),
    ]);
  }

  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);
  const layerList = el("div", { class: "layer-list" });
  const pageGrid = el("div", { class: "page-grid" });
  const zoomWrapper = el(
    "div",
    {
      class: "zoom-wrapper",
      style: `transform: translate(${panX}px, ${panY}px) scale(${zoomScale}); transform-origin: 0 0;`,
    },
    [pageGrid],
  );
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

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
  ]);

  // 1b. Section Content
  const renderStitchMenu = () => {
    const section = el("div", { class: "toolbar-section" }, [
      // Page Range
      el("div", { class: "control-group" }, [
        el("label", {}, [t("StitchMenu.pageRange")]),
        el("input", {
          type: "text",
          value: currentPageRange,
          placeholder: "e.g. 1-5,0,6",
          class: "technical-input",
          oninput: (e: any) => {
            currentPageRange = e.target.value;
            triggerRender();
          },
        }),
      ]),
      // Layout Count (Adaptive label)
      el("div", { class: "control-group" }, [
        el("label", {}, [
          currentLineDirection === "column"
            ? t("StitchMenu.columnCount")
            : t("StitchMenu.rowCount"),
        ]),
        renderStepper(currentLineCount, 1, (val) => {
          currentLineCount = val;
          updateGridLayout(false);
        }),
      ]),
      // Unified Overlap (sets both H and V)
      el("div", { class: "control-group" }, [
        el("label", {}, ["Overlap"]),
        renderStepper(currentHorizontalMargin, 0, (val) => {
          currentHorizontalMargin = val;
          currentVerticalMargin = val;
          updateGridLayout(false);
          refreshView(); // Keep advanced separate inputs in sync
        }),
      ]),
      // Advanced Toggle
      el("div", { class: "control-group" }, [
        el("label", {}, ["Tools"]),
        el(
          "button",
          {
            class: `btn-ghost toggle-advanced ${showAdvancedStitch ? "active" : ""}`,
            onclick: () => {
              showAdvancedStitch = !showAdvancedStitch;
              refreshView();
            },
          },
          [el("span", { class: "material-symbols-rounded" }, ["tune"])],
        ),
      ]),
      // Recenter
      el("div", { class: "control-group" }, [
        el("label", {}, ["View"]),
        el(
          "button",
          {
            class: "btn-ghost icon-only",
            title: t("Header.recenter"),
            onclick: () => fitToScreen(),
          },
          [
            el("span", { class: "material-symbols-rounded" }, [
              "center_focus_strong",
            ]),
          ],
        ),
      ]),
      // Advanced Settings
      showAdvancedStitch
        ? el(
            "div",
            {
              class: "advanced-controls",
              style: "display: flex; gap: 0.75rem; flex-wrap: wrap;",
            },
            [
              // Order/Direction
              el("div", { class: "control-group" }, [
                el("label", {}, ["Order"]),
                renderDropdown(
                  [
                    { value: "column", label: t("StitchMenu.columnCount") },
                    { value: "row", label: t("StitchMenu.rowCount") },
                  ],
                  currentLineDirection,
                  (val) => {
                    currentLineDirection = val as "column" | "row";
                    updateGridLayout(false);
                    refreshView();
                  },
                ),
              ]),
              // Alignment
              el("div", { class: "control-group" }, [
                el("label", {}, ["Alignment"]),
                renderDropdown(
                  [
                    { value: "top", label: t("StitchMenu.topAlignment") },
                    { value: "bottom", label: t("StitchMenu.bottomAlignment") },
                  ],
                  currentVerticalAlignment,
                  (val) => {
                    currentVerticalAlignment = val as "top" | "bottom";
                    updateGridLayout(false);
                    refreshView();
                  },
                ),
              ]),
              // Separate Overlaps
              el("div", { class: "control-group" }, [
                el("label", {}, [t("StitchMenu.horizontal")]),
                renderStepper(currentHorizontalMargin, 0, (val) => {
                  currentHorizontalMargin = val;
                  updateGridLayout(false);
                }),
              ]),
              el("div", { class: "control-group" }, [
                el("label", {}, [t("StitchMenu.vertical")]),
                renderStepper(currentVerticalMargin, 0, (val) => {
                  currentVerticalMargin = val;
                  updateGridLayout(false);
                }),
              ]),
            ],
          )
        : "",
    ]);

    // Remove outer toolbar-section class to prevent double padding when nested
    section.className = "toolbar-menu-content";
    return section;
  };

  const renderLayersMenu = () => {
    return el("div", { class: "toolbar-menu-content" }, [layerList]);
  };

  const showExportModal = () => {
    const baseName = state.currentFileName.replace(/\.[^/.]+$/, "");
    let exportName = baseName + "-prepped";
    let localFormat = exportFormat;
    let localStitch = activePrepTab === "stitch";

    const overlay = el(
      "div",
      {
        class: "modal-overlay",
        onclick: (e: Event) => {
          if (e.target === overlay) overlay.remove();
        },
      },
      [
        el("div", { class: "modal-content" }, [
          el("h2", {}, [t("SaveMenu.save")]),
          el("div", { class: "control-group" }, [
            el("label", {}, ["Filename"]),
            el("input", {
              type: "text",
              value: exportName,
              class: "technical-input",
              oninput: (e: any) => (exportName = e.target.value),
            }),
          ]),
          el("div", { class: "control-group" }, [
            el("label", {}, ["Format"]),
            el(
              "select",
              {
                class: "technical-input",
                onchange: (e: any) => (localFormat = e.target.value),
              },
              [
                el(
                  "option",
                  { value: "svg", selected: localFormat === "svg" },
                  ["SVG"],
                ),
                el(
                  "option",
                  { value: "pdf", selected: localFormat === "pdf" },
                  ["PDF"],
                ),
              ],
            ),
          ]),
          el("label", { class: "checkbox-label" }, [
            el("input", {
              type: "checkbox",
              checked: localStitch,
              onchange: (e: any) => (localStitch = e.target.checked),
            }),
            t("SaveMenu.exportStitches"),
          ]),
          el("div", { class: "modal-actions" }, [
            el(
              "button",
              {
                class: "btn-ghost",
                onclick: () => overlay.remove(),
              },
              [t("General.close")],
            ),
            el(
              "button",
              {
                class: "btn-primary",
                onclick: () => {
                  triggerExport(localFormat, localStitch, exportName);
                  overlay.remove();
                },
              },
              [t("SaveMenu.save")],
            ),
          ]),
        ]),
      ],
    );

    document.body.appendChild(overlay);
  };

  const renderExportGroup = () => {
    return el("div", { class: "control-group export-group" }, [
      el("label", {}, [t("SaveMenu.save")]),
      el(
        "button",
        {
          class: "btn-primary icon-only",
          title: t("SaveMenu.save"),
          onclick: () => showExportModal(),
        },
        [el("span", { class: "material-symbols-rounded" }, ["download"])],
      ),
    ]);
  };

  const toolbar = el("div", { class: "prep-toolbar" }, [
    tabControls,
    el("div", { class: "toolbar-section main-controls" }, [
      activePrepTab === "stitch" ? renderStitchMenu() : renderLayersMenu(),
      renderExportGroup(),
    ]),
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    toolbar,
    preview,
    status,
  ]);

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
    panX = Math.max(padding / 2, (rect.width - gridW * zoomScale) / 2);
    panY = Math.max(padding / 2, (rect.height - gridH * zoomScale) / 2);
    updateTransform();
  }

  function updateGridLayout(autoFit: boolean = false) {
    // Robust extraction of page dimensions from SVG attributes or viewBox
    const firstSvg = currentPageSVGs.find(
      (s) => s.includes("width=") || s.includes("viewBox="),
    );

    // Extract number and unit. MuPDF usually provides points (no unit or pt)
    const wMatch =
      firstSvg?.match(/width=["']([\d.]+)(pt|px|mm|cm|in)?["']/) ||
      firstSvg?.match(/viewBox=["'][\d.-]+\s+[\d.-]+\s+([\d.]+)/);
    const hMatch =
      firstSvg?.match(/height=["']([\d.]+)(pt|px|mm|cm|in)?["']/) ||
      firstSvg?.match(/viewBox=["'][\d.-]+\s+[\d.-]+\s+[\d.-]+\s+([\d.]+)/);

    const toPt = (val: string | undefined, unit: string | undefined) => {
      const n = parseFloat(val || "0");
      if (unit === "in") return n * 72;
      if (unit === "mm") return n * 2.83465;
      if (unit === "cm") return n * 28.3465;
      if (unit === "px") return n * 0.75; // 72/96
      return n; // Default to points
    };

    // Normalize everything to PDF Points (72 DPI)
    const pageWidth = toPt(wMatch?.[1], wMatch?.[2]);
    const pageHeight = toPt(hMatch?.[1], hMatch?.[2]);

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

    const bufferCopy = currentPdfBuffer.slice(0);
    worker.postMessage(
      {
        type: "EXPORT",
        pdfBuffer: bufferCopy,
        format,
        enabledLayers,
        cols: currentLineCount,
        marginPt: currentHorizontalMargin, // Maintain overlap in both for consistency
        pageRange: currentPageRange,
        lineDirection: currentLineDirection,
        verticalAlignment: currentVerticalAlignment,
        stitch: stitch,
        fileName: fileName,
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
      status.textContent = "Render complete.";

      updateGridLayout(isFirstRender);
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
    // Silently restore SVGs from cache without triggering a full re-render cycle
    if (cachedPrepData.svgs && currentPageSVGs.length === 0) {
      currentPageSVGs = cachedPrepData.svgs;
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
    // Only auto-fit if we are at the initial default view
    updateGridLayout(zoomScale === 1 && panX === 0 && panY === 0);
  }

  return viewPrep;
}
