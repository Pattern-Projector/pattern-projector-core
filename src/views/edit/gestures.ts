import { Point, transformPoint, type Matrix3x3, mmul, matTranslate, matScale, matRotate } from "@/lib/canvas-utils";
import { getMagnifierPosition } from "@/lib/magnifier";
import * as Engine from "@/views/edit/engine";
import * as AlterEngine from "@/views/edit/alter-engine";
import paper from "paper";

export function setupEditGestures(
  wrapper: HTMLElement,
  deps: {
    canvas?: HTMLCanvasElement;
    magnifier?: HTMLElement;
    magCanvas?: HTMLCanvasElement;
    updateTransform: () => void;
    renderDrawings: () => void;
    refreshUI?: () => void;
  }
) {
  const pointers = new Map<number, PointerEvent>();
  let isDraggingCanvas = false;
  let isDraggingActiveGroup = false;
  let didPushDragGroupHistory = false;
  let alterSlashStart: paper.Point | null = null;
  let alterSlashPreview: paper.Path.Line | null = null;
  let alterSlashAngleLabel: paper.PointText | null = null;
  let isDraggingSlash = false;
  let activeSlashHandle: "start" | "end" | null = null;
  let bustWaistStart: paper.Point | null = null;
  let isDraggingWaistCut = false;
  let activeWaistHandle: "start" | "end" | null = null;
  let activeBustHandle: string | null = null;
  let initialZoom = 1;
  let initialPan = { x: 0, y: 0 };
  let initialPinchDist = 0;
  let initialPinchCenter = { x: 0, y: 0 };

  const snapAnglePoint = (origin: paper.Point, target: paper.Point, snapDegrees = 45): paper.Point => {
    const delta = target.subtract(origin);
    const len = delta.length;
    if (len < 1e-4) return target;
    const angleRad = (delta.angle * Math.PI) / 180;
    const stepRad = (snapDegrees * Math.PI) / 180;
    const snappedRad = Math.round(angleRad / stepRad) * stepRad;
    return new paper.Point(origin.x + len * Math.cos(snappedRad), origin.y + len * Math.sin(snappedRad));
  };

  const getPinchCenter = (p1: PointerEvent, p2: PointerEvent) => ({
    x: (p1.clientX + p2.clientX) / 2,
    y: (p1.clientY + p2.clientY) / 2
  });
  const getPinchDist = (p1: PointerEvent, p2: PointerEvent) =>
    Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);

  const updateMagnifier = (e: PointerEvent) => {
    if (!deps.magnifier || !deps.magCanvas || !deps.canvas) return;
    const { magnifier, magCanvas, canvas } = deps;
    const magSize = 180;
    magnifier.style.display = "block";
    magnifier.style.width = `${magSize}px`;
    magnifier.style.height = `${magSize}px`;

    const magPos = getMagnifierPosition({
      cursorX: e.clientX,
      cursorY: e.clientY,
      magWidth: magSize,
      magHeight: magSize,
    });
    magnifier.style.left = `${magPos.left}px`;
    magnifier.style.top = `${magPos.top}px`;

    const dpr = window.devicePixelRatio || 1;
    if (magCanvas.width !== magSize * dpr || magCanvas.height !== magSize * dpr) {
      magCanvas.width = magSize * dpr;
      magCanvas.height = magSize * dpr;
    }
    const magCtx = magCanvas.getContext("2d");
    if (magCtx && canvas.width > 0 && canvas.height > 0) {
      magCtx.save();
      magCtx.fillStyle = "#ffffff";
      magCtx.fillRect(0, 0, magCanvas.width, magCanvas.height);

      const rect = canvas.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const canvasX = localX * scaleX;
      const canvasY = localY * scaleY;

      const zoom = 2.5;
      const srcW = (magSize / zoom) * scaleX;
      const srcH = (magSize / zoom) * scaleY;
      let sx = canvasX - srcW / 2;
      let sy = canvasY - srcH / 2;
      let sw = srcW;
      let sh = srcH;
      let dx = 0;
      let dy = 0;
      let dw = magCanvas.width;
      let dh = magCanvas.height;

      if (sx < 0) {
        const diff = -sx;
        dx += (diff / sw) * dw;
        dw -= (diff / sw) * dw;
        sw -= diff;
        sx = 0;
      }
      if (sy < 0) {
        const diff = -sy;
        dy += (diff / sh) * dh;
        dh -= (diff / sh) * dh;
        sh -= diff;
        sy = 0;
      }
      if (sx + sw > canvas.width) {
        const diff = (sx + sw) - canvas.width;
        dw -= (diff / sw) * dw;
        sw -= diff;
      }
      if (sy + sh > canvas.height) {
        const diff = (sy + sh) - canvas.height;
        dh -= (diff / sh) * dh;
        sh -= diff;
      }
      if (sw > 0 && sh > 0 && dw > 0 && dh > 0) {
        magCtx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
      }
      magCtx.restore();
    }
  };

  const hideMagnifier = () => {
    if (deps.magnifier) {
      deps.magnifier.style.display = "none";
    }
  };

  const viewToProject = (x: number, y: number) => {
    if (!Engine.paperScope) return new paper.Point(0, 0);
    const rect = wrapper.getBoundingClientRect();
    return Engine.paperScope.view.viewToProject(new paper.Point(x - rect.left, y - rect.top));
  };

  let selectionPath: paper.Path | null = null;
  let isDrawingSelection = false;
  let isDraggingItems = false;
  let tracePreviewLine: paper.Path.Line | null = null;
  let grainlineStart: paper.Point | null = null;
  let grainlinePreview: paper.Path.Line | null = null;
  let isDraggingGrainline = false;
  let dragHandle: { handleType: string; segment: paper.Segment; path: paper.Path } | null = null;
  let dragCurve: { curve: paper.Curve; path: paper.Path } | null = null;

  const commitGrainline = (startPt: paper.Point, endPt: paper.Point) => {
    Engine.pushHistory();
    const mid = startPt.add(endPt).divide(2);
    const hit = Engine.paperScope!.project.hitTest(mid, { fill: true, stroke: true, tolerance: 30 });
    let targetGroup: paper.Item | null = null;
    if (hit && hit.item) {
      let curr = hit.item;
      while (curr.parent && curr.parent.className === 'Group' && curr.parent.name !== 'Background') {
        targetGroup = curr.parent;
        curr = curr.parent;
      }
    }

    const glGroup = new Engine.paperScope!.Group();
    Engine.renderGrainlineContent(
      glGroup,
      startPt,
      endPt,
      Engine.settings.grainlineArrows || "both",
      "GRAINLINE"
    );

    if (targetGroup && targetGroup !== glGroup) {
      targetGroup.addChild(glGroup);
    }
    Engine.paperScope!.project.deselectAll();
    glGroup.selected = true;
    Engine.setActiveGrainlineItem(glGroup);
    Engine.saveSettings();
  };

  const onPointerDown = (e: PointerEvent) => {
    wrapper.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);

    if (pointers.size === 2) {
      isDraggingCanvas = true;
      const pts = Array.from(pointers.values());
      initialPinchDist = getPinchDist(pts[0], pts[1]);
      initialPinchCenter = getPinchCenter(pts[0], pts[1]);
      initialZoom = Engine.settings.zoom;
      initialPan = { x: Engine.settings.panX, y: Engine.settings.panY };
      return;
    }

    if (pointers.size === 1) {
      if (e.button === 1 || e.button === 2 || (e.shiftKey && Engine.settings.activeTool !== "select")) {
        isDraggingCanvas = true;
        return;
      }
      
      const s = Engine.settings;
      if (!Engine.paperScope) return;
      const pt = viewToProject(e.clientX, e.clientY);

      // --- ALTER TOOL ---
      if (s.activeTool === "alter") {
        const activeLayer = Engine.getActiveLayer();
        if (Engine.isLayerLocked(activeLayer)) {
          isDraggingCanvas = true;
          return;
        }
        if (AlterEngine.alterState.mode === "slash_spread") {
          if (AlterEngine.alterState.slashSpreadStep === "slash") {
            alterSlashStart = pt;
            isDraggingSlash = true;
            return;
          } else if (AlterEngine.alterState.slashSpreadStep === "spread") {
            const hitHandle = AlterEngine.alterState.helperGroup?.hitTest(pt, {
              segments: true,
              fill: true,
              stroke: true,
              tolerance: 15 / s.zoom,
              match: (hit: paper.HitResult) => hit.item?.data?.isSlashHandle !== undefined,
            });

            if (hitHandle?.item?.data?.isSlashHandle) {
              activeSlashHandle = hitHandle.item.data.isSlashHandle;
              return;
            }

            // Also check proximity to p1 or p2 directly
            if (AlterEngine.alterState.slashStart && pt.getDistance(AlterEngine.alterState.slashStart) < 20 / s.zoom) {
              activeSlashHandle = "start";
              return;
            }
            if (AlterEngine.alterState.slashEnd && pt.getDistance(AlterEngine.alterState.slashEnd) < 20 / s.zoom) {
              activeSlashHandle = "end";
              return;
            }

            isDraggingCanvas = true;
            return;
          }
        } else if (AlterEngine.alterState.mode === "bust_adjustment") {
          const bustStep = AlterEngine.alterState.bustStep;
          if (bustStep === "cut_waist") {
            const hitHandle = AlterEngine.alterState.helperGroup?.hitTest(pt, {
              segments: true,
              fill: true,
              stroke: true,
              tolerance: 15 / s.zoom,
              match: (hit: paper.HitResult) => hit.item?.data?.isBustWaistHandle !== undefined,
            });
            if (hitHandle?.item?.data?.isBustWaistHandle) {
              activeWaistHandle = hitHandle.item.data.isBustWaistHandle;
              return;
            }
            if (AlterEngine.alterState.waistCutStart && pt.getDistance(AlterEngine.alterState.waistCutStart) < 20 / s.zoom) {
              activeWaistHandle = "start";
              return;
            }
            if (AlterEngine.alterState.waistCutEnd && pt.getDistance(AlterEngine.alterState.waistCutEnd) < 20 / s.zoom) {
              activeWaistHandle = "end";
              return;
            }

            bustWaistStart = pt;
            isDraggingWaistCut = true;
            return;
          } else if (bustStep === "template" || bustStep === "adjust") {
            const hitHandle = AlterEngine.alterState.helperGroup?.hitTest(pt, {
              segments: true,
              fill: true,
              stroke: true,
              tolerance: 15 / s.zoom,
              match: (hit: paper.HitResult) => hit.item?.data?.isBustHandle !== undefined,
            });
            if (hitHandle?.item?.data?.isBustHandle) {
              activeBustHandle = hitHandle.item.data.isBustHandle;
              return;
            }
            isDraggingCanvas = true;
            return;
          }
        }
        return;
      }

      // --- 1. PEN / TRACE TOOL ---
      if (s.activeTool === "trace") {
        const activeLayer = Engine.getActiveLayer();
        if (Engine.isLayerLocked(activeLayer)) {
          isDraggingCanvas = true;
          return;
        }
        if (!Engine.activeTracePath) {
          Engine.pushHistory();
          const newPath = new Engine.paperScope.Path();
          newPath.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
          newPath.strokeWidth = 1;
          newPath.strokeScaling = false;
          newPath.add(pt);
          Engine.setActiveTracePath(newPath);
          s.currentTracePoints = [{ x: pt.x, y: pt.y }];
          Engine.updateTraceNodeMarkers();
        } else {
          // Check if clicking near the starting segment to close loop
          if (Engine.activeTracePath.segments.length > 2 && pt.getDistance(Engine.activeTracePath.firstSegment.point) < 20 / s.zoom) {
            Engine.activeTracePath.closed = true;
            Engine.finishActiveTrace();
            Engine.clearTraceNodeMarkers();
            if (tracePreviewLine) { tracePreviewLine.remove(); tracePreviewLine = null; }
            s.activeTool = "select";
            hideMagnifier();
          } else {
            Engine.activeTracePath.add(pt);
            s.currentTracePoints.push({ x: pt.x, y: pt.y });
            Engine.updateTraceNodeMarkers();
            Engine.pushHistory();
          }
        }
        deps.renderDrawings();
        updateMagnifier(e);
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 2. NOTCH TOOL ---
      if (s.activeTool === "notch") {
        let closestPath: paper.Path | null = null;
        let closestLoc: paper.CurveLocation | null = null;
        let minDist = Infinity;

        // 1. Direct stroke hit with generous tolerance
        const strokeHit = Engine.paperScope.project.hitTest(pt, {
          stroke: true,
          tolerance: 40 / s.zoom,
          match: (hit: paper.HitResult) => {
            const item = hit.item;
            return item &&
              item.name !== 'fabricBoundary' &&
              !item.data?.isNotch &&
              !item.data?.isHelper &&
              !Engine.isLayerLocked(item.layer);
          }
        });

        if (strokeHit && strokeHit.item) {
          let item = strokeHit.item;
          if (item.data?.isSeamAllowance && item.className === 'Path') {
            item = Engine.resolveSeamSourcePath(item as paper.Path);
          }
          if (item.className === 'Path' && !item.data?.isSeamAllowance) {
            closestPath = item as paper.Path;
            const localPt = closestPath.parent ? closestPath.parent.globalToLocal(pt) : pt;
            closestLoc = closestPath.getNearestLocation(localPt);
            minDist = 0;
          }
        }

        // 2. Nearest path search with expanded 60px tolerance
        if (!closestPath || !closestLoc) {
          const paths = Engine.paperScope.project.getItems({
            match: (item: paper.Item) =>
              item.className === 'Path' &&
              item.name !== 'fabricBoundary' &&
              !item.data?.isNotch &&
              !item.data?.isHelper &&
              !item.data?.isGrainline &&
              !item.data?.isSeamAllowance &&
              !item.data?.isCenterLine &&
              !item.data?.isMirrorLine &&
              !Engine.isLayerLocked(item.layer)
          }) as paper.Path[];

          for (const p of paths) {
            const localCheckPt = p.parent ? p.parent.globalToLocal(pt) : pt;
            const loc = p.getNearestLocation(localCheckPt);
            if (loc) {
              const worldPt = p.localToGlobal(loc.point);
              const dist = worldPt.getDistance(pt);
              if (dist < minDist) {
                minDist = dist;
                closestPath = p;
                closestLoc = loc;
              }
            }
          }
        }

        const maxTolerance = 60 / s.zoom;
        if (closestPath && closestLoc && minDist < maxTolerance) {
          Engine.pushHistory();
          const length = 14;
          const gap = 5;
          const notchGroup = new Engine.paperScope.Group();
          notchGroup.data = { isNotch: true, notchType: s.notchType };
          
          let normal = closestLoc.normal.multiply(-1); // Inward direction
          if (closestPath.closed) {
            const testPt = closestLoc.point.add(normal.multiply(4));
            if (!closestPath.contains(testPt)) {
              normal = normal.multiply(-1);
            }
          }
          const tangent = closestLoc.tangent;
          const p0 = closestLoc.point;
          
          const drawTick = (offset: number) => {
            const ox = p0.x + tangent.x * offset;
            const oy = p0.y + tangent.y * offset;
            const ex = ox + normal.x * length;
            const ey = oy + normal.y * length;
            const tick = new Engine.paperScope.Path.Line(
              new Engine.paperScope.Point(ox, oy),
              new Engine.paperScope.Point(ex, ey)
            );
            tick.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
            tick.strokeWidth = 1;
            tick.strokeScaling = false;
            notchGroup.addChild(tick);
          };
          
          const nType = s.notchType || 1;
          if (nType === 1) {
            drawTick(0);
          } else if (nType === 2) {
            drawTick(-gap / 2);
            drawTick(gap / 2);
          } else if (nType === 3) {
            drawTick(-gap);
            drawTick(0);
            drawTick(gap);
          }
          
          const pathGroup = Engine.getOrCreateGroupForPath(closestPath);
          pathGroup.addChild(notchGroup);
          Engine.saveSettings();
          deps.renderDrawings();
        }
        return;
      }

      // --- 3. GRAINLINE TOOL ---
      if (s.activeTool === "grainline") {
        const activeLayer = Engine.getActiveLayer();
        if (Engine.isLayerLocked(activeLayer)) {
          isDraggingCanvas = true;
          return;
        }

        // First check if clicking an existing grainline to select it
        const hitGl = Engine.paperScope.project.hitTest(pt, { stroke: true, fill: true, tolerance: 10 });
        if (hitGl && hitGl.item) {
          let curr: paper.Item | null = hitGl.item;
          while (curr && !curr.data?.isGrainline && curr.parent && curr.parent.className !== 'Layer') {
            curr = curr.parent;
          }
          if (curr && curr.data?.isGrainline) {
            Engine.paperScope.project.deselectAll();
            curr.selected = true;
            Engine.setActiveGrainlineItem(curr as paper.Group);
            if (curr.data.grainlineArrows) {
              s.grainlineArrows = curr.data.grainlineArrows;
            }
            grainlineStart = null;
            isDraggingGrainline = false;
            if (grainlinePreview) { grainlinePreview.remove(); grainlinePreview = null; }
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
            return;
          }
        }

        if (grainlineStart) {
          // Second click completes grainline!
          if (pt.getDistance(grainlineStart) > 10) {
            commitGrainline(grainlineStart, pt);
          }
          if (grainlinePreview) {
            grainlinePreview.remove();
            grainlinePreview = null;
          }
          grainlineStart = null;
          isDraggingGrainline = false;
          deps.renderDrawings();
          if (deps.refreshUI) deps.refreshUI();
          return;
        }

        // First click/press
        grainlineStart = pt;
        isDraggingGrainline = true;
        return;
      }

      // --- 4. TEXT TOOL ---
      if (s.activeTool === "text") {
        const activeLayer = Engine.getActiveLayer();
        if (Engine.isLayerLocked(activeLayer)) {
          isDraggingCanvas = true;
          return;
        }

        Engine.pushHistory();
        const hit = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, tolerance: 20 });
        let targetGroup: paper.Item | null = null;
        if (hit && hit.item) {
          let curr = hit.item;
          while (curr.parent && curr.parent.className === 'Group' && curr.parent.name !== 'Background') {
            targetGroup = curr.parent;
            curr = curr.parent;
          }
        }

        const textItem = new Engine.paperScope.PointText({
          point: pt,
          content: s.currentText || "Pattern Label",
          fillColor: new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR),
          fontSize: s.textFontSize || 20,
          fontFamily: 'sans-serif',
          justification: 'center'
        });
        if (s.textRotation) {
          textItem.rotate(s.textRotation, pt);
        }
        if (targetGroup) {
          targetGroup.addChild(textItem);
        }
        Engine.paperScope.project.deselectAll();
        textItem.selected = true;
        Engine.saveSettings();
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 5. STAMP TOOL ---
      if (s.activeTool === "stamp") {
        const activeLayer = Engine.getActiveLayer();
        if (Engine.isLayerLocked(activeLayer)) {
          isDraggingCanvas = true;
          return;
        }
        // First check if clicking an existing stamp to select it
        const hitStamp = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, tolerance: 10 });
        if (hitStamp && hitStamp.item) {
          let curr: paper.Item | null = hitStamp.item;
          while (curr && !curr.data?.isStamp && curr.parent && curr.parent.className !== 'Layer') {
            curr = curr.parent;
          }
          if (curr && curr.data?.isStamp) {
            Engine.paperScope.project.deselectAll();
            curr.selected = true;
            Engine.setActiveStampItem(curr);
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
            return;
          }
        }

        Engine.pushHistory();
        const hit = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, tolerance: 20 });
        let targetGroup: paper.Item | null = null;
        if (hit && hit.item) {
          let curr = hit.item;
          while (curr.parent && curr.parent.className === 'Group' && curr.parent.name !== 'Background') {
            targetGroup = curr.parent;
            curr = curr.parent;
          }
        }

        const stampGroup = new Engine.paperScope.Group();
        stampGroup.data = { isStamp: true, icon: s.currentStampIcon };

        if (s.currentStampIcon === "svg-buttonhole") {
          const line = new Engine.paperScope.Path.Line(
            new Engine.paperScope.Point(pt.x, pt.y - 12),
            new Engine.paperScope.Point(pt.x, pt.y + 12)
          );
          const capTop = new Engine.paperScope.Path.Line(
            new Engine.paperScope.Point(pt.x - 6, pt.y - 12),
            new Engine.paperScope.Point(pt.x + 6, pt.y - 12)
          );
          const capBottom = new Engine.paperScope.Path.Line(
            new Engine.paperScope.Point(pt.x - 6, pt.y + 12),
            new Engine.paperScope.Point(pt.x + 6, pt.y + 12)
          );
          [line, capTop, capBottom].forEach(p => {
            p.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
            p.strokeWidth = 1;
            p.strokeScaling = false;
            stampGroup.addChild(p);
          });
        } else {
          const iconContent = s.currentStampIcon === "svg-custom" ? "bookmark" : s.currentStampIcon;
          const txt = new Engine.paperScope.PointText({
            point: pt,
            content: iconContent,
            fillColor: new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR),
            fontSize: s.stampSize || 24,
            fontFamily: 'Material Symbols Rounded',
            justification: 'center'
          });
          stampGroup.addChild(txt);
        }

        if (s.stampRotation) {
          stampGroup.rotate(s.stampRotation, pt);
        }

        if (targetGroup) {
          targetGroup.addChild(stampGroup);
        }
        Engine.paperScope.project.deselectAll();
        stampGroup.selected = true;
        Engine.setActiveStampItem(stampGroup);
        Engine.saveSettings();
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 6. SEAM ALLOWANCE TOOL ---
      if (s.activeTool === "seam_allowance") {
        let targetPath: paper.Path | null = null;
        let clickedCurveIdx: number = -1;

        const hit = Engine.paperScope.project.hitTest(pt, {
          stroke: true,
          fill: true,
          tolerance: 20 / s.zoom,
          match: (h: paper.HitResult) =>
            h.item &&
            !Engine.isLayerLocked(h.item.layer) &&
            h.item.name !== 'fabricBoundary' &&
            !h.item.data?.isGrainline &&
            !h.item.data?.isNotch &&
            !h.item.data?.isHelper
        });
        if (hit && hit.item) {
          let item = hit.item;
          // If clicked the center/mirror line, redirect to the actual pattern piece
          if (item.data?.isCenterLine || item.data?.isMirrorLine) {
            const targetLayer = item.layer || Engine.getActiveLayer();
            const piece = targetLayer?.getItems({
              match: (i: paper.Item) =>
                (i.className === 'Path' || i.className === 'CompoundPath') &&
                !Engine.isLayerLocked(i.layer) &&
                i.name !== 'fabricBoundary' &&
                !i.data?.isGrainline &&
                !i.data?.isNotch &&
                !i.data?.isCenterLine &&
                !i.data?.isMirrorLine &&
                !i.data?.isHelper &&
                !i.data?.isSeamAllowance
            })[0];
            if (piece) {
              item = piece;
            }
          }
          if (item.className === 'Path' && !item.data?.isCenterLine && !item.data?.isMirrorLine) {
            targetPath = item as paper.Path;
          } else if (item.className === 'CompoundPath' && (item as paper.CompoundPath).children.length > 0) {
            targetPath = (item as paper.CompoundPath).children[0] as paper.Path;
          }
          if (hit.location) {
            clickedCurveIdx = hit.location.index;
          }
        }

        if (!targetPath) {
          const paths = Engine.paperScope.project.getItems({
            match: (item: paper.Item) =>
              item.className === 'Path' &&
              item.layer?.visible !== false &&
              !Engine.isLayerLocked(item.layer) &&
              item.name !== 'fabricBoundary' &&
              !item.data?.isGrainline &&
              !item.data?.isNotch &&
              !item.data?.isCenterLine &&
              !item.data?.isMirrorLine &&
              !item.data?.isHelper &&
              !item.data?.isSeamAllowance
          }) as paper.Path[];
          let minDist = Infinity;
          for (const p of paths) {
            const localCheckPt = p.parent ? p.parent.globalToLocal(pt) : pt;
            const loc = p.getNearestLocation(localCheckPt);
            if (loc) {
              const worldPt = p.localToGlobal(loc.point);
              const d = worldPt.getDistance(pt);
              if (d < minDist) {
                minDist = d;
                targetPath = p;
                clickedCurveIdx = loc.index;
              }
            }
          }
          if (minDist > 150 / s.zoom) {
            targetPath = null;
            clickedCurveIdx = -1;
          }
        }

        if (targetPath && targetPath.layer && targetPath.layer.name !== 'Background') {
          targetPath.layer.activate();
          s.activeLayerName = targetPath.layer.name;
        }

        if (targetPath) {
          // If user clicked an existing seam allowance path, get its source path
          let actualPath = targetPath;
          if (targetPath.data?.isSeamAllowance) {
            actualPath = Engine.resolveSeamSourcePath(targetPath);
          }

          // Recompute clickedCurveIdx on actualPath using nearest location to click point
          const localPt = actualPath.parent ? actualPath.parent.globalToLocal(pt) : pt;
          const nearestLoc = actualPath.getNearestLocation(localPt);
          if (nearestLoc) {
            clickedCurveIdx = nearestLoc.index;
          }

          const hasSiblingSA = actualPath.parent && actualPath.parent.className === 'Group' &&
            actualPath.parent.children.some(c => !!c.data?.isSeamAllowance);
          const hasExistingSA = !!(
            actualPath.data?.seamAllowancePathId ||
            actualPath.data?.seamLinkId ||
            actualPath.data?.segmentOverrides ||
            hasSiblingSA
          );

          if (hasExistingSA && !actualPath.data?.isSeamAllowance) {
            // Already has a seam allowance: clicking a segment selects that segment for editing
            Engine.setActiveSeamAllowancePath(actualPath, clickedCurveIdx);
            Engine.paperScope.project.deselectAll();
            actualPath.selected = true;
            if (actualPath.curves[clickedCurveIdx]) {
              actualPath.curves[clickedCurveIdx].selected = true;
            }
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
          } else if (!actualPath.data?.isSeamAllowance) {
            // First click: apply seam allowance to the whole path
            Engine.pushHistory();
            const sa = Engine.applySeamAllowanceToPath(actualPath);
            if (sa) {
              Engine.setActiveSeamAllowancePath(actualPath, -1);
              Engine.paperScope.project.deselectAll();
              actualPath.selected = true;
              Engine.saveSettings();
              deps.renderDrawings();
              if (deps.refreshUI) deps.refreshUI();
            }
          }
        }
        return;
      }

      // --- 7. DUPLICATE & UNFOLD / MIRROR TOOL ---
      if (s.activeTool === "mirror" || s.activeTool === "duplicate") {
        const mode = s.duplicateMode || (s.activeTool === "mirror" ? "unfold" : "duplicate");

        if (mode === "unfold" || mode === "mirror_line") {
          const activeLayer = Engine.getActiveLayer();
          if (activeLayer && !Engine.isLayerLocked(activeLayer)) {
            const hit = activeLayer.hitTest(pt, { stroke: true, tolerance: 15 / s.zoom });
            if (hit && hit.item && hit.item.className === 'Path' && hit.item.name !== 'fabricBoundary' && !hit.item.data?.isHelper) {
              const hitPath = hit.item as paper.Path;
              let p1: paper.Point | null = null;
              let p2: paper.Point | null = null;

              if (hit.location?.curve) {
                p1 = hit.location.curve.segment1.point;
                p2 = hit.location.curve.segment2.point;
              } else if (hitPath.segments.length >= 2) {
                p1 = hitPath.firstSegment.point;
                p2 = hitPath.lastSegment.point;
              }

              if (p1 && p2) {
                const success = Engine.mirrorGroupAlongLine(p1, p2, activeLayer);
                if (success) {
                  deps.renderDrawings();
                  if (deps.refreshUI) deps.refreshUI();
                }
              }
            }
          }
          return;
        }

        if (mode === "duplicate") {
          const hit = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, segments: true, tolerance: 15 / s.zoom });
          if (hit && hit.item && !Engine.isLayerLocked(hit.item.layer) && hit.item.name !== 'fabricBoundary' && !hit.item.data?.isHelper) {
            let target = hit.item;
            while (target.parent && target.parent.className !== 'Layer' && target.parent.className !== 'Project') {
              target = target.parent;
            }
            Engine.duplicateSelection(target);
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
            return;
          }
        }

        if (mode === "linked_mirror") {
          const hit = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, segments: true, tolerance: 15 / s.zoom });
          if (hit && hit.item && !Engine.isLayerLocked(hit.item.layer) && hit.item.name !== 'fabricBoundary' && !hit.item.data?.isHelper) {
            let target = hit.item;
            while (target.parent && target.parent.className !== 'Layer' && target.parent.className !== 'Project') {
              target = target.parent;
            }
            Engine.createLinkedMirror(target);
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
            return;
          }
        }
        return;
      }

      // --- 7.5 LAYOUT / FABRIC TOOL ---
      if (s.activeTool === "layout") {
        Engine.paperScope.project.deselectAll();
        Engine.clearPathHandles();

        // Find which unlocked, visible group (layer) was tapped
        const layers = Engine.paperScope.project.layers.filter(
          l => l.name !== 'Background' && l.visible && !Engine.isLayerLocked(l)
        );
        let hitLayer: paper.Layer | null = null;

        // 1. Direct stroke/fill hit across all unlocked layers (topmost first)
        for (let i = layers.length - 1; i >= 0; i--) {
          const ly = layers[i];
          const hit = ly.hitTest(pt, {
            fill: true,
            stroke: true,
            segments: true,
            tolerance: 14 / s.zoom,
            match: (h: paper.HitResult) => h.item?.name !== 'fabricBoundary' && !h.item?.data?.isHelper
          });
          if (hit && hit.item) {
            hitLayer = ly;
            break;
          }
        }

        // 2. Fallback: check if tap is inside a closed path or tight content bounds of a layer
        if (!hitLayer) {
          for (let i = layers.length - 1; i >= 0; i--) {
            const ly = layers[i];
            const bounds = Engine.getLayerContentBounds(ly);
            if (bounds && bounds.contains(pt)) {
              hitLayer = ly;
              break;
            }
          }
        }

        if (hitLayer) {
          if (!s.selectedLayerNames) s.selectedLayerNames = [];
          if (s.layoutMultiSelect) {
            if (s.selectedLayerNames.includes(hitLayer.name)) {
              // If already selected, keep it selected on press so dragging moves the multi-selection,
              // or toggle if more than 1 is selected
              if (s.selectedLayerNames.length > 1) {
                s.selectedLayerNames = s.selectedLayerNames.filter(n => n !== hitLayer!.name);
              }
            } else {
              s.selectedLayerNames.push(hitLayer.name);
            }
            hitLayer.activate();
            s.activeLayerName = hitLayer.name;
          } else {
            // If tapping an already-checked group in a multi-group selection, keep the multi-selection so they move together;
            // otherwise select just the tapped group.
            if (!s.selectedLayerNames.includes(hitLayer.name) || s.selectedLayerNames.length <= 1) {
              s.selectedLayerNames = [hitLayer.name];
            }
            hitLayer.activate();
            s.activeLayerName = hitLayer.name;
          }
          isDraggingActiveGroup = true;
          didPushDragGroupHistory = false;
          Engine.updateLayoutSelectionBoxes();
          deps.renderDrawings();
          if (deps.refreshUI) deps.refreshUI();
        } else {
          // Tapped empty space in Layout mode: pan the canvas smoothly on touch/mouse
          isDraggingCanvas = true;
        }
        return;
      }

      // --- 8. SELECT TOOL ---
      if (s.activeTool === "select") {
        if (s.selectTool === "lasso" || s.selectTool === "box") {
          Engine.pushHistory();
          selectionPath = new Engine.paperScope.Path();
          selectionPath.strokeColor = new Engine.paperScope.Color('blue');
          selectionPath.strokeWidth = 1;
          selectionPath.dashArray = [4, 4];
          selectionPath.add(pt);
          isDrawingSelection = true;
        } else {
          const unlockedLayers = Engine.paperScope.project.layers.filter(
            l => l.name !== 'Background' && Engine.isLayerVisible(l) && !Engine.isLayerLocked(l)
          );

          // 1. Check if adding point to line
          if (s.isAddingPoint) {
            for (let i = unlockedLayers.length - 1; i >= 0; i--) {
              const ly = unlockedLayers[i];
              const hitLine = ly.hitTest(pt, {
                stroke: true,
                tolerance: 15 / s.zoom,
                match: (h: paper.HitResult) => h.item?.className === 'Path' && h.item?.name !== 'fabricBoundary' && !h.item?.data?.isHelper
              });
              if (hitLine && hitLine.item) {
                const targetPath = hitLine.item as paper.Path;
                const loc = hitLine.location || targetPath.getNearestLocation(pt);
                if (loc) {
                  Engine.pushHistory();
                  ly.activate();
                  s.activeLayerName = ly.name;
                  targetPath.divideAt(loc);
                  Engine.syncLinkedPaths(targetPath);
                  s.isAddingPoint = false;
                  Engine.paperScope.project.deselectAll();
                  targetPath.selected = true;
                  Engine.updatePathHandles(targetPath);
                  Engine.saveSettings();
                  deps.renderDrawings();
                  if (deps.refreshUI) deps.refreshUI();
                  return;
                }
              }
            }
          }

          // 2. Check if clicking a control handle or vertex handle (moving nodes)
          const hitHandle = Engine.paperScope.project.hitTest(pt, {
            fill: true,
            stroke: true,
            tolerance: 10 / s.zoom,
            match: (h: paper.HitResult) => !!h.item?.data?.isHandle
          });
          if (hitHandle && hitHandle.item?.data?.isHandle) {
            const handlePath = hitHandle.item.data.path as paper.Path;
            if (handlePath && Engine.isLayerLocked(handlePath.layer)) {
              return;
            }
            Engine.pushHistory();
            dragHandle = {
              handleType: hitHandle.item.data.handleType,
              segment: hitHandle.item.data.segment,
              path: hitHandle.item.data.path,
            };
            return;
          }

          // 3. In Segment mode, check if clicking on an already-selected path edge/stroke to pull into a curve
          const activeLayer = Engine.getActiveLayer();
          if (s.selectTarget === "segment" && activeLayer && !Engine.isLayerLocked(activeLayer)) {
            const hitStroke = activeLayer.hitTest(pt, {
              stroke: true,
              tolerance: 10 / s.zoom,
              match: (h: paper.HitResult) =>
                h.item?.className === 'Path' &&
                h.item?.name !== 'fabricBoundary' &&
                !h.item?.data?.isHelper &&
                !h.item?.data?.isGrainline &&
                !h.item?.data?.isNotch
            });
            if (hitStroke && hitStroke.item) {
              const targetPath = hitStroke.item as paper.Path;
              if (targetPath.selected && hitStroke.location?.curve) {
                Engine.pushHistory();
                dragCurve = { curve: hitStroke.location.curve, path: targetPath };
                deps.renderDrawings();
                if (deps.refreshUI) deps.refreshUI();
                return;
              }
            }
          }

          // 4. Hit-test across all visible, unlocked groups (topmost first)
          let hitItem: paper.Item | null = null;
          let hitLayer: paper.Layer | null = null;

          for (let i = unlockedLayers.length - 1; i >= 0; i--) {
            const ly = unlockedLayers[i];
            const hit = ly.hitTest(pt, {
              fill: true,
              stroke: true,
              segments: true,
              tolerance: 12 / s.zoom,
              match: (h: paper.HitResult) => h.item?.name !== 'fabricBoundary' && !h.item?.data?.isHelper
            });
            if (hit && hit.item) {
              hitItem = hit.item;
              hitLayer = ly;
              break;
            }
          }

          // Fallback: check if tap is inside the content bounds of any visible, unlocked group
          if (!hitLayer) {
            for (let i = unlockedLayers.length - 1; i >= 0; i--) {
              const ly = unlockedLayers[i];
              const bounds = Engine.getLayerContentBounds(ly);
              if (bounds && bounds.contains(pt)) {
                hitLayer = ly;
                break;
              }
            }
          }

          if (hitLayer) {
            if (!s.selectedLayerNames) s.selectedLayerNames = [];
            if (s.layoutMultiSelect || e.shiftKey) {
              if (s.selectedLayerNames.includes(hitLayer.name)) {
                if (s.selectedLayerNames.length > 1 && !hitItem) {
                  s.selectedLayerNames = s.selectedLayerNames.filter(n => n !== hitLayer!.name);
                }
              } else {
                s.selectedLayerNames.push(hitLayer.name);
              }
            } else {
              if (!s.selectedLayerNames.includes(hitLayer.name) || s.selectedLayerNames.length <= 1) {
                s.selectedLayerNames = [hitLayer.name];
              }
            }
            hitLayer.activate();
            s.activeLayerName = hitLayer.name;

            isDraggingActiveGroup = true;
            didPushDragGroupHistory = false;

            if (hitItem) {
              let target = hitItem;
              let gl: paper.Item | null = hitItem;
              while (gl && !gl.data?.isGrainline && !gl.data?.isStamp && gl.parent && gl.parent.className !== 'Layer') {
                gl = gl.parent;
              }
              if (gl && gl.data?.isGrainline) {
                target = gl;
                Engine.setActiveGrainlineItem(gl as paper.Group);
                if (target.data.grainlineArrows) {
                  Engine.settings.grainlineArrows = target.data.grainlineArrows;
                }
                Engine.clearPathHandles();
              } else if (gl && gl.data?.isStamp) {
                target = gl;
                Engine.setActiveStampItem(gl);
                Engine.clearPathHandles();
              } else {
                while (target.parent && target.parent.className !== 'Layer') {
                  target = target.parent;
                }
                if (target.className === 'Path') {
                  Engine.updatePathHandles(target as paper.Path);
                } else {
                  Engine.clearPathHandles();
                }
              }

              if (e.shiftKey) {
                target.selected = !target.selected;
              } else if (!target.selected) {
                Engine.paperScope.project.deselectAll();
                target.selected = true;
              }
            } else {
              Engine.paperScope.project.deselectAll();
              Engine.clearPathHandles();
              Engine.setActiveGrainlineItem(null);
              Engine.setActiveStampItem(null);
              Engine.setActiveSeamAllowancePath(null, -1);
            }

            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
          } else {
            // Clicked empty canvas: deselect and pan canvas
            isDraggingCanvas = true;
            Engine.paperScope.project.deselectAll();
            Engine.clearPathHandles();
            Engine.setActiveGrainlineItem(null);
            Engine.setActiveStampItem(null);
            Engine.setActiveSeamAllowancePath(null, -1);
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
          }
        }
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) {
      if (!Engine.paperScope) return;
      const pt = viewToProject(e.clientX, e.clientY);
      const s = Engine.settings;

      if (s.activeTool === "trace") {
        updateMagnifier(e);
        if (Engine.activeTracePath && Engine.activeTracePath.lastSegment) {
          if (!tracePreviewLine) {
            tracePreviewLine = new Engine.paperScope.Path.Line(Engine.activeTracePath.lastSegment.point, pt);
            tracePreviewLine.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
            tracePreviewLine.dashArray = [4, 4];
            tracePreviewLine.strokeWidth = 1;
            tracePreviewLine.strokeScaling = false;
          } else {
            tracePreviewLine.firstSegment.point = Engine.activeTracePath.lastSegment.point;
            tracePreviewLine.lastSegment.point = pt;
          }
          deps.renderDrawings();
          updateMagnifier(e);
          return;
        }
      } else {
        hideMagnifier();
      }

      if (s.activeTool === "grainline" && grainlineStart) {
        if (!grainlinePreview) {
          grainlinePreview = new Engine.paperScope.Path.Line(grainlineStart, pt);
          grainlinePreview.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
          grainlinePreview.dashArray = [4, 4];
          grainlinePreview.strokeWidth = 1;
          grainlinePreview.strokeScaling = false;
        } else {
          grainlinePreview.firstSegment.point = grainlineStart;
          grainlinePreview.lastSegment.point = pt;
        }
        deps.renderDrawings();
        return;
      }

      return;
    }
    pointers.set(e.pointerId, e);

    if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const dist = getPinchDist(pts[0], pts[1]);
      const center = getPinchCenter(pts[0], pts[1]);

      let newZoom = initialZoom * (dist / initialPinchDist);
      newZoom = Math.max(0.1, Math.min(newZoom, 10));

      const rect = wrapper.getBoundingClientRect();
      const halfW = rect.width / 2;
      const halfH = rect.height / 2;
      const initCx = (initialPinchCenter.x - rect.left) - halfW;
      const initCy = (initialPinchCenter.y - rect.top) - halfH;
      const cx = (center.x - rect.left) - halfW;
      const cy = (center.y - rect.top) - halfH;

      const scaleRatio = newZoom / initialZoom;
      const newPanX = cx - (initCx - initialPan.x) * scaleRatio;
      const newPanY = cy - (initCy - initialPan.y) * scaleRatio;

      Engine.settings.zoom = newZoom;
      Engine.settings.panX = newPanX;
      Engine.settings.panY = newPanY;

      deps.updateTransform();
      return;
    }

    if (pointers.size === 1) {
      if (isDraggingCanvas) {
        Engine.settings.panX += e.movementX;
        Engine.settings.panY += e.movementY;
        deps.updateTransform();
        return;
      }

      if (isDraggingActiveGroup) {
        if (e.buttons > 0 && (e.movementX !== 0 || e.movementY !== 0)) {
          const targetLayers = Engine.getSelectedLayers();
          if (targetLayers.length > 0) {
            if (!didPushDragGroupHistory) {
              Engine.pushHistory();
              didPushDragGroupHistory = true;
            }
            const dx = e.movementX / Engine.settings.zoom;
            const dy = e.movementY / Engine.settings.zoom;
            const deltaPt = new Engine.paperScope!.Point(dx, dy);
            targetLayers.forEach(layer => {
              Engine.translateLayerItems(layer, deltaPt);
            });
            Engine.updatePathHandles();
            Engine.updateLayoutSelectionBoxes();
            deps.renderDrawings();
          }
        }
        return;
      }

      if (!Engine.paperScope) return;
      const pt = viewToProject(e.clientX, e.clientY);
      const s = Engine.settings;

      if (dragHandle) {
        if (dragHandle.handleType === "control1") {
          dragHandle.segment.handleOut = pt.subtract(dragHandle.segment.point);
        } else if (dragHandle.handleType === "control2") {
          dragHandle.segment.handleIn = pt.subtract(dragHandle.segment.point);
        } else if (dragHandle.handleType === "vertex") {
          dragHandle.segment.point = pt;
        }
        Engine.updatePathHandles(dragHandle.path);
        Engine.syncLinkedPaths(dragHandle.path);
        deps.renderDrawings();
        return;
      }

      if (dragCurve) {
        const curve = dragCurve.curve;
        const p1 = curve.segment1.point;
        const p2 = curve.segment2.point;
        const m = p1.add(p2).divide(2);
        const q = pt.multiply(2).subtract(m);
        const c1 = p1.add(q.subtract(p1).multiply(2/3));
        const c2 = p2.add(q.subtract(p2).multiply(2/3));
        curve.segment1.handleOut = c1.subtract(p1);
        curve.segment2.handleIn = c2.subtract(p2);
        Engine.updatePathHandles(dragCurve.path);
        Engine.syncLinkedPaths(dragCurve.path);
        deps.renderDrawings();
        return;
      }

      // Trace line preview & magnifier
      if (s.activeTool === "trace") {
        updateMagnifier(e);
        if (Engine.activeTracePath && Engine.activeTracePath.lastSegment) {
          if (!tracePreviewLine) {
            tracePreviewLine = new Engine.paperScope.Path.Line(Engine.activeTracePath.lastSegment.point, pt);
            tracePreviewLine.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
            tracePreviewLine.dashArray = [4, 4];
            tracePreviewLine.strokeWidth = 1;
            tracePreviewLine.strokeScaling = false;
          } else {
            tracePreviewLine.firstSegment.point = Engine.activeTracePath.lastSegment.point;
            tracePreviewLine.lastSegment.point = pt;
          }
          deps.renderDrawings();
          updateMagnifier(e);
          return;
        }
      } else {
        hideMagnifier();
      }

      // Grainline preview
      if (s.activeTool === "grainline" && grainlineStart) {
        if (!grainlinePreview) {
          grainlinePreview = new Engine.paperScope.Path.Line(grainlineStart, pt);
          grainlinePreview.strokeColor = new Engine.paperScope.Color(Engine.EDIT_ANNOTATION_COLOR);
          grainlinePreview.dashArray = [4, 4];
          grainlinePreview.strokeWidth = 1;
          grainlinePreview.strokeScaling = false;
        } else {
          grainlinePreview.firstSegment.point = grainlineStart;
          grainlinePreview.lastSegment.point = pt;
        }
        deps.renderDrawings();
        return;
      }

      // Slash handle dragging during spread
      if (s.activeTool === "alter" && activeSlashHandle) {
        if (activeSlashHandle === "start" && AlterEngine.alterState.slashEnd) {
          AlterEngine.performSlash(pt, AlterEngine.alterState.slashEnd);
        } else if (activeSlashHandle === "end" && AlterEngine.alterState.slashStart) {
          AlterEngine.performSlash(AlterEngine.alterState.slashStart, pt);
        }
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // Slash preview
      if (s.activeTool === "alter" && isDraggingSlash && alterSlashStart) {
        if (!alterSlashPreview) {
          alterSlashPreview = new Engine.paperScope.Path.Line(alterSlashStart, pt);
          alterSlashPreview.strokeColor = new Engine.paperScope.Color("#ef4444");
          alterSlashPreview.dashArray = [3, 3];
          alterSlashPreview.strokeWidth = 1;
          alterSlashPreview.strokeScaling = false;
        } else {
          alterSlashPreview.firstSegment.point = alterSlashStart;
          alterSlashPreview.lastSegment.point = pt;
        }

        const delta = pt.subtract(alterSlashStart);
        let deg = delta.angle;
        if (deg < 0) deg += 360;
        const roundedDeg = Math.round(deg * 10) / 10;
        const mid = alterSlashStart.add(pt).divide(2);

        if (!alterSlashAngleLabel) {
          alterSlashAngleLabel = new Engine.paperScope.PointText({
            point: mid.add(new Engine.paperScope.Point(6 / s.zoom, -6 / s.zoom)),
            content: `${roundedDeg}°`,
            fillColor: new Engine.paperScope.Color("#ef4444"),
            fontSize: 11 / s.zoom,
            fontFamily: "Inter, sans-serif",
            fontWeight: "bold",
          });
        } else {
          alterSlashAngleLabel.point = mid.add(new Engine.paperScope.Point(6 / s.zoom, -6 / s.zoom));
          alterSlashAngleLabel.content = `${roundedDeg}°`;
          alterSlashAngleLabel.fontSize = 11 / s.zoom;
        }

        deps.renderDrawings();
        return;
      }

      // Bust waist handle dragging
      if (s.activeTool === "alter" && activeWaistHandle) {
        let targetPt = pt;
        if (e.shiftKey) {
          const origin = activeWaistHandle === "start" ? AlterEngine.alterState.waistCutEnd : AlterEngine.alterState.waistCutStart;
          if (origin) targetPt = snapAnglePoint(origin, pt, 45);
        }
        if (activeWaistHandle === "start" && AlterEngine.alterState.waistCutEnd) {
          AlterEngine.performWaistCut(targetPt, AlterEngine.alterState.waistCutEnd);
        } else if (activeWaistHandle === "end" && AlterEngine.alterState.waistCutStart) {
          AlterEngine.performWaistCut(AlterEngine.alterState.waistCutStart, targetPt);
        }
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // Bust template landmark handle dragging
      if (s.activeTool === "alter" && activeBustHandle) {
        AlterEngine.updateBustHandle(activeBustHandle, pt);
        deps.renderDrawings();
        return;
      }

      // Bust waist cut dragging
      if (s.activeTool === "alter" && isDraggingWaistCut && bustWaistStart) {
        let endPt = pt;
        if (e.shiftKey) {
          endPt = snapAnglePoint(bustWaistStart, pt, 45);
        }
        AlterEngine.drawWaistCutHelpers(bustWaistStart, endPt);
        deps.renderDrawings();
        return;
      }

      if (s.activeTool === "select" && isDrawingSelection && selectionPath) {
        if (s.selectTool === "lasso") {
          selectionPath.add(pt);
        } else if (s.selectTool === "box") {
          const first = selectionPath.firstSegment.point;
          selectionPath.segments = [
            new Engine.paperScope.Segment(first),
            new Engine.paperScope.Segment(new Engine.paperScope.Point(pt.x, first.y)),
            new Engine.paperScope.Segment(pt),
            new Engine.paperScope.Segment(new Engine.paperScope.Point(first.x, pt.y))
          ];
        }
      } else if (s.activeTool === "select" && s.selectTool === "pointer") {
        const targetLayers = Engine.getSelectedLayers();
        const activeSelectedItems = Engine.paperScope.project.selectedItems.filter(
          item => targetLayers.includes(item.layer) && item.name !== 'fabricBoundary' && !item.data?.isHelper
        );
        if (e.buttons > 0 && activeSelectedItems.length > 0) {
          isDraggingItems = true;
          const dx = e.movementX / s.zoom;
          const dy = e.movementY / s.zoom;
          
          const topLevelItems = new Set<paper.Item>();
          activeSelectedItems.forEach(item => {
            let topSelected = item;
            let current = item.parent;
            while (current && !targetLayers.includes(current as paper.Layer) && current.className !== 'Layer') {
              if (current.selected) {
                topSelected = current;
              }
              current = current.parent;
            }
            topLevelItems.add(topSelected);
          });
          
          topLevelItems.forEach(item => {
            item.position = item.position.add(new Engine.paperScope!.Point(dx, dy));
          });
          Engine.updatePathHandles();
          deps.renderDrawings();
        }
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const pt = viewToProject(e.clientX, e.clientY);
    const s = Engine.settings;

    if (dragHandle || dragCurve) {
      if (dragHandle) Engine.syncLinkedPaths(dragHandle.path);
      if (dragCurve) Engine.syncLinkedPaths(dragCurve.path);
      dragHandle = null;
      dragCurve = null;
      Engine.saveSettings();
      deps.renderDrawings();
    }

    if (isDraggingItems) {
      isDraggingItems = false;
      Engine.saveSettings();
    }

    if (isDraggingActiveGroup) {
      isDraggingActiveGroup = false;
      if (didPushDragGroupHistory) {
        Engine.saveSettings();
      }
    }

    // Grainline touchscreen / mouse drag-to-draw completion
    if (s.activeTool === "grainline" && isDraggingGrainline && grainlineStart) {
      if (pt.getDistance(grainlineStart) > 20 / s.zoom) {
        commitGrainline(grainlineStart, pt);
        if (grainlinePreview) {
          grainlinePreview.remove();
          grainlinePreview = null;
        }
        grainlineStart = null;
        isDraggingGrainline = false;
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
      } else {
        // Tapped / clicked single spot: leave grainlineStart active so preview follows cursor
        isDraggingGrainline = false;
      }
    }

    // Slash drag completion
    if (s.activeTool === "alter" && isDraggingSlash && alterSlashStart) {
      if (alterSlashPreview) {
        alterSlashPreview.remove();
        alterSlashPreview = null;
      }
      if (alterSlashAngleLabel) {
        alterSlashAngleLabel.remove();
        alterSlashAngleLabel = null;
      }
      if (pt.getDistance(alterSlashStart) > 10 / s.zoom) {
        AlterEngine.performSlash(alterSlashStart, pt);
      }
      alterSlashStart = null;
      isDraggingSlash = false;
      activeSlashHandle = null;
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
    }

    if (activeSlashHandle) {
      activeSlashHandle = null;
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
    }

    // Bust waist drag completion
    if (s.activeTool === "alter" && isDraggingWaistCut && bustWaistStart) {
      let endPt = pt;
      if (e.shiftKey) {
        endPt = snapAnglePoint(bustWaistStart, pt, 45);
      }
      if (endPt.getDistance(bustWaistStart) > 10 / s.zoom) {
        AlterEngine.performWaistCut(bustWaistStart, endPt);
      }
      bustWaistStart = null;
      isDraggingWaistCut = false;
      activeWaistHandle = null;
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
    }

    if (activeWaistHandle) {
      activeWaistHandle = null;
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
    }

    if (activeBustHandle) {
      activeBustHandle = null;
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
    }

    pointers.delete(e.pointerId);
    wrapper.releasePointerCapture(e.pointerId);
    
    if (pointers.size === 0) {
      isDraggingCanvas = false;
      isDraggingActiveGroup = false;
      
      if (isDrawingSelection && selectionPath) {
        selectionPath.closed = true;
        const activeLayer = Engine.getActiveLayer();
        const items = Engine.paperScope!.project.getItems({
          match: (item: paper.Item) => {
            if (item === selectionPath) return false;
            if (Engine.isLayerLocked(item.layer)) return false;
            if (activeLayer && item.layer !== activeLayer) return false;
            if (item instanceof paper.Path) {
              return selectionPath!.intersects(item) || selectionPath!.contains(item.bounds.center);
            }
            return false;
          }
        });
        
        items.forEach(i => i.selected = true);
        selectionPath.remove();
        selectionPath = null;
        isDrawingSelection = false;
        deps.renderDrawings();
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.key === "Backspace" || e.key === "Delete") {
      Engine.deleteSelected();
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
      e.preventDefault();
      Engine.copySelection();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) {
      e.preventDefault();
      Engine.pasteClipboard();
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
      e.preventDefault();
      Engine.duplicateSelection();
      deps.renderDrawings();
      if (deps.refreshUI) deps.refreshUI();
      return;
    }

    if (e.key === "Enter" || e.key === "Escape") {
      hideMagnifier();
      if (Engine.activeTracePath) {
        if (tracePreviewLine) { tracePreviewLine.remove(); tracePreviewLine = null; }
        if (e.key === "Enter") {
          Engine.finishActiveTrace();
        } else {
          Engine.cancelActiveTrace();
        }
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
      }
      if (grainlineStart) {
        if (grainlinePreview) { grainlinePreview.remove(); grainlinePreview = null; }
        grainlineStart = null;
        deps.renderDrawings();
      }
      if (Engine.settings.activeTool === "mirror" || Engine.settings.activeTool === "duplicate") {
        Engine.settings.activeTool = "select";
        if (deps.refreshUI) deps.refreshUI();
      }
      if (Engine.settings.activeTool === "alter") {
        if (alterSlashPreview) { alterSlashPreview.remove(); alterSlashPreview = null; }
        if (alterSlashAngleLabel) { alterSlashAngleLabel.remove(); alterSlashAngleLabel = null; }
        alterSlashStart = null;
        isDraggingSlash = false;
        bustWaistStart = null;
        isDraggingWaistCut = false;
        activeWaistHandle = null;
        activeBustHandle = null;
        AlterEngine.cancelAlteration();
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
      }
    }

    if (!e.ctrlKey && !e.metaKey && (e.key === "d" || e.key === "D")) {
      Engine.settings.activeTool = Engine.settings.activeTool === "duplicate" ? "select" : "duplicate";
      if (deps.refreshUI) deps.refreshUI();
      return;
    }

    if (!e.ctrlKey && !e.metaKey && (e.key === "m" || e.key === "M")) {
      if (Engine.settings.activeTool === "duplicate" && (Engine.settings.duplicateMode === "unfold" || Engine.settings.duplicateMode === "mirror_line")) {
        Engine.settings.activeTool = "select";
      } else {
        Engine.settings.activeTool = "duplicate";
        Engine.settings.duplicateMode = "unfold";
      }
      if (deps.refreshUI) deps.refreshUI();
      return;
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const zoomFactor = Math.pow(1.01, -e.deltaY);
      let newZoom = Engine.settings.zoom * zoomFactor;
      newZoom = Math.max(0.1, Math.min(newZoom, 10));

      const rect = wrapper.getBoundingClientRect();
      const cx = (e.clientX - rect.left) - rect.width / 2;
      const cy = (e.clientY - rect.top) - rect.height / 2;

      const scaleRatio = newZoom / Engine.settings.zoom;
      Engine.settings.panX = cx - (cx - Engine.settings.panX) * scaleRatio;
      Engine.settings.panY = cy - (cy - Engine.settings.panY) * scaleRatio;
      Engine.settings.zoom = newZoom;
    } else {
      Engine.settings.panX -= e.deltaX;
      Engine.settings.panY -= e.deltaY;
    }
    
    deps.updateTransform();
  };

  wrapper.addEventListener("pointerdown", onPointerDown);
  wrapper.addEventListener("pointermove", onPointerMove);
  wrapper.addEventListener("pointerup", onPointerUp);
  wrapper.addEventListener("pointercancel", onPointerUp);
  wrapper.addEventListener("pointerleave", hideMagnifier);
  wrapper.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);

  return () => {
    hideMagnifier();
    wrapper.removeEventListener("pointerdown", onPointerDown);
    wrapper.removeEventListener("pointermove", onPointerMove);
    wrapper.removeEventListener("pointerup", onPointerUp);
    wrapper.removeEventListener("pointercancel", onPointerUp);
    wrapper.removeEventListener("pointerleave", hideMagnifier);
    wrapper.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKeyDown);
  };
}
