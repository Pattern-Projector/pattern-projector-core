import "./style.css";
import MupdfWorker from "./mupdf-worker.ts?worker";
const worker = new MupdfWorker();

const dropZone = document.getElementById("drop-zone")!;
const fileInput = document.getElementById("pdf-upload") as HTMLInputElement;
const status = document.getElementById("status")!;
const preview = document.getElementById("output-preview")!;

// Layer selection state
let currentPdfBuffer: ArrayBuffer | null = null;
let currentLayers: Array<{ id: number; name: string; visible: boolean }> = [];
let currentPageCount = 0;
let renderTimeout: number | null = null;

// Create zoom wrapper for pan/zoom transformations
const zoomWrapper = document.createElement("div");
zoomWrapper.id = "zoom-wrapper";
preview.appendChild(zoomWrapper);

// Create SVG container that will hold the rendered pattern
const svgContainer = document.createElement("div");
svgContainer.id = "svg-container";
zoomWrapper.appendChild(svgContainer);

const controlsPanel = document.getElementById("controls-panel")!;

// ── Zoom and pan state ─────────────────────────────────────────────────────
let zoomScale = 1;
let panX = 0;
let panY = 0;
let isPanning = false;
let panStart = { x: 0, y: 0 };

// Pinch state
const activePointers = new Map<number, { x: number; y: number }>();
let lastPinchDist = 0;
let lastPinchMidX = 0;
let lastPinchMidY = 0;

function isOnOverlay(el: EventTarget | null): boolean {
  if (!el) return false;
  return !!(el as HTMLElement).closest?.("#controls-panel");
}

function getPreviewRect() {
  return preview.getBoundingClientRect();
}

function applyZoom(newScale: number, originX: number, originY: number) {
  const clampedScale = Math.max(0.1, Math.min(20, newScale));
  const scaleRatio = clampedScale / zoomScale;
  panX = originX - scaleRatio * (originX - panX);
  panY = originY - scaleRatio * (originY - panY);
  zoomScale = clampedScale;
  updateTransform();
}

