import paper from "paper";
import { paperScope, settings, EDIT_ANNOTATION_COLOR, activeTracePath } from "../state";

export interface HandlesHooks {
  isLayerLocked?: (layer: paper.Layer | null | undefined) => boolean;
  getSelectedStampItem?: () => paper.Group | null;
  getSelectedTextItem?: () => paper.PointText | null;
  syncGrainlineDataInItem?: (item: paper.Item) => void;
  saveSettings?: () => void;
}

let handlesHooks: HandlesHooks = {};

export function setHandlesHooks(hooks: HandlesHooks) {
  handlesHooks = { ...handlesHooks, ...hooks };
}

export let traceNodeGroup: paper.Group | null = null;

export function updateTraceNodeMarkers() {
  if (traceNodeGroup) {
    traceNodeGroup.remove();
    traceNodeGroup = null;
  }
  if (!paperScope || !activeTracePath || activeTracePath.segments.length === 0) return;

  traceNodeGroup = new paperScope.Group();
  traceNodeGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;
  activeTracePath.segments.forEach((seg, index) => {
    const isFirst = index === 0;
    const r = (isFirst ? 2 : 1.5) / zoom;
    const circle = new paperScope!.Path.Circle({
      center: seg.point,
      radius: r,
      fillColor: isFirst ? new paperScope!.Color(EDIT_ANNOTATION_COLOR) : new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color(EDIT_ANNOTATION_COLOR),
      strokeWidth: 1 / zoom,
      strokeScaling: false,
    });
    circle.data = { isHelper: true };
    traceNodeGroup!.addChild(circle);
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(traceNodeGroup);
  }
  traceNodeGroup.bringToFront();
}

export function clearTraceNodeMarkers() {
  if (traceNodeGroup) {
    traceNodeGroup.remove();
    traceNodeGroup = null;
  }
}

export let pathHandlesGroup: paper.Group | null = null;
export let selectedPathForHandles: paper.Path | null = null;
export let layoutSelectionGroup: paper.Group | null = null;

export function clearLayoutSelectionBoxes() {
  if (layoutSelectionGroup) {
    layoutSelectionGroup.remove();
    layoutSelectionGroup = null;
  }
}

export function updateLayoutSelectionBoxes() {
  clearLayoutSelectionBoxes();
  if (!paperScope || !paperScope.project || (settings.activeTool !== "layout" && settings.activeTool !== "select" && settings.activeTool !== "stamp" && settings.activeTool !== "text")) return;

  layoutSelectionGroup = new paperScope.Group();
  layoutSelectionGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;
  const selectedStamp = handlesHooks.getSelectedStampItem?.();
  const selectedText = handlesHooks.getSelectedTextItem?.();

  if (selectedStamp || selectedText) {
    const item = (selectedStamp || selectedText)!;
    const itemBounds = item.bounds;
    const fs = typeof (item as any).fontSize === "number" ? (item as any).fontSize : 20;
    const bounds = (itemBounds && itemBounds.width > 0 && itemBounds.height > 0)
      ? itemBounds
      : new paperScope.Rectangle(item.bounds.center.x - 25, item.bounds.center.y - fs / 2, 50, fs);
    if (bounds) {
      const strokeCol = '#2563eb';
      const expandedBounds = bounds.expand(Math.max(6 / zoom, 3));
      const box = new paperScope.Path.Rectangle(expandedBounds);
      box.strokeColor = new paperScope.Color(strokeCol);
      box.strokeWidth = 1.5 / zoom;
      box.dashArray = [5 / zoom, 4 / zoom];
      box.strokeScaling = false;
      box.data = { isHelper: true };
      layoutSelectionGroup.addChild(box);

      const stemLength = 24 / zoom;
      const rotateHandlePos = expandedBounds.topCenter.subtract(new paperScope.Point(0, stemLength));
      const stem = new paperScope.Path.Line(expandedBounds.topCenter, rotateHandlePos);
      stem.strokeColor = new paperScope.Color(strokeCol);
      stem.strokeWidth = 1.5 / zoom;
      stem.strokeScaling = false;
      stem.data = { isHelper: true };
      layoutSelectionGroup.addChild(stem);

      const handleRadius = 5 / zoom;
      const rotateHandle = new paperScope.Path.Circle({
        center: rotateHandlePos,
        radius: handleRadius,
        fillColor: new paperScope.Color('#ffffff'),
        strokeColor: new paperScope.Color(strokeCol),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      rotateHandle.data = {
        isRotateHandle: true,
        isItemRotateHandle: true,
        targetItem: item,
        center: bounds.center,
        isHelper: true,
      };
      layoutSelectionGroup.addChild(rotateHandle);

      const cornerRadius = 3 / zoom;
      const corners = [
        { pt: expandedBounds.topLeft, origin: expandedBounds.bottomRight, type: "tl" },
        { pt: expandedBounds.topRight, origin: expandedBounds.bottomLeft, type: "tr" },
        { pt: expandedBounds.bottomLeft, origin: expandedBounds.topRight, type: "bl" },
        { pt: expandedBounds.bottomRight, origin: expandedBounds.topLeft, type: "br" },
      ];
      corners.forEach(({ pt, origin, type }) => {
        const cornerBox = new paperScope!.Path.Rectangle({
          center: pt,
          size: new paperScope!.Size(cornerRadius * 2, cornerRadius * 2),
          fillColor: new paperScope!.Color('#ffffff'),
          strokeColor: new paperScope!.Color(strokeCol),
          strokeWidth: 1.5 / zoom,
          strokeScaling: false,
        });
        cornerBox.data = {
          isScaleHandle: true,
          isItemScaleHandle: true,
          targetItem: item,
          scaleCorner: type,
          scaleOrigin: origin,
          startBounds: expandedBounds.clone(),
          isHelper: true,
        };
        layoutSelectionGroup!.addChild(cornerBox);
      });

      const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
      if (topLayer) {
        topLayer.addChild(layoutSelectionGroup);
      }
      layoutSelectionGroup.bringToFront();
      return;
    }
  }

  // Draw selection bounds for active/selected layer
  const activeLayer = paperScope.project.activeLayer;
  if (!activeLayer || activeLayer.name === 'Background' || (handlesHooks.isLayerLocked && handlesHooks.isLayerLocked(activeLayer))) return;

  const targetLayers = [activeLayer];
  targetLayers.forEach((layer) => {
    const realChildren = layer.children.filter(
      (c) => c.name !== 'fabricBoundary' && !c.data?.isHelper && c.visible !== false
    );
    if (realChildren.length === 0) return;

    let bounds = realChildren[0].bounds.clone();
    for (let i = 1; i < realChildren.length; i++) {
      bounds = bounds.unite(realChildren[i].bounds);
    }
    if (!bounds || bounds.width === 0 || bounds.height === 0) return;

    const strokeCol = '#2563eb';
    const box = new paperScope!.Path.Rectangle(bounds);
    box.strokeColor = new paperScope!.Color(strokeCol);
    box.strokeWidth = 1.5 / zoom;
    box.dashArray = [5 / zoom, 4 / zoom];
    box.strokeScaling = false;
    box.data = { isHelper: true };
    layoutSelectionGroup!.addChild(box);

    const stemLength = 24 / zoom;
    const rotateHandlePos = bounds.topCenter.subtract(new paperScope!.Point(0, stemLength));
    const stem = new paperScope!.Path.Line(bounds.topCenter, rotateHandlePos);
    stem.strokeColor = new paperScope!.Color(strokeCol);
    stem.strokeWidth = 1.5 / zoom;
    stem.strokeScaling = false;
    stem.data = { isHelper: true };
    layoutSelectionGroup!.addChild(stem);

    const handleRadius = 5 / zoom;
    const rotateHandle = new paperScope!.Path.Circle({
      center: rotateHandlePos,
      radius: handleRadius,
      fillColor: new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color(strokeCol),
      strokeWidth: 2 / zoom,
      strokeScaling: false,
    });
    rotateHandle.data = {
      isRotateHandle: true,
      layer,
      center: bounds.center,
      isHelper: true,
    };
    layoutSelectionGroup!.addChild(rotateHandle);

    const cornerRadius = 3 / zoom;
    const corners = [bounds.topLeft, bounds.topRight, bounds.bottomLeft, bounds.bottomRight];
    corners.forEach(cornerPt => {
      const cornerBox = new paperScope!.Path.Rectangle({
        center: cornerPt,
        size: new paperScope!.Size(cornerRadius * 2, cornerRadius * 2),
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color(strokeCol),
        strokeWidth: 1.5 / zoom,
        strokeScaling: false,
      });
      cornerBox.data = { isHelper: true };
      layoutSelectionGroup!.addChild(cornerBox);
    });
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(layoutSelectionGroup);
  }
  layoutSelectionGroup.bringToFront();
}

export function clearPathHandles() {
  if (pathHandlesGroup) {
    pathHandlesGroup.remove();
    pathHandlesGroup = null;
  }
  selectedPathForHandles = null;
}

export function updatePathHandles(targetPath?: paper.Path | null) {
  clearPathHandles();
  if (!paperScope || !paperScope.project || settings.activeTool !== "node") return;

  let path = targetPath;
  if (!path) {
    const selected = paperScope.project.selectedItems.filter(
      item => item.className === 'Path' && item.name !== 'fabricBoundary' && !item.data?.isHelper
    );
    if (selected.length === 1) {
      path = selected[0] as paper.Path;
    }
  }

  if (!path || path.className !== 'Path' || path.segments.length === 0 || (handlesHooks.isLayerLocked && handlesHooks.isLayerLocked(path.layer))) return;
  selectedPathForHandles = path;

  pathHandlesGroup = new paperScope.Group();
  pathHandlesGroup.data = { isHelper: true };

  const zoom = paperScope.view.zoom || settings.zoom || 1;

  // 1. Control handles and dashed lines for curved segments
  path.curves.forEach((curve) => {
    const seg1 = curve.segment1;
    const seg2 = curve.segment2;

    if (!seg1.handleOut.isZero()) {
      const c1 = seg1.point.add(seg1.handleOut);
      const line1 = new paperScope!.Path.Line(seg1.point, c1);
      line1.strokeColor = new paperScope!.Color('#2563eb');
      line1.strokeWidth = 1 / zoom;
      line1.dashArray = [3 / zoom, 3 / zoom];
      line1.strokeScaling = false;
      line1.data = { isHelper: true };
      pathHandlesGroup!.addChild(line1);

      const h1Circle = new paperScope!.Path.Circle({
        center: c1,
        radius: 6 / zoom,
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color('#2563eb'),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      h1Circle.data = { isHandle: true, handleType: "control1", segment: seg1, curve, path };
      pathHandlesGroup!.addChild(h1Circle);
    }

    if (!seg2.handleIn.isZero()) {
      const c2 = seg2.point.add(seg2.handleIn);
      const line2 = new paperScope!.Path.Line(seg2.point, c2);
      line2.strokeColor = new paperScope!.Color('#2563eb');
      line2.strokeWidth = 1 / zoom;
      line2.dashArray = [3 / zoom, 3 / zoom];
      line2.strokeScaling = false;
      line2.data = { isHelper: true };
      pathHandlesGroup!.addChild(line2);

      const h2Circle = new paperScope!.Path.Circle({
        center: c2,
        radius: 6 / zoom,
        fillColor: new paperScope!.Color('#ffffff'),
        strokeColor: new paperScope!.Color('#2563eb'),
        strokeWidth: 2 / zoom,
        strokeScaling: false,
      });
      h2Circle.data = { isHandle: true, handleType: "control2", segment: seg2, curve, path };
      pathHandlesGroup!.addChild(h2Circle);
    }
  });

  // 2. Vertex markers (segments)
  path.segments.forEach((seg, index) => {
    const vertex = new paperScope!.Path.Rectangle({
      center: seg.point,
      size: new paperScope!.Size(8 / zoom, 8 / zoom),
      fillColor: new paperScope!.Color('#ffffff'),
      strokeColor: new paperScope!.Color('#2563eb'),
      strokeWidth: 2 / zoom,
      strokeScaling: false,
    });
    vertex.data = { isHandle: true, handleType: "vertex", segment: seg, segmentIndex: index, path };
    pathHandlesGroup!.addChild(vertex);
  });

  const topLayer = paperScope.project.layers[paperScope.project.layers.length - 1];
  if (topLayer) {
    topLayer.addChild(pathHandlesGroup);
  }
  pathHandlesGroup.bringToFront();
}
