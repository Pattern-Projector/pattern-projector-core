import { state } from "@/state";
import { getPDFThumbnail } from "@/lib/file-utils";

export type ArrangeMode = "move" | "lasso" | "grainline";

export interface PatternOverlay {
  id: string;
  name: string;
  fileData: Blob | null;
  transform: { x: number; y: number; r: number; scaleX: number; scaleY: number };
  visible: boolean;
  /** If set, this layer is a clipped piece rendered from a snapshot */
  clipSrc: string | null;
}

export interface ArrangeSettings {
  mode: ArrangeMode;
  activeLayerId: string | null;
  activeLassoPoints: { x: number; y: number }[];
  activeGrainlinePoints: { x: number; y: number }[];
  dragHandle: string | null;
  panX: number;
  panY: number;
  zoomScale: number;
  isPanning: boolean;
  textDragTarget: SVGElement | null;
  textDragStart: { x: number; y: number } | null;
  textInitialTransformX: number;
  textInitialTransformY: number;
  overlays: PatternOverlay[];
  fabricDimensions: { width: number; length: number; unit: string };
}

export const settings: ArrangeSettings = {
  mode: "move",
  activeLayerId: null,
  activeLassoPoints: [],
  activeGrainlinePoints: [],
  dragHandle: null,
  panX: 0,
  panY: 0,
  zoomScale: 1,
  isPanning: false,
  textDragTarget: null,
  textDragStart: null,
  textInitialTransformX: 0,
  textInitialTransformY: 0,
  overlays: [],
  fabricDimensions: { width: 45, length: 100, unit: "in" }
};

export function fitToScreen(workspace: HTMLElement, svgContainer: HTMLElement) {
  const rect = workspace.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  // Calculate the bounding box of all content
  const ppi = settings.fabricDimensions.unit === "cm" ? 72 / 2.54 : 72;
  const fabricW = settings.fabricDimensions.width * ppi;
  const fabricH = settings.fabricDimensions.length * ppi;

  // Fabric rect is at (200, 50), so content box is roughly:
  const contentW = 200 + fabricW;
  const contentH = 50 + fabricH;

  const padding = 40;
  const scale = Math.min(
    (rect.width - padding) / contentW,
    (rect.height - padding) / contentH,
    2 // don't zoom in too much
  );

  settings.zoomScale = Math.max(scale, 0.05);
  settings.panX = padding / 2;
  settings.panY = padding / 2;
  svgContainer.style.transform = `translate(${settings.panX}px, ${settings.panY}px) scale(${settings.zoomScale})`;
}

/** Ensure the main file is present as the bottom layer */
export function ensureMainLayer() {
  if (!state.fileData) return;
  const existing = settings.overlays.find(o => o.id === "main");
  if (!existing) {
    settings.overlays.unshift({
      id: "main",
      name: state.currentFileName || "Main Pattern",
      fileData: state.fileData,
      transform: { x: 0, y: 0, r: 0, scaleX: 1, scaleY: 1 },
      visible: true,
      clipSrc: null,
    });
    settings.activeLayerId = "main";
  }
}

export function getActiveLayer(): PatternOverlay | null {
  if (!settings.activeLayerId) return null;
  return settings.overlays.find(o => o.id === settings.activeLayerId) ?? null;
}

export function reorderLayer(fromIndex: number, toIndex: number) {
  if (fromIndex === toIndex) return;
  if (fromIndex < 0 || fromIndex >= settings.overlays.length) return;
  if (toIndex < 0 || toIndex >= settings.overlays.length) return;
  const [moved] = settings.overlays.splice(fromIndex, 1);
  settings.overlays.splice(toIndex, 0, moved);
  state.triggerNotify();
}

export function toggleLayerVisibility(id: string) {
  const overlay = settings.overlays.find(o => o.id === id);
  if (overlay) {
    overlay.visible = !overlay.visible;
    state.triggerNotify();
  }
}

export interface NewLayerOptions {
  name?: string;
  width: number;
  height: number;
  unit: string;
  background: string;
}

export function addEmptyLayer(opts?: NewLayerOptions) {
  const id = "layer_" + Date.now();
  let clipSrc: string | null = null;

  if (opts && opts.width > 0 && opts.height > 0) {
    const ppi = opts.unit === "cm" ? 72 / 2.54 : 72;
    const w = opts.width * ppi;
    const h = opts.height * ppi;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${opts.background || 'transparent'}" /></svg>`;
    clipSrc = `data:image/svg+xml;base64,${btoa(svg)}`;
  }

  settings.overlays.push({
    id,
    name: opts?.name || "New Layer",
    fileData: null,
    transform: { x: 0, y: 0, r: 0, scaleX: 1, scaleY: 1 },
    visible: true,
    clipSrc,
  });
  settings.activeLayerId = id;
  state.triggerNotify();
}

