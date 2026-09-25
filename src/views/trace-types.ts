import type { TraceSettings } from "./trace-engine";

export interface TraceViewState {
  activeTab: "setup" | "trace";
  isImage: boolean;
  currentImageBounds: { minX: number, minY: number, maxX: number, maxY: number, width: number, height: number };
  cachedImg: HTMLImageElement | null;
  cachedImgSrc: string;
  setupLayer: HTMLElement | null;
}

export interface TraceDOM {
  workspace: HTMLElement;
  svgContainer: HTMLDivElement;
  backgroundCanvas: HTMLCanvasElement;
  setupBackgroundLayer: HTMLElement;
  traceSvg: SVGElement;
  magContent: HTMLElement;
  magBackgroundCanvas: HTMLCanvasElement;
  magTraceSvg: SVGElement;
  crosshair: HTMLElement;
  magnifier: HTMLElement;
  mainContainer: HTMLElement;
  traceWorkspaceContainer: HTMLElement;
  piecesPanel: HTMLElement;
  toolbar: HTMLElement;
}

export interface TraceContext {
  dom: TraceDOM;
  vs: TraceViewState;
  refreshView: () => void;
  updateTransform: () => void;
}
