import paper from "paper";
import * as Engine from "@/views/edit/engine";
import { BustPatternType, BustTemplate, ReconnectMethod, SpreadDirection, SpreadUnit } from "./types";
import { alterState, clearHelpers, getHelperGroup } from "./state";
import { detectBodiceOrientation, joinBoundaryPaths, parseLengthToPx, renderOriginalGhost } from "./utils";



export function performWaistCut(p1: paper.Point, p2: paper.Point, drawHelpers = false) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;

  alterState.waistCutStart = p1.clone();
  alterState.waistCutEnd = p2.clone();
  if (alterState.bustTemplate) {
    alterState.bustTemplate.waistSlashStart = p1.clone();
    alterState.bustTemplate.waistSlashEnd = p2.clone();
  }

  const vLine = p2.subtract(p1);
  if (vLine.length < 1e-4) return;

  const extendedLine = new scope.Path.Line(
    p1.subtract(vLine.normalize(10000)),
    p2.add(vLine.normalize(10000))
  );

  let normal = new paper.Point(vLine.y, -vLine.x).normalize();
  if (normal.y < 0) normal = normal.multiply(-1);

  const origLayer = alterState.originalLayerName
    ? Engine.paperScope.project.layers.find((l) => l.name === alterState.originalLayerName)
    : null;
  const alteredLayer = alterState.alteredLayerName
    ? Engine.paperScope.project.layers.find((l) => l.name === alterState.alteredLayerName)
    : null;

  if (origLayer && alteredLayer) {
    alteredLayer.removeChildren();
    for (const item of origLayer.children) {
      if (!item.data?.isHelper && item.name !== "fabricBoundary") {
        const cloned = item.clone({ insert: false, deep: true });
        alteredLayer.addChild(cloned);
      }
    }
    joinBoundaryPaths(alteredLayer);
  }

  const layer = alteredLayer || Engine.paperScope.project.activeLayer;

  const pathsToProcess: paper.Path[] = [];
  const rawItems = layer.getItems({
    match: (i: paper.Item) =>
      !i.data?.isHelper &&
      i.name !== "fabricBoundary" &&
      i.className !== "Layer" &&
      (i.className === "Path" || i.className === "Shape" || i.className === "CompoundPath"),
  });

  for (const item of rawItems) {
    if (item.className === "Shape") {
      const converted = (item as paper.Shape).toPath(false);
      item.remove();
      layer.addChild(converted);
      pathsToProcess.push(converted);
    } else if (item.className === "CompoundPath") {
      const children = [...(item as paper.CompoundPath).children];
      item.remove();
      for (const ch of children) {
        if (ch.className === "Path") {
          layer.addChild(ch);
          pathsToProcess.push(ch as paper.Path);
        }
      }
    } else if (item.className === "Path") {
      pathsToProcess.push(item as paper.Path);
    }
  }

  const upperItems: paper.Item[] = [];
  const lowerItems: paper.Item[] = [];

  const isLower = (center: paper.Point) => {
    return center.subtract(p1).dot(normal) > 0;
  };

  for (const path of pathsToProcess) {
    let intersections = path.getIntersections(extendedLine);
    if (intersections.length === 0) {
      if (isLower(path.bounds.center)) lowerItems.push(path);
      else upperItems.push(path);
      continue;
    }

    if (path.closed) {
      const distinctIx: paper.CurveLocation[] = [];
      for (const ix of intersections) {
        if (!distinctIx.some((d) => d.point.getDistance(ix.point) < 1)) {
          distinctIx.push(ix);
        }
      }

      if (distinctIx.length >= 2) {
        const pt2 = distinctIx[1].point.clone();

        path.splitAt(distinctIx[0].offset);

        const loc2OnOpen = path.getNearestLocation(pt2);
        let part2: paper.Path | null = null;
        if (loc2OnOpen && loc2OnOpen.offset > 0.01 && loc2OnOpen.offset < path.length - 0.01) {
          part2 = path.splitAt(loc2OnOpen.offset);
        }

        const pieces = [path, part2].filter((p): p is paper.Path => Boolean(p));
        for (const piece of pieces) {
          if (isLower(piece.bounds.center)) {
            lowerItems.push(piece);
          } else {
            upperItems.push(piece);
          }
        }
        continue;
      } else {
        path.splitAt(intersections[0].offset);
        intersections = path.getIntersections(extendedLine);
      }
    }

    intersections.sort((a, b) => b.offset - a.offset);
    let remaining: paper.Path = path;
    const splitPairs: Array<{ p1: paper.Path; p2: paper.Path }> = [];

    for (const ix of intersections) {
      const split = remaining.splitAt(ix.offset);
      if (split) {
        splitPairs.push({ p1: remaining, p2: split });
      }
    }

    const pieces = [remaining, ...splitPairs.map((s) => s.p2)];
    for (const piece of pieces) {
      if (isLower(piece.bounds.center)) {
        lowerItems.push(piece);
      } else {
        upperItems.push(piece);
      }
    }
  }

  extendedLine.remove();

  for (const item of lowerItems) {
    item.opacity = 0.35;
    if (item instanceof scope.Path) {
      item.dashArray = [4, 4];
    }
  }

  alterState.upperSectionItems = upperItems;
  alterState.lowerSectionItems = lowerItems;

  if (drawHelpers) {
    drawWaistCutHelpers(p1, p2);
  }
}


export function refreshBustWorkflow() {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;
  const baseT = alterState.baseBustTemplate;
  const wCenter = baseT ? (baseT.waistCenter || baseT.waistSlashStart) : (t.waistCenter || t.waistSlashStart);
  const wSide = baseT ? (baseT.waistSide || baseT.waistSlashEnd) : (t.waistSide || t.waistSlashEnd);
  const armscye = baseT ? (baseT.armscyeSide || baseT.armholePoint1) : (t.armscyeSide || t.armholePoint1);

  performWaistCut(wCenter, wSide, false);
  insertLandmarkNodesIntoPath();

  if (!alterState.baseBustTemplate) {
    alterState.baseBustTemplate = {
      apex: t.apex.clone(),
      waistPoint: t.waistPoint.clone(),
      armscyeSide: armscye.clone(),
      armholePoint1: armscye.clone(),
      shoulderPoint: t.shoulderPoint.clone(),
      neckPoint: t.neckPoint.clone(),
      armholePoint4: t.armholePoint4.clone(),
      armholePoint5: t.armholePoint5.clone(),
      waistSide: wSide.clone(),
      waistCenter: wCenter.clone(),
      waistSlashStart: wCenter.clone(),
      waistSlashEnd: wSide.clone(),
      sideSeamControl: t.sideSeamControl ? t.sideSeamControl.clone() : armscye.add(wSide).multiply(0.5),
    };
  }

  backupUpperNodes();
  applyBustAdjust(alterState.spreadAmount);
}

export function computeWaistPointFromCf(
  apex: paper.Point,
  cfNeck: paper.Point,
  wCenter: paper.Point,
  wSide: paper.Point
): paper.Point {
  const cfVec = wCenter.subtract(cfNeck);
  const wVec = wSide.subtract(wCenter);
  const denom = cfVec.x * wVec.y - cfVec.y * wVec.x;
  if (Math.abs(denom) > 1e-4) {
    const diff = wCenter.subtract(apex);
    const u = (diff.x * wVec.y - diff.y * wVec.x) / denom;
    return apex.add(cfVec.multiply(u));
  }
  return new Engine.paperScope.Point(apex.x, wCenter.y);
}

