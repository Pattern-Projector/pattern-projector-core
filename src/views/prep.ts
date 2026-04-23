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

// Persist settings across re-renders (prevents resetting to 1 column during background loads)
let currentCols = 1;
let currentMargin = 0;

let onWorkerMessage: ((data: any) => void) | null = null;

worker.onmessage = (event) => {
  // Use explicit access to avoid ReferenceErrors in some environments
  const type = event.data.type;
  const layers = event.data.layers;
  const pageCount = event.data.pageCount;
  const svgs = event.data.svgs;
  const svg = event.data.svg;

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
            renderIndividual: true, // Request individual page array
          },
          [bufferCopy],
        );
      }
    } else if (type === "RESULT") {
      cachedPrepData.svgs = svgs || (svg ? [svg] : null);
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

  const status = el("div", { class: "prep-status" }, [t("Core.loading")]);
  const layerList = el("div", { class: "layer-list" });
  const pageGrid = el("div", { class: "page-grid" });
  const zoomWrapper = el("div", { class: "zoom-wrapper" }, [pageGrid]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

  let currentPageSVGs: string[] = cachedPrepData?.svgs || [];

  function updateTransform() {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
  }

  function fitToScreen() {
    const rect = preview.getBoundingClientRect();
    const gridRect = pageGrid.getBoundingClientRect();

    if (gridRect.width === 0 || gridRect.height === 0) return;

    const padding = 40;
    const gridW = gridRect.width / zoomScale;
    const gridH = gridRect.height / zoomScale;

    // Safety: Prevent division by zero or NaN if the grid hasn't reflowed yet
    if (gridW <= 0 || gridH <= 0) return;

    let scale = Math.min(
      (rect.width - padding) / gridW,
      (rect.height - padding) / gridH,
    );

    zoomScale = scale;
    panX = (rect.width - gridW * zoomScale) / 2;
    panY = (rect.height - gridH * zoomScale) / 2;
    updateTransform();
  }

  // Convert to function declarations for hoisting
  function updateGridLayout(autoFit: boolean = false) {
    currentCols = parseInt(gridColsInput.value) || 1;
    currentMargin = parseInt(marginInput.value) || 0;

    pageGrid.style.gridTemplateColumns = `repeat(${currentCols}, max-content)`;
    pageGrid.style.columnGap = `${-currentMargin}pt`;
    pageGrid.style.rowGap = `${-currentMargin}pt`;

    pageGrid.replaceChildren(
      ...currentPageSVGs.map((svgMarkup) => {
        const page = el("div", { class: "page-item" });
        page.innerHTML = svgMarkup;
        return page;
      }),
    );

    if (autoFit) {
      setTimeout(fitToScreen, 0);
    }
  }

  const gridColsInput = el("input", {
    type: "number",
    id: "grid-cols",
    value: currentCols.toString(),
    min: "1",
  }) as HTMLInputElement;
  const marginInput = el("input", {
    type: "number",
    id: "margin-pt",
    value: currentMargin.toString(),
    min: "-500",
  }) as HTMLInputElement;

  const sidebar = el("aside", { class: "prep-sidebar" }, [
    el("h2", {}, [t("StitchMenu.pageRange")]),
    el("div", { class: "control-group" }, [
      el("label", { for: "grid-cols" }, [t("StitchMenu.columnCount")]),
      gridColsInput,
    ]),
    el("div", { class: "control-group" }, [
      el("label", { for: "margin-pt" }, [t("StitchMenu.verticalOverlap")]),
      marginInput,
    ]),
    el(
      "button",
      {
        class: "btn-ghost",
        style: "margin-top: 0.5rem; width: 100%; justify-content: center;",
        onclick: () => fitToScreen(),
      },
      [
        el("span", { class: "material-symbols-rounded" }, ["fullscreen_exit"]),
        t("Header.recenter"),
      ],
    ),
    el("h2", {}, [t("LayerMenu.title")]),
    layerList,
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    sidebar,
    preview,
    status,
  ]);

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
      const layerCheckboxes = layerList.querySelectorAll(
        ".layer-checkbox",
      ) as NodeListOf<HTMLInputElement>;
      const enabledLayers = Array.from(layerCheckboxes)
        .filter((cb) => cb.checked)
        .map((cb) => parseInt(cb.dataset.layerId || "0"));

      status.textContent = t("Core.loading");
      const bufferCopy = currentPdfBuffer.slice(0);
      worker.postMessage(
        {
          type: "RENDER",
          pdfBuffer: bufferCopy,
          enabledLayers,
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

  // UI Update Logic
  const handleWorkerData = (data: any) => {
    const type = data.type;
    const layers = data.layers;
    const pageCount = data.pageCount;
    const svgs = data.svgs;
    const svg = data.svg;
    const message = data.message;

    if (type === "LAYERS") {
      status.textContent = `PDF: ${pageCount} pages, ${layers.length} layers.`;
      layerList.innerHTML = "";
      layers.forEach((l: any) => {
        const cb = el("input", {
          type: "checkbox",
          class: "layer-checkbox",
        }) as HTMLInputElement;
        cb.checked = l.visible;
        cb.dataset.layerId = l.id.toString();
        cb.onchange = triggerRender;
        layerList.appendChild(el("label", {}, [cb, ` ${l.name}`]));
      });
    } else if (type === "RESULT") {
      status.textContent = "Render complete.";
      currentPageSVGs = svgs || (svg ? [svg] : []);
      updateGridLayout(true);
    } else if (type === "ERROR") {
      status.textContent = `Error: ${message}`;
    }
  };

  // Register this view to receive worker updates
  onWorkerMessage = handleWorkerData;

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

  // UI updates only (No worker trip needed for layout changes!)
  gridColsInput.oninput = () => updateGridLayout(false);
  marginInput.oninput = () => updateGridLayout(false);

  // Perform initial layout if data exists
  if (currentPageSVGs.length > 0) {
    updateGridLayout(true);
  }

  return viewPrep;
}