export async function finishLasso() {
  if (settings.activeLassoPoints.length < 3 || !settings.activeLayerId) {
    settings.activeLassoPoints = [];
    return;
  }

  const sourceOverlay = settings.overlays.find(o => o.id === settings.activeLayerId);
  if (!sourceOverlay || !sourceOverlay.fileData) {
    settings.activeLassoPoints = [];
    return;
  }

  // Get the source image
  const src = await getOverlayImage(sourceOverlay);
  if (!src) {
    settings.activeLassoPoints = [];
    return;
  }

  // Create a clipped image on an offscreen canvas
  const clipSrc = await createClippedImage(src, settings.activeLassoPoints);

  // Determine bounding box of lasso to position the new layer
  let minX = Infinity, minY = Infinity;
  settings.activeLassoPoints.forEach(p => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
  });

  const id = "piece_" + Date.now();
  settings.overlays.push({
    id,
    name: "Cut Piece",
    fileData: null,
    transform: {
      x: sourceOverlay.transform.x + minX,
      y: sourceOverlay.transform.y + minY,
      r: sourceOverlay.transform.r,
      scaleX: 1,
      scaleY: 1,
    },
    visible: true,
    clipSrc,
  });

  settings.activeLayerId = id;
  settings.activeLassoPoints = [];
  settings.mode = "move";
  state.triggerNotify();
}

async function createClippedImage(src: string, points: { x: number; y: number }[]): Promise<string> {
  return new Promise((resolve) => {
    // Calculate bounding box
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    points.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });

    const width = maxX - minX;
    const height = maxY - minY;

    if (src.startsWith("<svg")) {
      // For SVG sources, create a data URI with clip path embedded
      const svgNs = "http://www.w3.org/2000/svg";
      const clipId = "clip_" + Date.now();
      const pathData = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x - minX} ${p.y - minY}`).join(' ') + ' Z';

      const wrapper = `<svg xmlns="${svgNs}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <defs><clipPath id="${clipId}"><path d="${pathData}" /></clipPath></defs>
        <g clip-path="url(#${clipId})" transform="translate(${-minX}, ${-minY})">
          ${src}
        </g>
      </svg>`;
      resolve(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(wrapper)))}`);
      return;
    }

    // For raster images, use canvas clipping
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;

      ctx.beginPath();
      points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x - minX, p.y - minY);
        else ctx.lineTo(p.x - minX, p.y - minY);
      });
      ctx.closePath();
      ctx.clip();

      ctx.drawImage(img, -minX, -minY);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve("");
    img.src = src;
  });
}

export function arrangeToGrainline(layerId: string) {
  const layer = settings.overlays.find(o => o.id === layerId);
  if (!layer) return;

  if (settings.activeGrainlinePoints.length === 2) {
    const dx = settings.activeGrainlinePoints[1].x - settings.activeGrainlinePoints[0].x;
    const dy = settings.activeGrainlinePoints[1].y - settings.activeGrainlinePoints[0].y;
    const currentAngle = Math.atan2(dy, dx) * (180 / Math.PI);
    const targetAngle = -90;
    const diff = targetAngle - currentAngle;
    layer.transform.r = (layer.transform.r + diff) % 360;
    state.triggerNotify();
  }
}

export async function addOverlay(file: File) {
  const overlay: PatternOverlay = {
    id: Date.now().toString(),
    name: file.name,
    fileData: file,
    transform: { x: 0, y: 0, r: 0, scaleX: 1, scaleY: 1 },
    visible: true,
    clipSrc: null,
  };
  settings.overlays.push(overlay);
  settings.activeLayerId = overlay.id;
  state.triggerNotify();
}

export function removeOverlay(id: string) {
  settings.overlays = settings.overlays.filter(o => o.id !== id);
  if (settings.activeLayerId === id) {
    settings.activeLayerId = settings.overlays.length > 0 ? settings.overlays[settings.overlays.length - 1].id : null;
  }
  state.triggerNotify();
}

export async function getOverlayImage(overlay: PatternOverlay): Promise<string> {
  // If this is a clipped piece, return the clip source directly
  if (overlay.clipSrc) return overlay.clipSrc;

  // For the main layer, prefer the pre-cached thumbnail from state
  if (overlay.id === "main" && state.thumbnail) {
    return state.thumbnail;
  }

  if (!overlay.fileData) return "";

  if (overlay.fileData.type.includes("pdf")) {
    return await getPDFThumbnail(overlay.fileData as File);
  } else if (overlay.fileData.type.includes("svg")) {
    return await overlay.fileData.text();
  } else if (overlay.fileData.type.startsWith("image/")) {
    return URL.createObjectURL(overlay.fileData);
  }

  // Fallback: Blob may lack MIME type — try state.thumbnail
  if (state.thumbnail) return state.thumbnail;
  return "";
}