function updateTransform() {
  zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomScale})`;
  zoomWrapper.style.transformOrigin = "0 0";
}

function resetZoomPan() {
  zoomScale = 1;
  panX = 0;
  panY = 0;
  updateTransform();
}

// ── Wheel zoom (about cursor) ──────────────────────────────────────────────
preview.addEventListener(
  "wheel",
  (e) => {
    if (isOnOverlay(e.target)) return;
    e.preventDefault();
    const rect = getPreviewRect();
    const originX = e.clientX - rect.left;
    const originY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    applyZoom(zoomScale * factor, originX, originY);
  },
  { passive: false },
);

// ── Pointer events (pan + pinch) ───────────────────────────────────────────
preview.addEventListener("pointerdown", (e) => {
  if (isOnOverlay(e.target)) return;
  preview.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 1) {
    isPanning = true;
    panStart = { x: e.clientX - panX, y: e.clientY - panY };
    preview.style.cursor = "grabbing";
  } else if (activePointers.size === 2) {
    isPanning = false;
    preview.style.cursor = "default";
    const [a, b] = [...activePointers.values()];
    const rect = getPreviewRect();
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
    const rect = getPreviewRect();
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const midX = (a.x + b.x) / 2 - rect.left;
    const midY = (a.y + b.y) / 2 - rect.top;

    if (lastPinchDist > 0) {
      const factor = dist / lastPinchDist;
      applyZoom(zoomScale * factor, midX, midY);
    }

    panX += midX - lastPinchMidX;
    panY += midY - lastPinchMidY;
    updateTransform();

    lastPinchDist = dist;
    lastPinchMidX = midX;
    lastPinchMidY = midY;
  }
});

function releasePointer(e: PointerEvent) {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    isPanning = false;
    preview.style.cursor = "grab";
  } else if (activePointers.size === 1) {
    const [remaining] = activePointers.values();
    panStart = { x: remaining.x - panX, y: remaining.y - panY };
    isPanning = true;
  }
}

preview.addEventListener("pointerup", releasePointer);
preview.addEventListener("pointercancel", releasePointer);

// Double-click to reset
preview.addEventListener("dblclick", (e) => {
  if (isOnOverlay(e.target)) return;
  resetZoomPan();
});

// ── File handling ──────────────────────────────────────────────────────────
dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.style.borderColor = "#888";
});

dropZone.addEventListener("dragleave", () => {
  dropZone.style.borderColor = "#ccc";
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.style.borderColor = "#ccc";
  const file = e.dataTransfer?.files[0];
  if (file) handleFile(file);
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) handleFile(file);
});

function handleFile(file: File) {
  status.textContent = `Extracting layers from ${file.name}…`;
  svgContainer.innerHTML = "";
  resetZoomPan();

  dropZone.classList.add("small");
  dropZone.innerHTML = "<p>📁 Choose another PDF</p>";

  const reader = new FileReader();
  reader.onload = () => {
    currentPdfBuffer = reader.result as ArrayBuffer;
    worker.postMessage({
      type: "GET_LAYERS",
      pdfBuffer: reader.result,
    });
  };
  reader.readAsArrayBuffer(file);
}

// ── Render trigger ─────────────────────────────────────────────────────────
function triggerRender() {
  if (renderTimeout) clearTimeout(renderTimeout);

  renderTimeout = window.setTimeout(() => {
    if (!currentPdfBuffer) return;

    const cols = parseInt(
      (document.getElementById("grid-cols") as HTMLInputElement).value,
    );
    const marginPt = parseInt(
      (document.getElementById("margin-pt") as HTMLInputElement).value,
    );
    const layerCheckboxes = document.querySelectorAll(
      ".layer-checkbox",
    ) as NodeListOf<HTMLInputElement>;
    const enabledLayers = Array.from(layerCheckboxes)
      .filter((cb) => cb.checked)
      .map((cb) => parseInt(cb.dataset.layerId || "0"));

    status.textContent = `Rendering with ${enabledLayers.length} selected layer(s)…`;

    const bufferCopy = currentPdfBuffer.slice(0);
    worker.postMessage(
      {
        type: "RENDER",
        pdfBuffer: bufferCopy,
        enabledLayers,
        cols,
        marginPt,
      },
      [bufferCopy],
    );
  }, 300);
}

document.addEventListener("change", (e) => {
  const target = e.target as HTMLElement;
  if (
    target.classList.contains("layer-checkbox") ||
    target.id === "grid-cols" ||
    target.id === "margin-pt"
  ) {
    triggerRender();
  }
});

// ── Worker messages ────────────────────────────────────────────────────────
worker.onmessage = (event) => {
  const { type, layers, pageCount, svg, svgs, message } = event.data;

  if (type === "LAYERS") {
    currentLayers = layers;
    currentPageCount = pageCount;
    status.textContent = `Found ${pageCount} page(s) with ${layers.length} layer(s).`;

    const layerList = document.getElementById("layer-list")!;
    layerList.innerHTML = "";

    if (layers.length === 0) {
      layerList.innerHTML =
        "<p><em>No selectable layers found in PDF.</em></p>";
    } else {
      for (const layer of layers) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "layer-checkbox";
        checkbox.dataset.layerId = layer.id.toString();
        checkbox.checked = layer.visible;
        label.appendChild(checkbox);
        label.appendChild(document.createTextNode(` ${layer.name}`));
        layerList.appendChild(label);
      }
      triggerRender();
    }

    controlsPanel.style.display = "block";
  } else if (type === "RESULT") {
    if (svg) {
      status.textContent = "SVG layout updated.";
      svgContainer.innerHTML = svg;
    } else if (svgs) {
      status.textContent = `Done — ${svgs.length} page(s) converted.`;
      svgContainer.innerHTML = svgs
        .map((s: string) => `<div>${s}</div>`)
        .join("");
    }
  } else if (type === "ERROR") {
    status.textContent = `Error: ${message}`;
  }
};
