import { Point, transformPoint, type Matrix3x3, mmul, matTranslate, matScale, matRotate } from "@/lib/canvas-utils";
import * as Engine from "@/views/edit/engine";
import paper from "paper";

export function setupEditGestures(
  wrapper: HTMLElement,
  deps: {
    updateTransform: () => void;
    renderDrawings: () => void;
    refreshUI?: () => void;
  }
) {
  const pointers = new Map<number, PointerEvent>();
  let isDraggingCanvas = false;
  let initialZoom = 1;
  let initialPan = { x: 0, y: 0 };
  let initialPinchDist = 0;
  let initialPinchCenter = { x: 0, y: 0 };

  const getPinchCenter = (p1: PointerEvent, p2: PointerEvent) => ({
    x: (p1.clientX + p2.clientX) / 2,
    y: (p1.clientY + p2.clientY) / 2
  });
  const getPinchDist = (p1: PointerEvent, p2: PointerEvent) =>
    Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);

  const viewToProject = (x: number, y: number) => {
    if (!Engine.paperScope) return new paper.Point(0, 0);
    const rect = wrapper.getBoundingClientRect();
    return Engine.paperScope.view.viewToProject(new paper.Point(x - rect.left, y - rect.top));
  };

  let selectionPath: paper.Path | null = null;
  let isDrawingSelection = false;
  let tracePreviewLine: paper.Path.Line | null = null;
  let grainlineStart: paper.Point | null = null;
  let grainlinePreview: paper.Path.Line | null = null;
  let isDraggingGrainline = false;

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

      // --- 1. PEN / TRACE TOOL ---
      if (s.activeTool === "trace") {
        if (!Engine.activeTracePath) {
          Engine.pushHistory();
          const newPath = new Engine.paperScope.Path();
          newPath.strokeColor = new Engine.paperScope.Color('black');
          newPath.strokeWidth = 2;
          newPath.strokeScaling = false;
          newPath.add(pt);
          Engine.setActiveTracePath(newPath);
          s.currentTracePoints = [{ x: pt.x, y: pt.y }];
        } else {
          // Check if clicking near the starting segment to close loop
          if (Engine.activeTracePath.segments.length > 2 && pt.getDistance(Engine.activeTracePath.firstSegment.point) < 20 / s.zoom) {
            Engine.activeTracePath.closed = true;
            Engine.finishActiveTrace();
            if (tracePreviewLine) { tracePreviewLine.remove(); tracePreviewLine = null; }
            s.activeTool = "select";
          } else {
            Engine.activeTracePath.add(pt);
            s.currentTracePoints.push({ x: pt.x, y: pt.y });
            Engine.pushHistory();
          }
        }
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 2. NOTCH TOOL ---
      if (s.activeTool === "notch") {
        const paths = Engine.paperScope.project.getItems({
          match: (item: paper.Item) => item.className === 'Path' && item.name !== 'fabricBoundary' && !item.data?.isNotch
        }) as paper.Path[];

        let closestPath: paper.Path | null = null;
        let closestLoc: paper.CurveLocation | null = null;
        let minDist = Infinity;

        for (const p of paths) {
          const loc = p.getNearestLocation(pt);
          if (loc && loc.distance < minDist) {
            minDist = loc.distance;
            closestPath = p;
            closestLoc = loc;
          }
        }

        if (closestPath && closestLoc && minDist < 25 / s.zoom) {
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
            tick.strokeColor = new Engine.paperScope.Color('black');
            tick.strokeWidth = 2;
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
          
          if (closestPath.parent && closestPath.parent.className === 'Group' && closestPath.parent.name !== 'Background') {
            closestPath.parent.addChild(notchGroup);
          }
          deps.renderDrawings();
        }
        return;
      }

      // --- 3. GRAINLINE TOOL ---
      if (s.activeTool === "grainline") {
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
          fillColor: new Engine.paperScope.Color('black'),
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
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 5. STAMP TOOL ---
      if (s.activeTool === "stamp") {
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
            p.strokeColor = new Engine.paperScope.Color('black');
            p.strokeWidth = 2;
            p.strokeScaling = false;
            stampGroup.addChild(p);
          });
        } else {
          const iconContent = s.currentStampIcon === "svg-custom" ? "bookmark" : s.currentStampIcon;
          const txt = new Engine.paperScope.PointText({
            point: pt,
            content: iconContent,
            fillColor: new Engine.paperScope.Color('black'),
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
        deps.renderDrawings();
        if (deps.refreshUI) deps.refreshUI();
        return;
      }

      // --- 6. SEAM ALLOWANCE TOOL ---
      if (s.activeTool === "seam_allowance") {
        let targetPath: paper.Path | null = null;
        let clickedCurveIdx: number = -1;

        const hit = Engine.paperScope.project.hitTest(pt, { stroke: true, fill: true, tolerance: 20 });
        if (hit && hit.item && hit.item.name !== 'fabricBoundary' && !hit.item.data?.isGrainline && !hit.item.data?.isNotch) {
          if (hit.item.className === 'Path') {
            targetPath = hit.item as paper.Path;
          } else if (hit.item.className === 'CompoundPath' && (hit.item as paper.CompoundPath).children.length > 0) {
            targetPath = (hit.item as paper.CompoundPath).children[0] as paper.Path;
          }
          if (hit.location) {
            clickedCurveIdx = hit.location.index;
          }
        }

        if (!targetPath) {
          const paths = Engine.paperScope.project.getItems({
            match: (item: paper.Item) => item.className === 'Path' && item.name !== 'fabricBoundary' && !item.data?.isGrainline && !item.data?.isNotch
          }) as paper.Path[];
          let minDist = Infinity;
          for (const p of paths) {
            const localCheckPt = p.parent ? p.parent.globalToLocal(pt) : pt;
            const loc = p.getNearestLocation(localCheckPt);
            if (loc && loc.distance < minDist) {
              minDist = loc.distance;
              targetPath = p;
              clickedCurveIdx = loc.index;
            }
          }
          if (minDist > 50 / s.zoom) {
            targetPath = null;
            clickedCurveIdx = -1;
          }
        }

        if (targetPath) {
          // If user clicked an existing seam allowance path, get its source path
          let actualPath = targetPath;
          if (targetPath.data?.isSeamAllowance && targetPath.data?.sourcePathId) {
            const src = Engine.paperScope.project.getItem({
              match: (i: paper.Item) => i.id === targetPath.data.sourcePathId
            });
            if (src && src.className === 'Path') {
              actualPath = src as paper.Path;
            }
          }

          const hasExistingSA = !!(actualPath.data?.seamAllowancePathId || actualPath.data?.segmentOverrides);
          if (hasExistingSA) {
            // Already has a seam allowance: clicking a segment selects that segment for editing
            Engine.setActiveSeamAllowancePath(actualPath, clickedCurveIdx);
            Engine.paperScope.project.deselectAll();
            actualPath.selected = true;
            if (actualPath.curves[clickedCurveIdx]) {
              actualPath.curves[clickedCurveIdx].selected = true;
            }
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
          } else {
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

      // --- 7. SELECT TOOL ---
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
          // Pointer select
          const hit = Engine.paperScope.project.hitTest(pt, { fill: true, stroke: true, segments: true, tolerance: 8 });
          if (hit && hit.item) {
            Engine.pushHistory();
            let target = hit.item;
            if (target.name === 'fabricBoundary') return;
            
            let gl: paper.Item | null = hit.item;
            while (gl && !gl.data?.isGrainline && !gl.data?.isStamp && gl.parent && gl.parent.className !== 'Layer') {
              gl = gl.parent;
            }
            if (gl && gl.data?.isGrainline) {
              target = gl;
              Engine.setActiveGrainlineItem(gl as paper.Group);
              if (target.data.grainlineArrows) {
                Engine.settings.grainlineArrows = target.data.grainlineArrows;
              }
            } else if (gl && gl.data?.isStamp) {
              target = gl;
              Engine.setActiveStampItem(gl);
            } else {
              while (target.parent && target.parent.className !== 'Layer') {
                target = target.parent;
              }
            }

            if (e.shiftKey) {
              target.selected = !target.selected;
            } else {
              Engine.paperScope.project.deselectAll();
              target.selected = true;
            }
            deps.renderDrawings();
            if (deps.refreshUI) deps.refreshUI();
          } else {
            Engine.paperScope.project.deselectAll();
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

      if (s.activeTool === "grainline" && grainlineStart) {
        if (!grainlinePreview) {
          grainlinePreview = new Engine.paperScope.Path.Line(grainlineStart, pt);
          grainlinePreview.strokeColor = new Engine.paperScope.Color('#2563eb');
          grainlinePreview.dashArray = [4, 4];
          grainlinePreview.strokeWidth = 2;
          grainlinePreview.strokeScaling = false;
        } else {
          grainlinePreview.firstSegment.point = grainlineStart;
          grainlinePreview.lastSegment.point = pt;
        }
        deps.renderDrawings();
        return;
      }

      if (s.activeTool === "trace" && Engine.activeTracePath && Engine.activeTracePath.lastSegment) {
        if (!tracePreviewLine) {
          tracePreviewLine = new Engine.paperScope.Path.Line(Engine.activeTracePath.lastSegment.point, pt);
          tracePreviewLine.strokeColor = new Engine.paperScope.Color('#2563eb');
          tracePreviewLine.dashArray = [4, 4];
          tracePreviewLine.strokeWidth = 1.5;
          tracePreviewLine.strokeScaling = false;
        } else {
          tracePreviewLine.firstSegment.point = Engine.activeTracePath.lastSegment.point;
          tracePreviewLine.lastSegment.point = pt;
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
      const dx = center.x - initialPinchCenter.x;
      const dy = center.y - initialPinchCenter.y;

      const scaleRatio = newZoom / initialZoom;
      const newPanX = center.x - (center.x - initialPan.x) * scaleRatio + dx;
      const newPanY = center.y - (center.y - initialPan.y) * scaleRatio + dy;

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

      if (!Engine.paperScope) return;
      const pt = viewToProject(e.clientX, e.clientY);
      const s = Engine.settings;

      // Trace line preview
      if (s.activeTool === "trace" && Engine.activeTracePath && Engine.activeTracePath.lastSegment) {
        if (!tracePreviewLine) {
          tracePreviewLine = new Engine.paperScope.Path.Line(Engine.activeTracePath.lastSegment.point, pt);
          tracePreviewLine.strokeColor = new Engine.paperScope.Color('#2563eb');
          tracePreviewLine.dashArray = [4, 4];
          tracePreviewLine.strokeWidth = 1.5;
          tracePreviewLine.strokeScaling = false;
        } else {
          tracePreviewLine.firstSegment.point = Engine.activeTracePath.lastSegment.point;
          tracePreviewLine.lastSegment.point = pt;
        }
        deps.renderDrawings();
        return;
      }

      // Grainline preview
      if (s.activeTool === "grainline" && grainlineStart) {
        if (!grainlinePreview) {
          grainlinePreview = new Engine.paperScope.Path.Line(grainlineStart, pt);
          grainlinePreview.strokeColor = new Engine.paperScope.Color('#2563eb');
          grainlinePreview.dashArray = [4, 4];
          grainlinePreview.strokeWidth = 2;
          grainlinePreview.strokeScaling = false;
        } else {
          grainlinePreview.firstSegment.point = grainlineStart;
          grainlinePreview.lastSegment.point = pt;
        }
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
        if (e.buttons > 0 && Engine.paperScope.project.selectedItems.length > 0) {
          const dx = e.movementX / s.zoom;
          const dy = e.movementY / s.zoom;
          
          const topLevelItems = new Set<paper.Item>();
          Engine.paperScope.project.selectedItems.forEach(item => {
            let topSelected = item;
            let current = item.parent;
            while (current && current.className !== 'Layer') {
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
          
          deps.renderDrawings();
        }
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const pt = viewToProject(e.clientX, e.clientY);
    const s = Engine.settings;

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

    pointers.delete(e.pointerId);
    wrapper.releasePointerCapture(e.pointerId);
    
    if (pointers.size === 0) {
      isDraggingCanvas = false;
      
      if (isDrawingSelection && selectionPath) {
        selectionPath.closed = true;
        const items = Engine.paperScope!.project.getItems({
          match: (item: paper.Item) => {
            if (item === selectionPath) return false;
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
    if (e.key === "Enter" || e.key === "Escape") {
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
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const zoomFactor = Math.pow(1.01, -e.deltaY);
      let newZoom = Engine.settings.zoom * zoomFactor;
      newZoom = Math.max(0.1, Math.min(newZoom, 10));

      const rect = wrapper.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      const scaleRatio = newZoom / Engine.settings.zoom;
      Engine.settings.panX = cursorX - (cursorX - Engine.settings.panX) * scaleRatio;
      Engine.settings.panY = cursorY - (cursorY - Engine.settings.panY) * scaleRatio;
      Engine.settings.zoom = newZoom;
    } else {
      Engine.settings.panX -= e.deltaX;
      Engine.settings.panY -= e.deltaY;
    }
    
    if (Engine.paperScope) {
      Engine.paperScope.view.zoom = Engine.settings.zoom;
      Engine.paperScope.view.center = new Engine.paperScope.Point(
        (wrapper.clientWidth / 2 - Engine.settings.panX) / Engine.settings.zoom,
        (wrapper.clientHeight / 2 - Engine.settings.panY) / Engine.settings.zoom
      );
    }
    deps.updateTransform();
  };

  wrapper.addEventListener("pointerdown", onPointerDown);
  wrapper.addEventListener("pointermove", onPointerMove);
  wrapper.addEventListener("pointerup", onPointerUp);
  wrapper.addEventListener("pointercancel", onPointerUp);
  wrapper.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);

  return () => {
    wrapper.removeEventListener("pointerdown", onPointerDown);
    wrapper.removeEventListener("pointermove", onPointerMove);
    wrapper.removeEventListener("pointerup", onPointerUp);
    wrapper.removeEventListener("pointercancel", onPointerUp);
    wrapper.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKeyDown);
  };
}