export function initBustTemplate() {
  const scope = Engine.paperScope;
  if (!scope || !scope.project) return;

  const alteredLayer = alterState.alteredLayerName
    ? scope.project.layers.find((l) => l.name === alterState.alteredLayerName)
    : null;
  const layer = alteredLayer || scope.project.activeLayer;
  if (!layer) return;

  const mainOutline = joinBoundaryPaths(layer);

  let bounds: paper.Rectangle;
  if (scope.view && scope.view.bounds && scope.view.bounds.width > 50 && scope.view.bounds.height > 50) {
    const vb = scope.view.bounds;
    if (mainOutline && mainOutline.bounds.width > 20 && mainOutline.bounds.height > 20 && vb.intersects(mainOutline.bounds)) {
      const mob = mainOutline.bounds;
      const padX = mob.width * 0.12;
      const padY = mob.height * 0.12;
      bounds = new scope.Rectangle(
        Math.max(vb.left + 15, mob.left - padX),
        Math.max(vb.top + 15, mob.top - padY),
        Math.min(vb.width - 30, mob.width + 2 * padX),
        Math.min(vb.height - 30, mob.height + 2 * padY)
      );
    } else {
      const padX = vb.width * 0.12;
      const padY = vb.height * 0.12;
      bounds = new scope.Rectangle(
        vb.left + padX,
        vb.top + padY,
        vb.width - 2 * padX,
        vb.height - 2 * padY
      );
    }
  } else {
    bounds = mainOutline?.bounds || new scope.Rectangle(100, 100, 600, 500);
  }

  const w = bounds.width;
  const h = bounds.height;
  const waistY = bounds.top + h * 0.85;

  const { isCfOnRight, needsRotate90 } = detectBodiceOrientation(layer, bounds);

  let apex: paper.Point;
  let waistPoint: paper.Point;
  let neckPoint: paper.Point;
  let shoulderPoint: paper.Point;
  let armholePoint4: paper.Point;
  let armholePoint5: paper.Point;
  let armholePoint1: paper.Point;
  let waistCenter: paper.Point;
  let waistSide: paper.Point;
  let sideSeamControl: paper.Point;

  if (isCfOnRight) {
    apex = new scope.Point(bounds.right - w * 0.45, bounds.top + h * 0.55);
    waistPoint = new scope.Point(apex.x, waistY);
    neckPoint = new scope.Point(bounds.right - w * 0.25, bounds.top + h * 0.20);
    shoulderPoint = new scope.Point(bounds.right - w * 0.55, bounds.top + h * 0.05);
    armholePoint5 = new scope.Point(bounds.left + w * 0.06, bounds.top + h * 0.50);
    armholePoint4 = new scope.Point(
      armholePoint5.x + (shoulderPoint.x - armholePoint5.x) * 0.25,
      (armholePoint5.y + shoulderPoint.y) * 0.5
    );
    armholePoint1 = new scope.Point(bounds.left + w * 0.05, bounds.top + h * 0.65);
    waistCenter = new scope.Point(bounds.right + w * 0.05, waistY);
    waistSide = new scope.Point(bounds.left - w * 0.05, waistY);
    sideSeamControl = new scope.Point(bounds.left + w * 0.02, bounds.top + h * 0.75);
  } else {
    apex = new scope.Point(bounds.left + w * 0.45, bounds.top + h * 0.55);
    waistPoint = new scope.Point(apex.x, waistY);
    neckPoint = new scope.Point(bounds.left + w * 0.25, bounds.top + h * 0.20);
    shoulderPoint = new scope.Point(bounds.left + w * 0.55, bounds.top + h * 0.05);
    armholePoint5 = new scope.Point(bounds.right - w * 0.06, bounds.top + h * 0.50);
    armholePoint4 = new scope.Point(
      armholePoint5.x + (shoulderPoint.x - armholePoint5.x) * 0.25,
      (armholePoint5.y + shoulderPoint.y) * 0.5
    );
    armholePoint1 = new scope.Point(bounds.right - w * 0.05, bounds.top + h * 0.65);
    waistCenter = new scope.Point(bounds.left - w * 0.05, waistY);
    waistSide = new scope.Point(bounds.right + w * 0.05, waistY);
    sideSeamControl = new scope.Point(bounds.right - w * 0.02, bounds.top + h * 0.75);
  }

  const initCfNeckY = neckPoint.y + Math.max(16, Math.abs(neckPoint.y - shoulderPoint.y) * 0.35);
  const initCfNeck = new scope.Point(waistCenter.x, initCfNeckY);
  waistPoint = computeWaistPointFromCf(apex, initCfNeck, waistCenter, waistSide);

  if (needsRotate90) {
    const center = bounds.center;
    apex = apex.rotate(90, center);
    waistPoint = waistPoint.rotate(90, center);
    neckPoint = neckPoint.rotate(90, center);
    shoulderPoint = shoulderPoint.rotate(90, center);
    armholePoint4 = armholePoint4.rotate(90, center);
    armholePoint5 = armholePoint5.rotate(90, center);
    armholePoint1 = armholePoint1.rotate(90, center);
    waistCenter = waistCenter.rotate(90, center);
    waistSide = waistSide.rotate(90, center);
    sideSeamControl = sideSeamControl.rotate(90, center);
  }

  const saPx = alterState.bustSeamAllowancePx;
  if (mainOutline && saPx > 0) {
    const offsetEdge = (edgePt: paper.Point) => {
      const loc = mainOutline.getNearestLocation(edgePt);
      if (!loc) return edgePt;
      const testPt1 = loc.point.add(loc.normal);
      const testPt2 = loc.point.subtract(loc.normal);
      const inNorm = testPt1.getDistance(apex) < testPt2.getDistance(apex) ? loc.normal : loc.normal.multiply(-1);
      return loc.point.add(inNorm.multiply(saPx));
    };
    neckPoint = offsetEdge(neckPoint);
    shoulderPoint = offsetEdge(shoulderPoint);
    armholePoint5 = offsetEdge(armholePoint5);
    armholePoint1 = offsetEdge(armholePoint1);
    armholePoint4 = new scope.Point(
      armholePoint5.x + (shoulderPoint.x - armholePoint5.x) * 0.25,
      (armholePoint5.y + shoulderPoint.y) * 0.5
    );
  }

  const armscyeSide = armholePoint1.clone();
  const midSide = armscyeSide.add(waistSide).multiply(0.5);
  if (mainOutline) {
    const loc = mainOutline.getNearestLocation(midSide);
    if (loc && loc.point.getDistance(midSide) < 80) {
      sideSeamControl = loc.point.clone();
    }
  }

  alterState.bustTemplate = {
    apex,
    waistPoint,
    neckPoint,
    shoulderPoint,
    armholePoint4,
    armholePoint5,
    armholePoint1,
    armscyeSide,
    waistSide,
    waistCenter,
    waistSlashStart: waistCenter.clone(),
    waistSlashEnd: waistSide.clone(),
    sideSeamControl,
  };

  alterState.waistCutStart = waistCenter.clone();
  alterState.waistCutEnd = waistSide.clone();

  refreshBustWorkflow();
}

