import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import MupdfWorker from "@/mupdf-worker?worker";
import "@/views/prep.css";

const worker = new MupdfWorker();

/**
 * Cache to store pre-rendered PDF data to avoid re-processing when switching views.
 */
let cachedPrepData: {
  fileName: string;
  pdfBuffer: ArrayBuffer | null;
  layers: any[] | null;
  pageCount: number;
  svg: string | null;
} | null = null;

/**
 * Callback to update the active Prep view when worker messages arrive.
 */
let onWorkerMessage: ((data: any) => void) | null = null;

/**
 * Global worker message handler to manage background processing and caching.
 */
worker.onmessage = (event) => {
  const { type, layers, pageCount, svg } = event.data;

  if (cachedPrepData && cachedPrepData.fileName === state.currentFileName) {
    if (type === "LAYERS") {
      cachedPrepData.layers = layers;
      cachedPrepData.pageCount = pageCount;

      // Background auto-render: Trigger a default render immediately after layers are found
      const bufferCopy = cachedPrepData.pdfBuffer?.slice(0);
      if (bufferCopy) {
        worker.postMessage(
          {
            type: "RENDER",
            pdfBuffer: bufferCopy,
            enabledLayers: layers
              .filter((l: any) => l.visible)
              .map((l: any) => l.id),
            cols: 1,
            marginPt: 0,
          },
          [bufferCopy],
        );
      }
    } else if (type === "RESULT") {
      cachedPrepData.svg = svg;
    }
  }

  if (onWorkerMessage) onWorkerMessage(event.data);
};

/**
 * Starts background processing for a PDF so it's ready when the user navigates to Prep.
 */
export function preRenderPDF(file: File) {
  if (cachedPrepData?.fileName === file.name) return;

  cachedPrepData = {
    fileName: file.name,
    pdfBuffer: null,
    layers: null,
    pageCount: 0,
    svg: null,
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
  const svgContainer = el("div", { class: "svg-container" });
  const zoomWrapper = el("div", { class: "zoom-wrapper" }, [svgContainer]);
  const preview = el("div", { class: "output-preview" }, [zoomWrapper]);

  const gridColsInput = el("input", {
    type: "number",
    id: "grid-cols",
    value: "1",
    min: "1",
  }) as HTMLInputElement;
  const marginInput = el("input", {
    type: "number",
    id: "margin-pt",
    value: "0",
    min: "0",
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
    el("h2", {}, [t("LayerMenu.title")]),
    layerList,
  ]);

  const viewPrep = el("div", { class: "view-prep" }, [
    sidebar,
    preview,
    status,
  ]);

  const updateTransform = () => {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
  };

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
          cols: parseInt(gridColsInput.value) || 1,
          marginPt: parseInt(marginInput.value) || 0,
        },
        [bufferCopy],
      );
    }, 300);
  };

  // Interaction Logic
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
    const { type, layers, pageCount, svg, message } = data;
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
      svgContainer.innerHTML = svg;
      fitToScreen();
    } else if (type === "ERROR") {
      status.textContent = `Error: ${message}`;
    }
  };

  const fitToScreen = () => {
    const svgElement = svgContainer.querySelector("svg");
    if (!svgElement) return;
    const rect = preview.getBoundingClientRect();
    const svgW = parseFloat(svgElement.getAttribute("width") || "0");
    const svgH = parseFloat(svgElement.getAttribute("height") || "0");

    if (svgW > 0 && svgH > 0) {
      const padding = 40;
      zoomScale = Math.min(
        (rect.width - padding) / svgW,
        (rect.height - padding) / svgH,
      );
      panX = (rect.width - svgW * zoomScale) / 2;
      panY = (rect.height - svgH * zoomScale) / 2;
      updateTransform();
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
    if (cachedPrepData.svg) {
      handleWorkerData({ type: "RESULT", svg: cachedPrepData.svg });
    }
  } else if (state.fileData) {
    preRenderPDF(
      state.fileData instanceof File
        ? state.fileData
        : new File([state.fileData], state.currentFileName),
    );
  }

  gridColsInput.onchange = triggerRender;
  marginInput.onchange = triggerRender;

  // Initial Load
  if (state.fileData) {
    const reader = new FileReader();
    reader.onload = () => {
      currentPdfBuffer = reader.result as ArrayBuffer;
      worker.postMessage({
        type: "GET_LAYERS",
        pdfBuffer: currentPdfBuffer,
        mimeType: state.fileData!.type,
      });
    };
    reader.readAsArrayBuffer(state.fileData);
  }

  return viewPrep;
}
