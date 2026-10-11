import { el } from "@/lib/dom";
import * as Engine from "@/views/edit/engine";
import paper from "paper";
import { setupEditGestures } from "./gestures";

export interface EditCanvasContext {
  workspace: HTMLElement;
  zoomWrapper: HTMLElement;
  fabricBoundary: HTMLElement;
  canvas: HTMLCanvasElement;
  updateTransform: () => void;
  renderDrawings: () => void;
  cleanup: () => void;
}

export function createEditCanvas(opts?: { onUIUpdate?: () => void }): EditCanvasContext {
  const workspace = el("div", {
    class: "edit-workspace",
    style: "flex: 1; position: relative; overflow: hidden; background: transparent; cursor: default; touch-action: none; min-height: 0; min-width: 0;",
  });

  const zoomWrapper = el("div", {
    class: "zoom-wrapper",
    style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;",
  });

  const canvas = el("canvas", {
    id: "edit-canvas",
    "data-paper-resize": "true",
    style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; touch-action: none;"
  }) as HTMLCanvasElement;

  workspace.appendChild(canvas);

  const scope = new paper.PaperScope();
  scope.setup(canvas);
  Engine.setPaperScope(scope);

  // Background layer for fabric boundary
  const bgLayer = new scope.Layer({ name: "Background", locked: true });
  const fabricRect = new scope.Path.Rectangle({
    point: [0, 0],
    size: [0, 0],
    fillColor: new scope.Color(0.2, 0.5, 0.9, 0.05), // Matches var(--primary) with 5% opacity
    strokeColor: new scope.Color(0.5, 0.5, 0.5, 0.2), // Light border
    strokeWidth: 2
  });
  
  const mainLayer = new scope.Layer({ name: "Main" });
  mainLayer.activate();

  // ResizeObserver to ensure Paper.js updates its view size when workspace changes
  const resizeObserver = new ResizeObserver(() => {
    scope.view.viewSize = new paper.Size(workspace.clientWidth, workspace.clientHeight);
    updateTransform();
  });
  resizeObserver.observe(workspace);

  const updateTransform = () => {
    const s = Engine.settings;
    
    const w = s.fabricDimensions.width;
    const l = s.fabricDimensions.length;
    let wPx = s.fabricDimensions.unit === "in" ? w * 96 : (w / 2.54) * 96;
    let lPx = s.fabricDimensions.unit === "in" ? l * 96 : (l / 2.54) * 96;

    if (scope.view) {
      scope.view.zoom = s.zoom;
      scope.view.center = new paper.Point(
        wPx / 2 - s.panX / s.zoom,
        lPx / 2 - s.panY / s.zoom
      );
    }
    
    // Update fabric boundary in Paper.js
    if (!fabricRect.layer && scope.project) {
      let bgLayer = scope.project.layers.find(l => l.name === "Background");
      if (!bgLayer) {
        bgLayer = new scope.Layer({ name: "Background", locked: true });
        bgLayer.sendToBack();
      }
      bgLayer.addChild(fabricRect);
    }
    
    fabricRect.bounds.width = wPx;
    fabricRect.bounds.height = lPx;
    fabricRect.visible = w > 0 && l > 0;

    if (Engine.activeTracePath) {
      Engine.updateTraceNodeMarkers();
    }
    if (Engine.selectedPathForHandles) {
      Engine.updatePathHandles(Engine.selectedPathForHandles);
    }
  };

  const renderDrawings = () => {
    if (scope.view) {
      (scope.view as any)._needsUpdate = true;
      scope.view.update();
    }
  };

  const magCanvas = el("canvas", {
    class: "trace-background-canvas",
    style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none;"
  }) as HTMLCanvasElement;
  const magContent = el("div", { class: "magnifier-content", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%;" }, [magCanvas]);
  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier magnifier-trace" }, [magContent, crosshair]);
  document.body.appendChild(magnifier);

  const cleanupGestures = setupEditGestures(workspace, {
    canvas,
    magnifier,
    magCanvas,
    updateTransform,
    renderDrawings,
    refreshUI: opts?.onUIUpdate
  });

  return {
    workspace,
    zoomWrapper,
    fabricBoundary: workspace,
    canvas,
    updateTransform,
    renderDrawings,
    cleanup: () => {
      if (document.body.contains(magnifier)) {
        document.body.removeChild(magnifier);
      }
      resizeObserver.disconnect();
      cleanupGestures();
      Engine.setPaperScope(null as any);
      scope.project.clear();
      scope.view.remove();
    }
  };
}