export function setBustSeamAllowance(val: string) {
  alterState.bustSeamAllowanceStr = val;
  alterState.bustSeamAllowancePx = parseLengthToPx(val, alterState.spreadUnit);
  if (alterState.bustTemplate && alterState.upperSectionItems.length > 0) {
    const paths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof Engine.paperScope.Path);
    if (paths.length > 0) {
      paths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
      const outline = paths[0];
      const sa = alterState.bustSeamAllowancePx;
      const t = alterState.bustTemplate;
      const offsetEdge = (currPt: paper.Point) => {
        const loc = outline.getNearestLocation(currPt);
        if (!loc) return currPt;
        if (sa <= 0) return loc.point.clone();
        const testPt1 = loc.point.add(loc.normal);
        const testPt2 = loc.point.subtract(loc.normal);
        const inNorm = testPt1.getDistance(t.apex) < testPt2.getDistance(t.apex) ? loc.normal : loc.normal.multiply(-1);
        return loc.point.add(inNorm.multiply(sa));
      };
      t.neckPoint = offsetEdge(t.neckPoint);
      t.shoulderPoint = offsetEdge(t.shoulderPoint);
      t.armholePoint5 = offsetEdge(t.armholePoint5);
      t.armholePoint1 = offsetEdge(t.armholePoint1);
      t.armholePoint4 = new paper.Point(
        t.armholePoint5.x + (t.shoulderPoint.x - t.armholePoint5.x) * 0.125,
        (t.armholePoint5.y + t.shoulderPoint.y) * 0.5
      );
    }
  }
  refreshBustWorkflow();
}

export function flipBustTemplate() {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;

  const wCenter = t.waistCenter || t.waistSlashStart;
  const wSide = t.waistSide || t.waistSlashEnd;
  const centerX = Engine.paperScope?.view?.bounds
    ? Engine.paperScope.view.bounds.center.x
    : (wCenter.x + wSide.x) / 2;

  t.apex.x = 2 * centerX - t.apex.x;
  t.waistPoint.x = 2 * centerX - t.waistPoint.x;
  t.armholePoint1.x = 2 * centerX - t.armholePoint1.x;
  if (t.armscyeSide) t.armscyeSide.x = 2 * centerX - t.armscyeSide.x;
  t.shoulderPoint.x = 2 * centerX - t.shoulderPoint.x;
  t.neckPoint.x = 2 * centerX - t.neckPoint.x;
  t.armholePoint4.x = 2 * centerX - t.armholePoint4.x;
  t.armholePoint5.x = 2 * centerX - t.armholePoint5.x;
  if (t.waistSide) t.waistSide.x = 2 * centerX - t.waistSide.x;
  if (t.waistCenter) t.waistCenter.x = 2 * centerX - t.waistCenter.x;
  if (t.sideSeamControl) t.sideSeamControl.x = 2 * centerX - t.sideSeamControl.x;
  t.waistSlashStart.x = 2 * centerX - t.waistSlashStart.x;
  t.waistSlashEnd.x = 2 * centerX - t.waistSlashEnd.x;
  alterState.waistCutStart = t.waistSlashStart.clone();
  alterState.waistCutEnd = t.waistSlashEnd.clone();

  refreshBustWorkflow();
}

export function rotateBustTemplate(deg = 90) {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;

  const center = Engine.paperScope?.view?.bounds
    ? Engine.paperScope.view.bounds.center
    : t.apex;

  t.apex = t.apex.rotate(deg, center);
  t.waistPoint = t.waistPoint.rotate(deg, center);
  t.armholePoint1 = t.armholePoint1.rotate(deg, center);
  if (t.armscyeSide) t.armscyeSide = t.armscyeSide.rotate(deg, center);
  t.shoulderPoint = t.shoulderPoint.rotate(deg, center);
  t.neckPoint = t.neckPoint.rotate(deg, center);
  t.armholePoint4 = t.armholePoint4.rotate(deg, center);
  t.armholePoint5 = t.armholePoint5.rotate(deg, center);
  if (t.waistSide) t.waistSide = t.waistSide.rotate(deg, center);
  if (t.waistCenter) t.waistCenter = t.waistCenter.rotate(deg, center);
  if (t.sideSeamControl) t.sideSeamControl = t.sideSeamControl.rotate(deg, center);
  t.waistSlashStart = t.waistSlashStart.rotate(deg, center);
  t.waistSlashEnd = t.waistSlashEnd.rotate(deg, center);
  alterState.waistCutStart = t.waistSlashStart.clone();
  alterState.waistCutEnd = t.waistSlashEnd.clone();

  refreshBustWorkflow();
}

export function drawBustTemplateHelpers(activeTemplate?: BustTemplate) {
  if (!Engine.paperScope || !Engine.paperScope.project || !alterState.bustTemplate) return;
  const scope = Engine.paperScope;
  const zoom = Engine.settings?.zoom || 1;
  const t = activeTemplate || alterState.bustTemplate;

  clearHelpers();
  const hGroup = getHelperGroup();
  renderOriginalGhost();

  const purple = "#7e22ce";
  const unit = Engine.settings?.fabricDimensions?.unit || "in";
  const pxPerUnit = unit === "cm" ? 96 / 2.54 : 96;
  const formatMeasure = (distPx: number) => `${(distPx / pxPerUnit).toFixed(2)} ${unit}`;

  const addLine = (pA: paper.Point, pB: paper.Point, col = purple, dash: number[] = [4, 4]) => {
    const l = new scope.Path.Line(pA, pB);
    l.strokeColor = new scope.Color(col);
    l.dashArray = dash;
    l.strokeWidth = 1.2;
    l.strokeScaling = false;
    l.data = { isHelper: true };
    hGroup.addChild(l);
  };

  const wCenter = t.waistCenter || t.waistSlashStart;
  const wSide = t.waistSide || t.waistSlashEnd;

  const isCfLeft = wCenter.x <= wSide.x;
  const cfNeckY = t.neckPoint.y + Math.max(16 / zoom, Math.abs(t.neckPoint.y - t.shoulderPoint.y) * 0.35);
  const cfNeck = new scope.Point(wCenter.x, cfNeckY);

  const cfVec = wCenter.subtract(cfNeck).length > 1e-4 ? wCenter.subtract(cfNeck).normalize() : new scope.Point(0, 1);
  let uSide = new scope.Point(-cfVec.y, cfVec.x);
  if (uSide.dot(wSide.subtract(wCenter)) < 0) uSide = uSide.multiply(-1);

  // Position armscye side underarm so it comes farther out than armscye centre and mimics armscye side
  const d5 = t.armholePoint5.subtract(wCenter).dot(uSide);
  const dW = wSide.subtract(wCenter).dot(uSide);
  const dArm = dW > d5 ? Math.min(dW, d5 + (dW - d5) * 0.65) : Math.max(d5 + 16 / zoom, dW);
  const cfProj5 = t.armholePoint5.subtract(cfNeck).dot(cfVec);
  const cfProjW = wSide.subtract(cfNeck).dot(cfVec);
  const cfProjArm = cfProjW > cfProj5 ? cfProj5 + (cfProjW - cfProj5) * 0.32 : cfProj5 + 20 / zoom;
  const fallbackArmscyePt = cfNeck.add(cfVec.multiply(cfProjArm)).add(uSide.multiply(dArm));
  const armscyePt = t.armscyeSide || t.armholePoint1 || fallbackArmscyePt;
  if (!t.armscyeSide) t.armscyeSide = armscyePt.clone();
  if (!t.armholePoint1) t.armholePoint1 = armscyePt.clone();
  if (!t.sideSeamControl) t.sideSeamControl = armscyePt.add(wSide).multiply(0.5);

  const upperPaths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);
  const isAdjusted = alterState.spreadAmount > 0;
  const isRemove = alterState.spreadDirection === "remove";

  if (!isAdjusted) {
    t.waistPoint = computeWaistPointFromCf(t.apex, cfNeck, wCenter, wSide);
    if (alterState.baseBustTemplate) {
      alterState.baseBustTemplate.waistPoint = t.waistPoint.clone();
    }
  }

  const lowerPaths = alterState.lowerSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);

  // When spread/overlap is entered, snap the overlay to the inside of the piece
  if (isAdjusted && upperPaths.length > 0) {
    upperPaths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
    const pieceOutline = upperPaths[0];

    const blockOverlay = new scope.Path();
    blockOverlay.data = { isHelper: true, isBlockOverlay: true };
    for (const seg of pieceOutline.segments) {
      blockOverlay.add(seg.clone());
    }
    if (!pieceOutline.closed) {
      blockOverlay.closePath();
    }
    blockOverlay.fillColor = new scope.Color("rgba(126, 34, 206, 0.28)");
    blockOverlay.strokeColor = new scope.Color(purple);
    blockOverlay.strokeWidth = 1.2;
    blockOverlay.strokeScaling = false;
    hGroup.addChild(blockOverlay);

    for (const lowerItem of lowerPaths) {
      const lowerOverlay = new scope.Path();
      lowerOverlay.data = { isHelper: true, isBlockOverlay: true };
      for (const seg of lowerItem.segments) {
        lowerOverlay.add(seg.clone());
      }
      if (!lowerItem.closed) {
        lowerOverlay.closePath();
      }
      lowerOverlay.fillColor = new scope.Color("rgba(126, 34, 206, 0.28)");
      lowerOverlay.strokeColor = new scope.Color(purple);
      lowerOverlay.strokeWidth = 1.2;
      lowerOverlay.strokeScaling = false;
      hGroup.addChild(lowerOverlay);
    }
  } else {
    for (const lowerItem of lowerPaths) {
      const lowerOverlay = new scope.Path();
      lowerOverlay.data = { isHelper: true, isBlockOverlay: true };
      for (const seg of lowerItem.segments) {
        lowerOverlay.add(seg.clone());
      }
      if (!lowerItem.closed) {
        lowerOverlay.closePath();
      }
      lowerOverlay.fillColor = new scope.Color("rgba(126, 34, 206, 0.22)");
      lowerOverlay.strokeColor = null;
      lowerOverlay.strokeWidth = 0;
      hGroup.addChild(lowerOverlay);
    }
    // Landmark setup guide overlay
    const shoulderDir = uSide.add(cfVec.multiply(0.24)).normalize();
    const shoulderHalfLen = Math.min(
      t.shoulderPoint.getDistance(t.armholePoint4) * 0.55,
      t.shoulderPoint.getDistance(t.neckPoint) * 0.5
    );
    const hpsPt = t.shoulderPoint.subtract(shoulderDir.multiply(shoulderHalfLen));
    const shoulderArmholePt = t.shoulderPoint.add(shoulderDir.multiply(shoulderHalfLen));

    const blockOverlay = new scope.Path();
    blockOverlay.data = { isHelper: true, isBlockOverlay: true };
    blockOverlay.add(cfNeck);

    const neckCurve = new scope.Path([cfNeck, t.neckPoint, hpsPt]);
    neckCurve.smooth({ type: "catmull-rom", factor: 0.5 });
    if (neckCurve.firstSegment) {
      neckCurve.firstSegment.handleOut = uSide.multiply(cfNeck.getDistance(t.neckPoint) * 0.35);
    }
    for (let i = 1; i < neckCurve.segments.length; i++) {
      blockOverlay.segments.push(neckCurve.segments[i].clone());
    }
    neckCurve.remove();

    blockOverlay.lineTo(t.shoulderPoint);
    blockOverlay.lineTo(shoulderArmholePt);

    const armLowerVec = armscyePt.subtract(t.armholePoint5);
    const armScoopMid = t.armholePoint5.add(armscyePt).multiply(0.5);
    let perpInward = new scope.Point(-armLowerVec.y, armLowerVec.x);
    if (perpInward.dot(t.apex.subtract(armScoopMid)) < 0) {
      perpInward = perpInward.multiply(-1);
    }
    const scoopOffset = Math.min(16 / zoom, armLowerVec.length * 0.18);
    const armScoopPt = armScoopMid.add(perpInward.normalize(scoopOffset));

    const armholeCurve = new scope.Path([shoulderArmholePt, t.armholePoint4, t.armholePoint5, armScoopPt, armscyePt]);
    armholeCurve.smooth({ type: "catmull-rom", factor: 0.5 });
    for (let i = 1; i < armholeCurve.segments.length; i++) {
      blockOverlay.segments.push(armholeCurve.segments[i].clone());
    }
    armholeCurve.remove();

    if (t.sideSeamControl) {
      blockOverlay.quadraticCurveTo(t.sideSeamControl, wSide);
    } else {
      blockOverlay.lineTo(wSide);
    }
    blockOverlay.lineTo(wCenter);
    blockOverlay.lineTo(cfNeck);
    blockOverlay.closed = true;

    blockOverlay.fillColor = new scope.Color("rgba(126, 34, 206, 0.45)");
    blockOverlay.strokeColor = null;
    blockOverlay.strokeWidth = 0;
    hGroup.addChild(blockOverlay);

    if (t.sideSeamControl) {
      const sideSeamLine = new scope.Path();
      sideSeamLine.add(armscyePt);
      sideSeamLine.quadraticCurveTo(t.sideSeamControl, wSide);
      sideSeamLine.strokeColor = new scope.Color(purple);
      sideSeamLine.strokeWidth = 1.2;
      sideSeamLine.dashArray = [4, 4];
      sideSeamLine.strokeScaling = false;
      sideSeamLine.data = { isHelper: true };
      hGroup.addChild(sideSeamLine);

      addLine(armscyePt, t.sideSeamControl, "rgba(126, 34, 206, 0.4)", [2, 2]);
      addLine(wSide, t.sideSeamControl, "rgba(126, 34, 206, 0.4)", [2, 2]);
    }
  }

  // Center front fold / line
  const cfLine = new scope.Path.Line(cfNeck, wCenter);
  cfLine.strokeColor = new scope.Color(purple);
  cfLine.strokeWidth = 1.5;
  cfLine.dashArray = [8, 4];
  cfLine.strokeScaling = false;
  cfLine.data = { isHelper: true };
  hGroup.addChild(cfLine);


  // Perpendicular line from bust point to center front fold line
  const cfLen = cfVec.length;
  let cfApexPt: paper.Point;
  if (cfLen > 0.001) {
    const uCf = cfVec.normalize();
    const proj = t.apex.subtract(cfNeck).dot(uCf);
    cfApexPt = cfNeck.add(uCf.multiply(proj));
  } else {
    cfApexPt = new scope.Point(wCenter.x, t.apex.y);
  }

  const apexToCfLine = new scope.Path.Line(t.apex, cfApexPt);
  apexToCfLine.strokeColor = new scope.Color(purple);
  apexToCfLine.dashArray = [3, 3];
  apexToCfLine.strokeWidth = 1.2;
  apexToCfLine.strokeScaling = false;
  apexToCfLine.data = { isHelper: true };
  hGroup.addChild(apexToCfLine);

  const sqSize = 6 / zoom;
  const dirToApex = t.apex.subtract(cfApexPt).normalize(sqSize);
  const dirAlongCf = (cfApexPt.y < wCenter.y ? wCenter.subtract(cfNeck) : cfNeck.subtract(wCenter)).normalize(sqSize);
  const sqCorner = cfApexPt.add(dirToApex).add(dirAlongCf);
  const rightAnglePath = new scope.Path([
    cfApexPt.add(dirToApex),
    sqCorner,
    cfApexPt.add(dirAlongCf)
  ]);
  rightAnglePath.strokeColor = new scope.Color(purple);
  rightAnglePath.strokeWidth = 1;
  rightAnglePath.strokeScaling = false;
  rightAnglePath.data = { isHelper: true };
  hGroup.addChild(rightAnglePath);

  // Lines radiating from bust point
  addLine(t.apex, t.waistPoint, purple, [4, 4]);
  addLine(t.apex, t.shoulderPoint, purple, [4, 4]);
  addLine(t.apex, t.neckPoint, purple, [4, 4]);

  // Slices from Line 2 (shoulder hinge line) to armscye
  const slice4Start = t.apex.multiply(1 / 3).add(t.shoulderPoint.multiply(2 / 3));
  addLine(slice4Start, t.armholePoint4, purple, [4, 4]);

  const slice5Start = t.apex.multiply(2 / 3).add(t.shoulderPoint.multiply(1 / 3));
  addLine(slice5Start, t.armholePoint5, purple, [4, 4]);

  // Show overlap (SBA) or spread (FBA) wedges through the cut divisions
  if (isAdjusted && alterState.baseBustTemplate) {
    const baseT = alterState.baseBustTemplate;
    const wedgeColor = isRemove ? new scope.Color("rgba(109, 40, 217, 0.45)") : new scope.Color("#ffffff");

    // Line 3 wedge (BP to Neckline)
    if (baseT.apex.getDistance(t.apex) > 1) {
      const wedge3 = new scope.Path([t.neckPoint, baseT.apex, t.apex]);
      wedge3.closed = true;
      wedge3.fillColor = wedgeColor;
      wedge3.strokeColor = new scope.Color(purple);
      wedge3.strokeWidth = 1;
      wedge3.dashArray = [2, 2];
      wedge3.data = { isHelper: true };
      hGroup.addChild(wedge3);
    }

    // Line 2 wedge (BP to Shoulder)
    if (baseT.apex.getDistance(t.apex) > 1) {
      const wedge2 = new scope.Path([t.shoulderPoint, baseT.apex, t.apex]);
      wedge2.closed = true;
      wedge2.fillColor = wedgeColor;
      wedge2.strokeColor = new scope.Color(purple);
      wedge2.strokeWidth = 1;
      wedge2.dashArray = [2, 2];
      wedge2.data = { isHelper: true };
      hGroup.addChild(wedge2);
    }

    // Armscye upper and mid slice wedges (widest where they intersect the shoulder hinge line)
    const baseSlice4Start = baseT.apex.multiply(1 / 3).add(baseT.shoulderPoint.multiply(2 / 3));
    const baseSlice5Start = baseT.apex.multiply(2 / 3).add(baseT.shoulderPoint.multiply(1 / 3));

    if (baseSlice4Start.getDistance(slice4Start) > 0.5) {
      const wedge4 = new scope.Path([t.armholePoint4, baseSlice4Start, slice4Start]);
      wedge4.closed = true;
      wedge4.fillColor = wedgeColor;
      wedge4.strokeColor = new scope.Color(purple);
      wedge4.strokeWidth = 1;
      wedge4.dashArray = [2, 2];
      wedge4.data = { isHelper: true };
      hGroup.addChild(wedge4);
    }

    if (baseSlice5Start.getDistance(slice5Start) > 0.5) {
      const wedge5 = new scope.Path([t.armholePoint5, baseSlice5Start, slice5Start]);
      wedge5.closed = true;
      wedge5.fillColor = wedgeColor;
      wedge5.strokeColor = new scope.Color(purple);
      wedge5.strokeWidth = 1;
      wedge5.dashArray = [2, 2];
      wedge5.data = { isHelper: true };
      hGroup.addChild(wedge5);
    }

    // Shift vector of the realigned waistline and CF section
    const cfShift = wCenter.subtract(baseT.waistCenter || baseT.waistSlashStart);
    const cfApex = baseT.apex.add(cfShift);
    const cfWaist = baseT.waistPoint.add(cfShift);
    if (baseT.waistPoint.getDistance(t.waistPoint) > 1 || baseT.apex.getDistance(t.apex) > 1) {
      const waistSlice = new scope.Path([baseT.apex, t.apex, t.waistPoint, cfWaist]);
      waistSlice.closed = true;
      waistSlice.fillColor = wedgeColor;
      waistSlice.strokeColor = new scope.Color(purple);
      waistSlice.strokeWidth = 1;
      waistSlice.dashArray = [2, 2];
      waistSlice.data = { isHelper: true };
      hGroup.addChild(waistSlice);

      const overlapText = `${alterState.spreadAmount} ${alterState.spreadUnit} ${isRemove ? "Overlap" : "Spread"}`;
      const sliceLabel = new scope.PointText(waistSlice.bounds.center);
      sliceLabel.content = overlapText;
      sliceLabel.fillColor = isRemove ? new scope.Color("#ffffff") : new scope.Color(purple);
      sliceLabel.fontSize = 11 / zoom;
      sliceLabel.fontFamily = "Inter, sans-serif";
      sliceLabel.fontWeight = "bold";
      sliceLabel.justification = "center";
      if (waistSlice.bounds.height > waistSlice.bounds.width * 1.5) {
        sliceLabel.rotation = 90;
      }
      sliceLabel.data = { isHelper: true };
      hGroup.addChild(sliceLabel);
    }

    // Perpendicular cut gap/overlap between Line 1 and Center Front
    if (cfShift.length > 0.5) {
      const cfCutGap = new scope.Path([
        cfApexPt,
        baseT.apex,
        cfApex,
        cfApexPt.add(cfShift),
      ]);
      cfCutGap.closed = true;
      cfCutGap.fillColor = wedgeColor;
      cfCutGap.strokeColor = new scope.Color(purple);
      cfCutGap.strokeWidth = 1;
      cfCutGap.dashArray = [2, 2];
      cfCutGap.data = { isHelper: true };
      hGroup.addChild(cfCutGap);
    }
  }



  const addHandle = (
    pt: paper.Point,
    name: string,
    labelText: string,
    col = purple,
    radius = 6.5,
    offset = new scope.Point(0, -14 / zoom)
  ) => {
    const r = radius / zoom;
    const c = new scope.Path.Circle(pt, r);
    c.fillColor = new scope.Color("#ffffff");
    c.strokeColor = new scope.Color(col);
    c.strokeWidth = 2;
    c.strokeScaling = false;
    c.data = { isHelper: true, isBustHandle: name };
    hGroup.addChild(c);

    if (name === "apex") {
      const arm = 12 / zoom;
      const hHalo = new scope.Path.Line(
        new scope.Point(pt.x - arm, pt.y),
        new scope.Point(pt.x + arm, pt.y)
      );
      hHalo.strokeColor = new scope.Color("#ffffff");
      hHalo.strokeWidth = 4 / zoom;
      hHalo.strokeScaling = false;
      hHalo.data = { isHelper: true };
      hGroup.addChild(hHalo);

      const vHalo = new scope.Path.Line(
        new scope.Point(pt.x, pt.y - arm),
        new scope.Point(pt.x, pt.y + arm)
      );
      vHalo.strokeColor = new scope.Color("#ffffff");
      vHalo.strokeWidth = 4 / zoom;
      vHalo.strokeScaling = false;
      vHalo.data = { isHelper: true };
      hGroup.addChild(vHalo);

      c.bringToFront();

      const hLine = new scope.Path.Line(
        new scope.Point(pt.x - arm, pt.y),
        new scope.Point(pt.x + arm, pt.y)
      );
      hLine.strokeColor = new scope.Color(col);
      hLine.strokeWidth = 1.5;
      hLine.strokeScaling = false;
      hLine.data = { isHelper: true, isBustHandle: name };
      hGroup.addChild(hLine);

      const vLine = new scope.Path.Line(
        new scope.Point(pt.x, pt.y - arm),
        new scope.Point(pt.x, pt.y + arm)
      );
      vLine.strokeColor = new scope.Color(col);
      vLine.strokeWidth = 1.5;
      vLine.strokeScaling = false;
      vLine.data = { isHelper: true, isBustHandle: name };
      hGroup.addChild(vLine);
    }

    if (labelText) {
      const halo = new scope.PointText(pt.add(offset));
      halo.content = labelText;
      halo.strokeColor = new scope.Color("#ffffff");
      halo.strokeWidth = 3 / zoom;
      halo.fillColor = new scope.Color("#ffffff");
      halo.fontSize = 10 / zoom;
      halo.fontFamily = "Inter, sans-serif";
      halo.fontWeight = "bold";
      halo.justification = "center";
      halo.data = { isHelper: true };
      hGroup.addChild(halo);

      const label = new scope.PointText(pt.add(offset));
      label.content = labelText;
      label.fillColor = new scope.Color("#1e1b4b");
      label.fontSize = 10 / zoom;
      label.fontFamily = "Inter, sans-serif";
      label.fontWeight = "bold";
      label.justification = "center";
      label.data = { isHelper: true };
      hGroup.addChild(label);
    }

    return c;
  };

  addHandle(t.apex, "apex", "", purple, 8.5, new scope.Point(0, -14 / zoom));
  addHandle(t.shoulderPoint, "shoulderPoint", "Shoulder Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(t.neckPoint, "neckPoint", "Neckline Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(t.armholePoint4, "armholePoint4", "Armscye Upper", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(t.armholePoint5, "armholePoint5", "Armscye Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(armscyePt, "armscyeSide", "Armscye Side", purple, 6.5, new scope.Point(0, -14 / zoom));
  if (t.sideSeamControl) {
    addHandle(t.sideSeamControl, "sideSeamControl", "Side Seam Curve", purple, 5.5, new scope.Point(0, -14 / zoom));
  }
  addHandle(wSide, "waistSide", "Waist Side", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(wCenter, "waistCenter", "Waist Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
}

export function updateBustHandle(handleName: string, pt: paper.Point) {
  if (!alterState.bustTemplate) return;
  if (handleName === "armscyeUpper") handleName = "armholePoint4";
  if (handleName === "armscyeMid" || handleName === "armscyeCentre") handleName = "armholePoint5";
  const t = alterState.bustTemplate as any;
  if (t[handleName] !== undefined || handleName === "armscyeSide" || handleName === "waistSide" || handleName === "waistCenter") {
    t[handleName] = pt.clone();
    if (handleName === "armscyeSide") t.armholePoint1 = pt.clone();
    if (handleName === "armholePoint1") t.armscyeSide = pt.clone();
    if (handleName === "waistCenter") t.waistSlashStart = pt.clone();
    if (handleName === "waistSide") t.waistSlashEnd = pt.clone();
    if (handleName === "waistSlashStart") t.waistCenter = pt.clone();
    if (handleName === "waistSlashEnd") t.waistSide = pt.clone();
    if (handleName === "waistCenter" || handleName === "waistSide" || handleName === "waistSlashStart" || handleName === "waistSlashEnd") {
      alterState.waistCutStart = (t.waistCenter || t.waistSlashStart).clone();
      alterState.waistCutEnd = (t.waistSide || t.waistSlashEnd).clone();
    }
    const wc = t.waistCenter || t.waistSlashStart;
    const ws = t.waistSide || t.waistSlashEnd;
    const cfNY = t.neckPoint.y + Math.max(16, Math.abs(t.neckPoint.y - t.shoulderPoint.y) * 0.35);
    const cfn = new Engine.paperScope.Point(wc.x, cfNY);
    t.waistPoint = computeWaistPointFromCf(t.apex, cfn, wc, ws);
    if (alterState.baseBustTemplate) {
      const bt = alterState.baseBustTemplate as any;
      if (bt[handleName] !== undefined || handleName === "armscyeSide" || handleName === "waistSide" || handleName === "waistCenter") {
        bt[handleName] = pt.clone();
        if (handleName === "armscyeSide") bt.armholePoint1 = pt.clone();
        if (handleName === "armholePoint1") bt.armscyeSide = pt.clone();
        if (handleName === "waistCenter") bt.waistSlashStart = pt.clone();
        if (handleName === "waistSide") bt.waistSlashEnd = pt.clone();
        if (handleName === "waistSlashStart") bt.waistCenter = pt.clone();
        if (handleName === "waistSlashEnd") bt.waistSide = pt.clone();
      }
      bt.waistPoint = t.waistPoint.clone();
    }
    if (Math.abs(alterState.spreadAmount) < 1e-4) {
      drawBustTemplateHelpers();
      return;
    }
    refreshBustWorkflow();
  }
}

function insertLandmarkNodesIntoPath() {
  if (!alterState.bustTemplate || !Engine.paperScope) return;
  const t = alterState.bustTemplate;
  const landmarks: Array<{ key: keyof BustTemplate; pt: paper.Point }> = [
    { key: "neckPoint", pt: t.neckPoint },
    { key: "shoulderPoint", pt: t.shoulderPoint },
    { key: "armholePoint4", pt: t.armholePoint4 },
    { key: "armholePoint5", pt: t.armholePoint5 },
    { key: "armholePoint1", pt: t.armholePoint1 },
  ];

  const paths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof Engine.paperScope.Path);
  if (paths.length === 0) return;
  paths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
  const mainOutline = paths[0];
  const saPx = alterState.bustSeamAllowancePx;

  for (const lm of landmarks) {
    const loc = mainOutline.getNearestLocation(lm.pt);
    if (!loc) continue;

    if (loc.segment && loc.point.getDistance(loc.segment.point) < 8) {
      // already close to segment
    } else if (mainOutline.firstSegment.point.getDistance(loc.point) < 8) {
      // already near first segment
    } else if (mainOutline.lastSegment.point.getDistance(loc.point) < 8) {
      // already near last segment
    } else {
      mainOutline.divideAt(loc);
    }

    if (saPx <= 0) {
      (t as any)[lm.key] = loc.point.clone();
    }
  }
}

function backupUpperNodes() {
  alterState.movedNodes = [];
  alterState.internalItemBackups = [];
  alterState.lowerItemBackups = [];
  if (!alterState.bustTemplate || alterState.upperSectionItems.length === 0) return;
  const t = alterState.bustTemplate;
  const isCfOnLeft = t.neckPoint.x <= t.armholePoint1.x;

  const paths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof Engine.paperScope.Path);
  if (paths.length === 0) return;
  paths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
  const mainOutline = paths[0];

  if (!mainOutline.closed && mainOutline.segments.length > 1) {
    const wCenter = t.waistCenter || t.waistSlashStart;
    const d0 = mainOutline.firstSegment.point.getDistance(wCenter);
    const dn = mainOutline.lastSegment.point.getDistance(wCenter);
    if (d0 > dn) {
      mainOutline.reverse();
    }
  }

  const segs = mainOutline.segments;
  const n = segs.length;
  if (n === 0) return;

  const getNearestIndex = (pt: paper.Point) => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const d = segs[i].point.getDistance(pt);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const rawNeck = getNearestIndex(t.neckPoint);
  const rawShoulder = getNearestIndex(t.shoulderPoint);
  const rawArm4 = getNearestIndex(t.armholePoint4);
  const rawArm5 = getNearestIndex(t.armholePoint5);
  const rawArm1 = getNearestIndex(t.armholePoint1);

  let cfWaistPt: paper.Point;
  let sideWaistPt: paper.Point;

  let iNeck = rawNeck;
  let iShoulder = rawShoulder;
  let iArm4 = rawArm4;
  let iArm5 = rawArm5;
  let iArm1 = rawArm1;

  if (!mainOutline.closed) {
    cfWaistPt = segs[0].point.clone();
    sideWaistPt = segs[n - 1].point.clone();

    iNeck = Math.min(Math.max(rawNeck, 0), n - 5);
    iShoulder = Math.min(Math.max(rawShoulder, iNeck + 1), n - 4);
    iArm4 = Math.min(Math.max(rawArm4, iShoulder + 1), n - 3);
    iArm5 = Math.min(Math.max(rawArm5, iArm4 + 1), n - 2);
    iArm1 = Math.min(Math.max(rawArm1, iArm5 + 1), n - 2);

    if (Math.abs(alterState.spreadAmount) > 1e-4 && n - 2 >= iArm1 + 1) {
      mainOutline.removeSegments(iArm1 + 1, n - 2);
    }

    const currentN = mainOutline.segments.length;
    for (let i = 0; i < currentN; i++) {
      let span = 0;
      if (i <= iNeck) span = 0;
      else if (i <= iShoulder) span = 1;
      else if (i <= iArm4) span = 2;
      else if (i <= iArm5) span = 3;
      else if (i <= iArm1) span = 4;
      else span = 5;

      alterState.movedNodes.push({
        segment: mainOutline.segments[i],
        point: mainOutline.segments[i].point.clone(),
        handleIn: mainOutline.segments[i].handleIn.clone(),
        handleOut: mainOutline.segments[i].handleOut.clone(),
        spanIndex: span,
      });
    }
  } else {
    const waistY = mainOutline.bounds.bottom;
    const iCfWaist = getNearestIndex(new paper.Point(isCfOnLeft ? mainOutline.bounds.left : mainOutline.bounds.right, waistY));
    const iSideWaist = getNearestIndex(new paper.Point(isCfOnLeft ? mainOutline.bounds.right : mainOutline.bounds.left, waistY));
    cfWaistPt = segs[iCfWaist].point.clone();
    sideWaistPt = segs[iSideWaist].point.clone();

    const forwardDist = (iShoulder - iNeck + n) % n;
    const isForward = forwardDist <= n / 2;

    const isBetween = (idx: number, from: number, to: number) => {
      if (isForward) {
        const dTotal = (to - from + n) % n;
        const dCurr = (idx - from + n) % n;
        return dCurr >= 0 && dCurr <= dTotal;
      } else {
        const dTotal = (from - to + n) % n;
        const dCurr = (from - idx + n) % n;
        return dCurr >= 0 && dCurr <= dTotal;
      }
    };

    for (let i = 0; i < n; i++) {
      let span = 0;
      if (isBetween(i, iCfWaist, iNeck)) span = 0;
      else if (isBetween(i, iNeck, iShoulder)) span = 1;
      else if (isBetween(i, iShoulder, iArm4)) span = 2;
      else if (isBetween(i, iArm4, iArm5)) span = 3;
      else if (isBetween(i, iArm5, iArm1)) span = 4;
      else span = 5;

      alterState.movedNodes.push({
        segment: segs[i],
        point: segs[i].point.clone(),
        handleIn: segs[i].handleIn.clone(),
        handleOut: segs[i].handleOut.clone(),
        spanIndex: span,
      });
    }
  }

  alterState.cfWaistPoint = cfWaistPt;
  alterState.sideWaistPoint = sideWaistPt;

  const cfX = cfWaistPt.x;
  const sideX = sideWaistPt.x;
  for (const item of alterState.upperSectionItems) {
    if (item !== mainOutline && item.position) {
      const relX = sideX !== cfX ? (item.bounds.center.x - cfX) / (sideX - cfX) : 0;
      alterState.internalItemBackups.push({
        item,
        basePosition: item.position.clone(),
        relX: Math.max(0, Math.min(1, relX)),
      });
    }
  }

  alterState.lowerItemBackups = alterState.lowerSectionItems.map((item) => {
    if (item instanceof Engine.paperScope.Path) {
      return {
        item,
        basePosition: item.position.clone(),
        segments: item.segments.map((s) => ({
          point: s.point.clone(),
          handleIn: s.handleIn.clone(),
          handleOut: s.handleOut.clone(),
        })),
      };
    } else {
      return {
        item,
        basePosition: item.position.clone(),
        segments: null,
      };
    }
  });
}

export function proceedToBustAdjust() {
  alterState.bustStep = "adjust";
  refreshBustWorkflow();
}

export function applyBustAdjust(
  amount: number = alterState.spreadAmount,
  unit: SpreadUnit = alterState.spreadUnit,
  direction: SpreadDirection = alterState.spreadDirection,
  reconnect: ReconnectMethod = alterState.reconnectMethod
) {
  if (!alterState.bustTemplate || !alterState.baseBustTemplate || alterState.upperSectionItems.length === 0) return;

  alterState.spreadAmount = amount;
  alterState.spreadUnit = unit;
  alterState.spreadDirection = direction;
  alterState.reconnectMethod = reconnect;

  const baseT = alterState.baseBustTemplate;
  const t = alterState.bustTemplate;
  const amountPx = unit === "cm" ? (amount / 2.54) * 96 : amount * 96;

  for (const backup of alterState.movedNodes) {
    backup.segment.point = backup.point.clone();
    backup.segment.handleIn = backup.handleIn.clone();
    backup.segment.handleOut = backup.handleOut.clone();
  }

  for (const backup of alterState.internalItemBackups) {
    backup.item.position = backup.basePosition.clone();
  }

  for (const backup of alterState.lowerItemBackups) {
    if (backup.segments && backup.item instanceof Engine.paperScope.Path) {
      for (let i = 0; i < backup.segments.length; i++) {
        backup.item.segments[i].point = backup.segments[i].point.clone();
        backup.item.segments[i].handleIn = backup.segments[i].handleIn.clone();
        backup.item.segments[i].handleOut = backup.segments[i].handleOut.clone();
      }
    } else {
      backup.item.position = backup.basePosition.clone();
    }
  }

  if (Math.abs(amount) < 1e-4) {
    t.waistPoint = baseT.waistPoint.clone();
    t.apex = baseT.apex.clone();
    t.waistSide = (baseT.waistSide || baseT.waistSlashEnd).clone();
    t.waistSlashEnd = (baseT.waistSide || baseT.waistSlashEnd).clone();
    drawBustTemplateHelpers();
    return;
  }

  const isCfLeft = baseT.neckPoint.x <= baseT.armholePoint1.x;
  const cfWaistPt = alterState.cfWaistPoint || (isCfLeft
    ? new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y)
    : new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y));
  const sideWaistPt = alterState.sideWaistPoint || (isCfLeft
    ? new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y)
    : new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y));

  const waistVec = sideWaistPt.subtract(cfWaistPt);
  const waistDir = waistVec.length > 1e-4 ? waistVec.normalize() : new paper.Point(isCfLeft ? 1 : -1, 0);

  const waistDelta = direction === "remove"
    ? waistDir.multiply(-amountPx)
    : waistDir.multiply(amountPx);

  const vHingeToWaist = sideWaistPt.subtract(baseT.shoulderPoint);
  const cross = vHingeToWaist.x * waistDelta.y - vHingeToWaist.y * waistDelta.x;
  const rotSign = cross >= 0 ? 1 : -1;

  const armLength = Math.max(vHingeToWaist.length, 50);
  const totalAngleDeg = (amountPx / armLength) * (180 / Math.PI) * rotSign;

  const thetaEach = totalAngleDeg / 4;
  const theta1 = thetaEach;
  const theta2 = thetaEach;
  const theta3 = thetaEach;
  const theta4 = thetaEach;

  const neckPt = baseT.neckPoint.clone();
  const shoulderPt = baseT.shoulderPoint.clone().rotate(theta1, neckPt);
  const arm4Pt = baseT.armholePoint4.clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt);
  const arm5Pt = baseT.armholePoint5.clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt);
  const arm1Pt = (baseT.armscyeSide || baseT.armholePoint1).clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt).rotate(theta4, arm5Pt);

  const baseArmscye = baseT.armscyeSide || baseT.armholePoint1;
  const baseWSide = baseT.waistSide || baseT.waistSlashEnd;
  const baseCtrl = baseT.sideSeamControl || baseArmscye.add(baseWSide).multiply(0.5);

  const baseCurve = new Engine.paperScope.Path({ insert: false });
  baseCurve.add(baseArmscye);
  baseCurve.quadraticCurveTo(baseCtrl, baseWSide);
  const origSideLen = baseCurve.length;
  baseCurve.remove();

  const arm1Disp = arm1Pt.subtract(baseArmscye);
  const totalH = Math.max(sideWaistPt.y - baseArmscye.y, 20);
  const ctrlFactorY = Math.min(Math.max((baseCtrl.y - baseArmscye.y) / totalH, 0), 1);
  const waistOffsetForCtrl = alterState.reconnectMethod === "straight" ? waistDelta : new paper.Point(0, 0);
  const ctrlDisp = arm1Disp.multiply(1 - ctrlFactorY).add(waistOffsetForCtrl.multiply(ctrlFactorY));

  const expectedDeltaY = (amountPx * 0.5) * (direction === "remove" ? -1 : 1);
  const cfShift = new paper.Point(0, expectedDeltaY);

  const currCtrl = baseCtrl.add(ctrlDisp);
  const actualSideWaist = alterState.reconnectMethod === "straight" ? baseWSide.add(waistDelta) : baseWSide.clone();
  t.waistSide = actualSideWaist.clone();
  t.waistSlashEnd = actualSideWaist.clone();

  const baseCf = baseT.waistCenter || baseT.waistSlashStart;
  const cfWaist = baseCf.add(cfShift);
  t.waistCenter = cfWaist.clone();
  t.waistSlashStart = cfWaist.clone();

  const apexPt = baseT.apex.clone().add(waistDelta);
  const waistPt = baseT.waistPoint.clone().add(waistDelta);

  t.waistPoint = waistPt.clone();
  t.apex = apexPt.clone();

  // Reattach the chunk under the waistline at waist side and waist centre
  const u = baseWSide.subtract(baseCf);
  const uLenSq = u.lengthSq;
  const cfDisp = cfShift;
  const sideDisp = actualSideWaist.subtract(baseWSide);

  const getTetherDisp = (pt: paper.Point) => {
    let proj = 0;
    if (uLenSq > 1e-4) {
      proj = pt.subtract(baseCf).dot(u) / uLenSq;
      proj = Math.max(0, Math.min(1, proj));
    }
    return cfDisp.multiply(1 - proj).add(sideDisp.multiply(proj));
  };

  for (const backup of alterState.lowerItemBackups) {
    if (backup.segments && backup.item instanceof Engine.paperScope.Path) {
      for (let i = 0; i < backup.segments.length; i++) {
        const baseP = backup.segments[i].point;
        const disp = getTetherDisp(baseP);
        backup.item.segments[i].point = baseP.add(disp);
        backup.item.segments[i].handleIn = backup.segments[i].handleIn.clone();
        backup.item.segments[i].handleOut = backup.segments[i].handleOut.clone();
      }
    } else {
      const disp = getTetherDisp(backup.basePosition);
      backup.item.position = backup.basePosition.add(disp);
    }
  }

  for (const backup of alterState.movedNodes) {
    const span = backup.spanIndex ?? 0;
    const seg = backup.segment;
    const baseP = backup.point.clone();
    const baseHIn = backup.handleIn.clone();
    const baseHOut = backup.handleOut.clone();

    if (span === 0) {
      if (baseP.y >= baseT.apex.y - 1 || baseP.getDistance(baseCf) < 40) {
        seg.point = baseP.add(cfShift);
      } else {
        seg.point = baseP;
      }
    } else if (span === 1) {
      seg.point = baseP.rotate(theta1, neckPt);
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(theta1);
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(theta1);
    } else if (span === 2) {
      seg.point = baseP.rotate(theta1, neckPt).rotate(theta2, shoulderPt);
      const totalR = theta1 + theta2;
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(totalR);
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(totalR);
    } else if (span === 3) {
      seg.point = baseP.rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt);
      const totalR = theta1 + theta2 + theta3;
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(totalR);
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(totalR);
    } else if (span === 4) {
      seg.point = baseP.rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt).rotate(theta4, arm5Pt);
      const totalR = theta1 + theta2 + theta3 + theta4;
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(totalR);
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(totalR);
    }
  }

  const span4Backups = alterState.movedNodes.filter((b) => b.spanIndex === 4);
  if (span4Backups.length > 0) {
    const arm1Seg = span4Backups[span4Backups.length - 1].segment;
    arm1Seg.point = arm1Pt.clone();
    arm1Seg.handleOut = currCtrl.subtract(arm1Pt).multiply(2 / 3);
  }

  const span5Backups = alterState.movedNodes.filter((b) => b.spanIndex === 5);
  if (span5Backups.length > 0) {
    const m = span5Backups.length;
    for (let k = 0; k < m; k++) {
      const waistSeg = span5Backups[k].segment;
      if (k === m - 1) {
        waistSeg.point = actualSideWaist.clone();
        waistSeg.handleIn = currCtrl.subtract(actualSideWaist).multiply(2 / 3);
        waistSeg.handleOut = new paper.Point(0, 0);
      } else {
        const tParam = (k + 1) / m;
        const pt = arm1Pt.multiply((1 - tParam) * (1 - tParam))
          .add(currCtrl.multiply(2 * (1 - tParam) * tParam))
          .add(actualSideWaist.multiply(tParam * tParam));
        waistSeg.point = pt;
        const tan = currCtrl.subtract(arm1Pt).multiply(2 * (1 - tParam))
          .add(actualSideWaist.subtract(currCtrl).multiply(2 * tParam));
        const segDist = actualSideWaist.subtract(arm1Pt).length / m;
        waistSeg.handleIn = tan.normalize().multiply(-segDist / 3);
        waistSeg.handleOut = tan.normalize().multiply(segDist / 3);
      }
    }
  }

  for (const backup of alterState.internalItemBackups) {
    const factor = Math.max(0, (backup.relX - 0.3) / 0.7);
    backup.item.position = backup.basePosition.add(waistDelta.multiply(factor * 0.5));
  }

  const displayTemplate: BustTemplate = {
    apex: apexPt.clone(),
    shoulderPoint: shoulderPt.clone(),
    armholePoint4: arm4Pt.clone(),
    armholePoint5: arm5Pt.clone(),
    armholePoint1: arm1Pt.clone(),
    armscyeSide: arm1Pt.clone(),
    waistPoint: waistPt.clone(),
    waistSide: actualSideWaist.clone(),
    waistCenter: cfWaist.clone(),
    waistSlashStart: cfWaist.clone(),
    waistSlashEnd: actualSideWaist.clone(),
    neckPoint: baseT.neckPoint.clone(),
    sideSeamControl: currCtrl.clone(),
  };

  drawBustTemplateHelpers(displayTemplate);
}
