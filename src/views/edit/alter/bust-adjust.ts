import paper from "paper";
import * as Engine from "@/views/edit/engine";
import { BustPatternType, BustTemplate, ReconnectMethod, SpreadDirection, SpreadUnit } from "./types";
import { alterState, clearHelpers, getHelperGroup } from "./state";
import { detectBodiceOrientation, formatFractionOrDecimal, joinBoundaryPaths, parseLengthToPx, renderOriginalGhost } from "./utils";
import { BustCutKey, cloneBustTemplate, ensureBustExtras, getBustVariant, hasBustCut, lerpAlong } from "./bust-variants";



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
      const strokeColor = item.strokeColor;
      const strokeWidth = item.strokeWidth;
      const strokeScaling = item.strokeScaling;
      const fillColor = item.fillColor;
      const children = [...(item as paper.CompoundPath).children];
      item.remove();
      for (const ch of children) {
        if (ch.className === "Path") {
          if (!ch.strokeColor && strokeColor) ch.strokeColor = strokeColor.clone();
          if (ch.strokeWidth === undefined && strokeWidth !== undefined) ch.strokeWidth = strokeWidth;
          if (ch.strokeScaling === undefined && strokeScaling !== undefined) ch.strokeScaling = strokeScaling;
          if (!ch.fillColor && fillColor) ch.fillColor = fillColor.clone();
          layer.addChild(ch);
          pathsToProcess.push(ch as paper.Path);
        }
      }
    } else if (item.className === "Path") {
      pathsToProcess.push(item as paper.Path);
    }
  }

  for (const p of pathsToProcess) {
    p.visible = true;
    if (!p.strokeColor) {
      p.strokeColor = new scope.Color("#000000");
      p.strokeWidth = 1;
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
          if (piece.firstSegment) piece.firstSegment.handleIn = new scope.Point(0, 0);
          if (piece.lastSegment) piece.lastSegment.handleOut = new scope.Point(0, 0);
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
      if (piece.firstSegment) piece.firstSegment.handleIn = new scope.Point(0, 0);
      if (piece.lastSegment) piece.lastSegment.handleOut = new scope.Point(0, 0);
      if (isLower(piece.bounds.center)) {
        lowerItems.push(piece);
      } else {
        upperItems.push(piece);
      }
    }
  }

  extendedLine.remove();

  const otherItems = layer.getItems({
    match: (i: paper.Item) =>
      !i.data?.isHelper &&
      i.name !== "fabricBoundary" &&
      i.className !== "Layer" &&
      i.className !== "Path" &&
      i.className !== "Shape" &&
      i.className !== "CompoundPath" &&
      i.parent === layer,
  });

  for (const item of otherItems) {
    if (isLower(item.bounds.center)) {
      lowerItems.push(item);
    } else {
      upperItems.push(item);
    }
  }

  for (const item of lowerItems) {
    item.opacity = 0.35;
    if (item instanceof scope.Path) {
      item.dashArray = [4, 4];
    }
  }

  for (const item of upperItems) {
    item.visible = true;
    if (item instanceof scope.Path) {
      if (!item.strokeColor) {
        item.strokeColor = new scope.Color("#000000");
        item.strokeWidth = 1;
      }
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
  for (const backup of alterState.movedNodes) {
    backup.segment.point = backup.point.clone();
    backup.segment.handleIn = backup.handleIn.clone();
    backup.segment.handleOut = backup.handleOut.clone();
  }
  for (const backup of alterState.lowerItemBackups) {
    if (backup.segments && backup.item instanceof Engine.paperScope.Path) {
      for (let i = 0; i < backup.segments.length; i++) {
        backup.item.segments[i].point = backup.segments[i].point.clone();
        backup.item.segments[i].handleIn = backup.segments[i].handleIn.clone();
        backup.item.segments[i].handleOut = backup.segments[i].handleOut.clone();
      }
    } else if (backup.item) {
      backup.item.position = backup.basePosition.clone();
    }
  }
  for (const backup of alterState.internalItemBackups) {
    if (backup.item) {
      backup.item.position = backup.basePosition.clone();
    }
  }
  const t = alterState.bustTemplate;
  const baseT = alterState.baseBustTemplate;
  const wCenter = baseT ? (baseT.waistCenter || baseT.waistSlashStart) : (t.waistCenter || t.waistSlashStart);
  const wSide = baseT ? (baseT.waistSide || baseT.waistSlashEnd) : (t.waistSide || t.waistSlashEnd);
  const armscye = baseT ? (baseT.armscyeSide || baseT.armholePoint1) : (t.armscyeSide || t.armholePoint1);

  ensureBustExtras(getBustVariant(alterState.bustPatternType), t);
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
      extraPoints: cloneBustTemplate(t).extraPoints,
    };
  } else if (!alterState.baseBustTemplate.extraPoints) {
    alterState.baseBustTemplate.extraPoints = cloneBustTemplate(t).extraPoints;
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
    apex = new scope.Point(bounds.right - w * 0.40, bounds.top + h * 0.56);
    waistPoint = new scope.Point(apex.x, waistY);
    neckPoint = new scope.Point(bounds.right - w * 0.15, bounds.top + h * 0.15);
    shoulderPoint = new scope.Point(bounds.right - w * 0.52, bounds.top + h * 0.03);
    armholePoint5 = new scope.Point(bounds.left + w * 0.28, bounds.top + h * 0.50);
    armholePoint4 = new scope.Point(bounds.left + w * 0.26, bounds.top + h * 0.25);
    armholePoint1 = new scope.Point(bounds.left + w * 0.05, bounds.top + h * 0.68);
    waistCenter = new scope.Point(bounds.right, waistY);
    waistSide = new scope.Point(bounds.left, waistY);
    sideSeamControl = armholePoint1.add(waistSide).multiply(0.5);
  } else {
    apex = new scope.Point(bounds.left + w * 0.40, bounds.top + h * 0.56);
    waistPoint = new scope.Point(apex.x, waistY);
    neckPoint = new scope.Point(bounds.left + w * 0.15, bounds.top + h * 0.15);
    shoulderPoint = new scope.Point(bounds.left + w * 0.52, bounds.top + h * 0.03);
    armholePoint5 = new scope.Point(bounds.right - w * 0.28, bounds.top + h * 0.50);
    armholePoint4 = new scope.Point(bounds.right - w * 0.26, bounds.top + h * 0.25);
    armholePoint1 = new scope.Point(bounds.right - w * 0.05, bounds.top + h * 0.68);
    waistCenter = new scope.Point(bounds.left, waistY);
    waistSide = new scope.Point(bounds.right, waistY);
    sideSeamControl = armholePoint1.add(waistSide).multiply(0.5);
  }

  const initCfNeckDrop = Math.max(28, Math.abs(neckPoint.y - shoulderPoint.y) * 0.65 + Math.abs(apex.y - neckPoint.y) * 0.16);
  const initCfNeckY = neckPoint.y + initCfNeckDrop;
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


  const armscyeSide = armholePoint1.clone();
  sideSeamControl = armscyeSide.add(waistSide).multiply(0.5);
  alterState.customSideSeamControl = null;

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

export function setBustPatternType(type: BustPatternType) {
  if (!alterState.bustTemplate || alterState.bustPatternType === type) return;
  if (alterState.baseBustTemplate) {
    alterState.bustTemplate = cloneBustTemplate(alterState.baseBustTemplate);
  }
  alterState.bustPatternType = type;
  alterState.customSideSeamControl = null;
  ensureBustExtras(getBustVariant(type), alterState.bustTemplate);
  alterState.baseBustTemplate = null;
  refreshBustWorkflow();
}

export function setBustSeamAllowance(val: string) {
  alterState.bustSeamAllowanceStr = val;
  alterState.bustSeamAllowancePx = parseLengthToPx(val, alterState.spreadUnit);
  if (Math.abs(alterState.spreadAmount) > 1e-4) {
    applyBustAdjust(alterState.spreadAmount);
  } else {
    drawBustTemplateHelpers();
  }
}

export function getBustSeamAllowanceValue(): number {
  const px = alterState.bustSeamAllowancePx;
  if (alterState.spreadUnit === "cm") {
    return Number(((px / 96) * 2.54).toFixed(2));
  }
  return Number((px / 96).toFixed(3));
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
  for (const p of Object.values(t.extraPoints || {})) p.x = 2 * centerX - p.x;
  t.waistSlashStart.x = 2 * centerX - t.waistSlashStart.x;
  t.waistSlashEnd.x = 2 * centerX - t.waistSlashEnd.x;
  alterState.waistCutStart = t.waistSlashStart.clone();
  alterState.waistCutEnd = t.waistSlashEnd.clone();

  alterState.baseBustTemplate = null;
  refreshBustWorkflow();
}

export function flipBustTemplateVertical() {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;

  const wCenter = t.waistCenter || t.waistSlashStart;
  const centerY = Engine.paperScope?.view?.bounds
    ? Engine.paperScope.view.bounds.center.y
    : (wCenter.y + t.shoulderPoint.y) / 2;

  t.apex.y = 2 * centerY - t.apex.y;
  t.waistPoint.y = 2 * centerY - t.waistPoint.y;
  t.armholePoint1.y = 2 * centerY - t.armholePoint1.y;
  if (t.armscyeSide) t.armscyeSide.y = 2 * centerY - t.armscyeSide.y;
  t.shoulderPoint.y = 2 * centerY - t.shoulderPoint.y;
  t.neckPoint.y = 2 * centerY - t.neckPoint.y;
  t.armholePoint4.y = 2 * centerY - t.armholePoint4.y;
  t.armholePoint5.y = 2 * centerY - t.armholePoint5.y;
  if (t.waistSide) t.waistSide.y = 2 * centerY - t.waistSide.y;
  if (t.waistCenter) t.waistCenter.y = 2 * centerY - t.waistCenter.y;
  if (t.sideSeamControl) t.sideSeamControl.y = 2 * centerY - t.sideSeamControl.y;
  for (const p of Object.values(t.extraPoints || {})) p.y = 2 * centerY - p.y;
  t.waistSlashStart.y = 2 * centerY - t.waistSlashStart.y;
  t.waistSlashEnd.y = 2 * centerY - t.waistSlashEnd.y;
  alterState.waistCutStart = t.waistSlashStart.clone();
  alterState.waistCutEnd = t.waistSlashEnd.clone();

  alterState.baseBustTemplate = null;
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
  for (const k of Object.keys(t.extraPoints || {})) t.extraPoints![k] = t.extraPoints![k].rotate(deg, center);
  t.waistSlashStart = t.waistSlashStart.rotate(deg, center);
  t.waistSlashEnd = t.waistSlashEnd.rotate(deg, center);
  alterState.waistCutStart = t.waistSlashStart.clone();
  alterState.waistCutEnd = t.waistSlashEnd.clone();

  alterState.baseBustTemplate = null;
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
  const cfNeckDrop = Math.max(28 / zoom, Math.abs(t.neckPoint.y - t.shoulderPoint.y) * 0.65 + Math.abs(t.apex.y - t.neckPoint.y) * 0.16);
  const cfNeckY = t.neckPoint.y + cfNeckDrop;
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
  const variant = getBustVariant(alterState.bustPatternType);

  if (!isAdjusted) {
    t.waistPoint = computeWaistPointFromCf(t.apex, cfNeck, wCenter, wSide);
    if (alterState.baseBustTemplate) {
      alterState.baseBustTemplate.waistPoint = t.waistPoint.clone();
    }
  }

  const lowerPaths = alterState.lowerSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);

  const formatLength = (lenPx: number): string => {
    if (alterState.spreadUnit === "cm") {
      return `${((lenPx / 96) * 2.54).toFixed(1)} cm`;
    }
    return `${(lenPx / 96).toFixed(2)} in`;
  };

  const addLineWithInfo = (
    p1: paper.Point,
    p2: paper.Point,
    col = purple,
    dash: number[] = [4, 4],
    showInfo = true,
    tParam = 0.5
  ) => {
    const line = addLine(p1, p2, col, dash);
    if (!showInfo) return line;

    const vec = p2.subtract(p1);
    const len = vec.length;
    if (len < 5) return line;

    let ang = Math.abs(vec.angle);
    if (ang > 180) ang = 360 - ang;

    const pos = p1.multiply(1 - tParam).add(p2.multiply(tParam));
    let norm = new scope.Point(-vec.y, vec.x).normalize(10 / zoom);
    if (isAdjusted && alterState.baseBustTemplate) {
      const baseApex = alterState.baseBustTemplate.apex;
      const t1 = pos.add(norm);
      const t2 = pos.subtract(norm);
      if (t1.getDistance(baseApex) < t2.getDistance(baseApex)) {
        norm = norm.multiply(-1);
      }
    }
    const labelPt = pos.add(norm);

    const textContent = `${formatLength(len)} • ${ang.toFixed(1)}°`;

    const halo = new scope.PointText(labelPt);
    halo.content = textContent;
    halo.strokeColor = new scope.Color("#ffffff");
    halo.strokeWidth = 3 / zoom;
    halo.fillColor = new scope.Color("#ffffff");
    halo.fontSize = 9 / zoom;
    halo.fontFamily = "Inter, sans-serif";
    halo.fontWeight = "bold";
    halo.justification = "center";
    halo.data = { isHelper: true };
    hGroup.addChild(halo);

    const txt = new scope.PointText(labelPt);
    txt.content = textContent;
    txt.fillColor = new scope.Color("#4c1d95");
    txt.fontSize = 9 / zoom;
    txt.fontFamily = "Inter, sans-serif";
    txt.fontWeight = "bold";
    txt.justification = "center";
    txt.data = { isHelper: true };
    hGroup.addChild(txt);

    return line;
  };

  const defaultSideSeamCtrl = armscyePt.add(wSide).multiply(0.5);
  const sideSeamCtrl = t.sideSeamControl || defaultSideSeamCtrl;

  if (!isAdjusted && variant.id === "dartless") {
    // Landmark setup guide overlay
    const shoulderDir = uSide.add(cfVec.multiply(0.38)).normalize();
    const arm4SideDist = t.armholePoint4.subtract(t.shoulderPoint).dot(uSide);
    const armLen = Math.max(
      t.shoulderPoint.getDistance(t.armholePoint4) * 0.75,
      (arm4SideDist + Math.max(20 / zoom, t.shoulderPoint.getDistance(t.armholePoint4) * 0.12)) / Math.max(0.1, shoulderDir.dot(uSide))
    );
    const neckEndLen = Math.max(
      t.shoulderPoint.getDistance(t.neckPoint) * 0.85,
      t.shoulderPoint.subtract(t.neckPoint).dot(shoulderDir.multiply(-1)) + 16 / zoom
    );
    const hpsPt = t.shoulderPoint.subtract(shoulderDir.multiply(neckEndLen));
    const shoulderArmholePt = t.shoulderPoint.add(shoulderDir.multiply(armLen));

    const templateOverlay = new scope.Path();
    templateOverlay.data = { isHelper: true, isBlockOverlay: true };
    templateOverlay.add(cfNeck);

    const neckCurve = new scope.Path([cfNeck, t.neckPoint, hpsPt]);
    neckCurve.smooth({ type: "catmull-rom", factor: 0.5 });
    if (neckCurve.firstSegment) {
      neckCurve.firstSegment.handleOut = uSide.multiply(cfNeck.getDistance(t.neckPoint) * 0.35);
    }
    for (let i = 1; i < neckCurve.segments.length; i++) {
      templateOverlay.segments.push(neckCurve.segments[i].clone());
    }
    neckCurve.remove();

    templateOverlay.lineTo(t.shoulderPoint);
    templateOverlay.lineTo(shoulderArmholePt);

    const armLowerVec = armscyePt.subtract(t.armholePoint5);
    const armScoopMid = t.armholePoint5.add(armscyePt).multiply(0.5);
    let perpInward = new scope.Point(-armLowerVec.y, armLowerVec.x);
    if (perpInward.dot(t.apex.subtract(armScoopMid)) < 0) {
      perpInward = perpInward.multiply(-1);
    }
    const scoopOffset = Math.max(16 / zoom, armLowerVec.length * 0.35);
    const armScoopPt = armScoopMid.add(perpInward.normalize(scoopOffset));

    const armholeCurve = new scope.Path([shoulderArmholePt, t.armholePoint4, t.armholePoint5, armScoopPt, armscyePt]);
    armholeCurve.smooth({ type: "catmull-rom", factor: 0.5 });
    for (let i = 1; i < armholeCurve.segments.length; i++) {
      templateOverlay.segments.push(armholeCurve.segments[i].clone());
    }
    armholeCurve.remove();

    templateOverlay.lineTo(wSide);
    templateOverlay.lineTo(wCenter);
    templateOverlay.lineTo(cfNeck);
    templateOverlay.closed = true;

    templateOverlay.fillColor = new scope.Color("rgba(126, 34, 206, 0.38)");
    templateOverlay.strokeColor = new scope.Color(purple);
    templateOverlay.strokeWidth = 1.2;
    templateOverlay.dashArray = [4, 4];
    templateOverlay.strokeScaling = false;
    hGroup.addChild(templateOverlay);
  }

  if (isAdjusted) {
    const sideSeamLine = new scope.Path();
    sideSeamLine.add(armscyePt);
    if (alterState.customSideSeamControl) {
      sideSeamLine.quadraticCurveTo(sideSeamCtrl, wSide);
      addLine(armscyePt, sideSeamCtrl, "rgba(126, 34, 206, 0.4)", [2, 2]);
      addLine(wSide, sideSeamCtrl, "rgba(126, 34, 206, 0.4)", [2, 2]);
    } else {
      sideSeamLine.lineTo(wSide);
    }
    sideSeamLine.strokeColor = new scope.Color(purple);
    sideSeamLine.strokeWidth = 1.2;
    sideSeamLine.dashArray = [4, 4];
    sideSeamLine.strokeScaling = false;
    sideSeamLine.data = { isHelper: true };
    hGroup.addChild(sideSeamLine);
  }

  // Slash line between waist centre and waist side
  addLineWithInfo(wCenter, wSide, purple, [4, 4], true);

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

  addLineWithInfo(t.apex, cfApexPt, purple, [3, 3], true);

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
  addLineWithInfo(t.apex, t.waistPoint, purple, [4, 4], true, isAdjusted ? 0.75 : 0.5);
  if (hasBustCut(variant, "shoulderPoint")) addLineWithInfo(t.apex, t.shoulderPoint, purple, [4, 4], true, isAdjusted ? 0.65 : 0.5);
  if (hasBustCut(variant, "neckPoint")) addLineWithInfo(t.apex, t.neckPoint, purple, [4, 4], true, isAdjusted ? 0.65 : 0.5);

  // Line from Armscye Upper to midpoint between Shoulder Centre and Bust Point
  const slice4Start = t.apex.add(t.shoulderPoint).multiply(0.5);
  if (hasBustCut(variant, "armholePoint4")) addLineWithInfo(slice4Start, t.armholePoint4, purple, [4, 4], true, isAdjusted ? 0.65 : 0.5);

  // Line from Armscye Centre directly to Bust Point
  addLineWithInfo(t.apex, t.armholePoint5, purple, [4, 4], true, isAdjusted ? 0.65 : 0.5);

  const saPx = alterState.bustSeamAllowancePx;
  const getHingeInfo = (pt: paper.Point, targetPt: paper.Point) => {
    let edgePt = pt.clone();
    if (upperPaths.length > 0) {
      const outline = upperPaths[0];
      const loc = outline.getNearestLocation(pt);
      if (loc && loc.point.getDistance(pt) < 80) {
        edgePt = loc.point.clone();
      }
    }
    if (saPx <= 0) {
      return { edgePt, hingePt: edgePt.clone() };
    }
    const dir = targetPt.subtract(edgePt);
    const len = dir.length;
    if (len < 1e-3) {
      return { edgePt, hingePt: edgePt.clone() };
    }
    const inset = Math.min(saPx, len * 0.7);
    const hingePt = edgePt.add(dir.normalize(inset));
    return { edgePt, hingePt };
  };

  const { edgePt: edgeNeck, hingePt: neckHinge } = getHingeInfo(t.neckPoint, t.apex);
  const { edgePt: edgeShoulder, hingePt: shoulderHinge } = getHingeInfo(t.shoulderPoint, t.apex);
  const { edgePt: edgeArm4, hingePt: arm4Hinge } = getHingeInfo(t.armholePoint4, slice4Start);
  const { edgePt: edgeArm5, hingePt: arm5Hinge } = getHingeInfo(t.armholePoint5, t.apex);

  if (saPx > 0) {
    const addHingeMarker = (hingePt: paper.Point, edgePt: paper.Point, targetPt: paper.Point) => {
      const dir = targetPt.subtract(edgePt);
      if (dir.length < 1e-3) return;
      const norm = new scope.Point(-dir.y, dir.x).normalize(8 / zoom);
      const tick = new scope.Path.Line(hingePt.subtract(norm), hingePt.add(norm));
      tick.strokeColor = new scope.Color(purple);
      tick.strokeWidth = 1.5;
      tick.strokeScaling = false;
      tick.data = { isHelper: true };
      hGroup.addChild(tick);

      const dot = new scope.Path.Circle(hingePt, 3.5 / zoom);
      dot.fillColor = new scope.Color("#ffffff");
      dot.strokeColor = new scope.Color(purple);
      dot.strokeWidth = 1.5;
      dot.strokeScaling = false;
      dot.data = { isHelper: true };
      hGroup.addChild(dot);

      const labelPt = hingePt.add(norm.multiply(1.5));
      const halo = new scope.PointText(labelPt);
      halo.content = "SA";
      halo.strokeColor = new scope.Color("#ffffff");
      halo.strokeWidth = 3 / zoom;
      halo.fillColor = new scope.Color("#ffffff");
      halo.fontSize = 8 / zoom;
      halo.fontFamily = "Inter, sans-serif";
      halo.fontWeight = "bold";
      halo.justification = "center";
      halo.data = { isHelper: true };
      hGroup.addChild(halo);

      const txt = new scope.PointText(labelPt);
      txt.content = "SA";
      txt.fillColor = new scope.Color("#4c1d95");
      txt.fontSize = 8 / zoom;
      txt.fontFamily = "Inter, sans-serif";
      txt.fontWeight = "bold";
      txt.justification = "center";
      txt.data = { isHelper: true };
      hGroup.addChild(txt);
    };

    if (hasBustCut(variant, "neckPoint")) addHingeMarker(neckHinge, edgeNeck, t.apex);
    if (hasBustCut(variant, "shoulderPoint")) addHingeMarker(shoulderHinge, edgeShoulder, t.apex);
    if (hasBustCut(variant, "armholePoint4")) addHingeMarker(arm4Hinge, edgeArm4, slice4Start);
    addHingeMarker(arm5Hinge, edgeArm5, t.apex);
  }

  // Show overlap (SBA) or spread (FBA) wedges through the cut divisions
  if (isAdjusted && alterState.baseBustTemplate) {
    const baseT = alterState.baseBustTemplate;
    const wedgeColor = isRemove ? new scope.Color("rgba(109, 40, 217, 0.45)") : new scope.Color("#ffffff");

    // Line 3 wedge (BP to Neckline)
    if (hasBustCut(variant, "neckPoint") && baseT.apex.getDistance(t.apex) > 1) {
      const wedge3 = new scope.Path([neckHinge, baseT.apex, t.apex]);
      wedge3.closed = true;
      wedge3.fillColor = wedgeColor;
      wedge3.strokeColor = new scope.Color(purple);
      wedge3.strokeWidth = 1;
      wedge3.dashArray = [2, 2];
      wedge3.data = { isHelper: true };
      hGroup.addChild(wedge3);
    }

    // Line 2 wedge (BP to Shoulder)
    if (hasBustCut(variant, "shoulderPoint") && baseT.apex.getDistance(t.apex) > 1) {
      const wedge2 = new scope.Path([shoulderHinge, baseT.apex, t.apex]);
      wedge2.closed = true;
      wedge2.fillColor = wedgeColor;
      wedge2.strokeColor = new scope.Color(purple);
      wedge2.strokeWidth = 1;
      wedge2.dashArray = [2, 2];
      wedge2.data = { isHelper: true };
      hGroup.addChild(wedge2);
    }

    // Armscye upper slice wedge (hinging at midpoint of shoulder to apex line)
    const baseSlice4Start = baseT.apex.add(baseT.shoulderPoint).multiply(0.5);
    if (hasBustCut(variant, "armholePoint4") && baseSlice4Start.getDistance(slice4Start) > 0.5) {
      const wedge4 = new scope.Path([arm4Hinge, baseSlice4Start, slice4Start]);
      wedge4.closed = true;
      wedge4.fillColor = wedgeColor;
      wedge4.strokeColor = new scope.Color(purple);
      wedge4.strokeWidth = 1;
      wedge4.dashArray = [2, 2];
      wedge4.data = { isHelper: true };
      hGroup.addChild(wedge4);
    }

    // Armscye centre slice wedge (hinging at bust point)
    if (baseT.apex.getDistance(t.apex) > 0.5) {
      const wedge5 = new scope.Path([arm5Hinge, baseT.apex, t.apex]);
      wedge5.closed = true;
      wedge5.fillColor = wedgeColor;
      wedge5.strokeColor = new scope.Color(purple);
      wedge5.strokeWidth = 1;
      wedge5.dashArray = [2, 2];
      wedge5.data = { isHelper: true };
      hGroup.addChild(wedge5);
    }

    const amountPx = alterState.spreadUnit === "cm" ? (alterState.spreadAmount / 2.54) * 96 : alterState.spreadAmount * 96;
    const cfWaistPtHelper = alterState.cfWaistPoint || (isCfLeft
      ? new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y)
      : new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y));
    const sideWaistPtHelper = alterState.sideWaistPoint || (isCfLeft
      ? new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y)
      : new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y));
    const waistVecHelper = sideWaistPtHelper.subtract(cfWaistPtHelper);
    const waistDirHelper = waistVecHelper.length > 1e-4 ? waistVecHelper.normalize() : new paper.Point(isCfLeft ? 1 : -1, 0);
    const waistDeltaHelper = isRemove ? waistDirHelper.multiply(-amountPx) : waistDirHelper.multiply(amountPx);
    const vHingeToWaistHelper = sideWaistPtHelper.subtract(baseT[variant.lengthRef]);
    const crossHelper = vHingeToWaistHelper.x * waistDeltaHelper.y - vHingeToWaistHelper.y * waistDeltaHelper.x;
    const rotSignHelper = crossHelper >= 0 ? 1 : -1;
    const armLengthHelper = Math.max(vHingeToWaistHelper.length, 50);
    const totalAngleDegHelper = (amountPx / armLengthHelper) * (180 / Math.PI) * rotSignHelper;

    for (const def of variant.extras) {
      const basePt = baseT.extraPoints?.[def.key];
      if (!basePt || def.rides !== "side") continue;
      const upperDartPt = basePt.rotate(totalAngleDegHelper, arm5Hinge);
      const lowerDartPt = basePt.add(waistDeltaHelper);

      if (upperDartPt.getDistance(lowerDartPt) > 0.5) {
        const dartWedge = new scope.Path([t.apex, upperDartPt, lowerDartPt]);
        dartWedge.closed = true;
        dartWedge.fillColor = wedgeColor;
        dartWedge.strokeColor = new scope.Color(purple);
        dartWedge.strokeWidth = 1;
        dartWedge.dashArray = [2, 2];
        dartWedge.data = { isHelper: true };
        hGroup.addChild(dartWedge);

        const formattedAmount = formatFractionOrDecimal(alterState.spreadAmount, alterState.spreadUnit);
        const overlapText = `${formattedAmount} ${alterState.spreadUnit} ${isRemove ? "Overlap" : "Spread"}`;
        const lbl = new scope.PointText(dartWedge.bounds.center);
        lbl.content = overlapText;
        lbl.fillColor = isRemove ? new scope.Color("#ffffff") : new scope.Color(purple);
        lbl.fontSize = 10 / zoom;
        lbl.fontFamily = "Inter, sans-serif";
        lbl.fontWeight = "bold";
        lbl.justification = "center";
        lbl.data = { isHelper: true };
        hGroup.addChild(lbl);
      }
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

      const formattedAmount = formatFractionOrDecimal(alterState.spreadAmount, alterState.spreadUnit);
      const overlapText = `${formattedAmount} ${alterState.spreadUnit} ${isRemove ? "Overlap" : "Spread"}`;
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

  addHandle(t.apex, "apex", "Bust Point", purple, 8.5, new scope.Point(0, -14 / zoom));
  if (hasBustCut(variant, "shoulderPoint")) addHandle(t.shoulderPoint, "shoulderPoint", "Shoulder Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
  if (hasBustCut(variant, "neckPoint")) addHandle(t.neckPoint, "neckPoint", "Neckline Centre", purple, 6.5, new scope.Point(0, -14 / zoom));
  if (hasBustCut(variant, "armholePoint4")) addHandle(t.armholePoint4, "armholePoint4", "Armscye Upper", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(t.armholePoint5, "armholePoint5", variant.id === "dartless" ? "Armscye Centre" : "Armscye Cut", purple, 6.5, new scope.Point(0, -14 / zoom));
  for (const def of variant.extras) {
    const pt = t.extraPoints?.[def.key];
    if (!pt) continue;
    const basePt = alterState.baseBustTemplate?.extraPoints?.[def.key] || pt;
    if (isAdjusted && alterState.baseBustTemplate && def.rides === "side") {
      const bT = alterState.baseBustTemplate;
      const amountPx = alterState.spreadUnit === "cm" ? (alterState.spreadAmount / 2.54) * 96 : alterState.spreadAmount * 96;
      const isCfL = bT.neckPoint.x <= bT.armholePoint1.x;
      const cfW = alterState.cfWaistPoint || (isCfL
        ? new paper.Point(bT.neckPoint.x, bT.waistPoint.y)
        : new paper.Point(bT.neckPoint.x, bT.waistPoint.y));
      const sideW = alterState.sideWaistPoint || (isCfL
        ? new paper.Point(bT.armholePoint1.x, bT.waistPoint.y)
        : new paper.Point(bT.armholePoint1.x, bT.waistPoint.y));
      const wV = sideW.subtract(cfW);
      const wD = wV.length > 1e-4 ? wV.normalize() : new paper.Point(isCfL ? 1 : -1, 0);
      const wDelta = isRemove ? wD.multiply(-amountPx) : wD.multiply(amountPx);
      const vH = sideW.subtract(bT[variant.lengthRef]);
      const cr = vH.x * wDelta.y - vH.y * wDelta.x;
      const rSign = cr >= 0 ? 1 : -1;
      const aLen = Math.max(vH.length, 50);
      const deg = (amountPx / aLen) * (180 / Math.PI) * rSign;
      const upperDartPt = basePt.rotate(deg, arm5Hinge);
      const lowerDartPt = basePt.add(wDelta);

      addLineWithInfo(t.apex, upperDartPt, purple, [4, 4], false);
      addLineWithInfo(t.apex, lowerDartPt, purple, [4, 4], false);

      if (def.dart) {
        const dist = alterState.spreadUnit === "cm" ? (5 / 2.54) * 96 : 2 * 96;
        const midCut = upperDartPt.add(lowerDartPt).multiply(0.5);
        const dir = midCut.subtract(t.apex);
        if (dir.length > 1e-3) {
          const dp = t.apex.add(dir.normalize(Math.min(dist, dir.length * 0.9)));
          const mark = new scope.Path.RegularPolygon(dp, 4, 5 / zoom);
          mark.fillColor = new scope.Color(purple);
          mark.strokeColor = new scope.Color("#ffffff");
          mark.strokeWidth = 1;
          mark.strokeScaling = false;
          mark.data = { isHelper: true };
          hGroup.addChild(mark);

          const leg1 = new scope.Path.Line(dp, upperDartPt);
          leg1.strokeColor = new scope.Color(purple);
          leg1.strokeWidth = 1.5;
          leg1.strokeScaling = false;
          leg1.data = { isHelper: true };
          hGroup.addChild(leg1);

          const leg2 = new scope.Path.Line(dp, lowerDartPt);
          leg2.strokeColor = new scope.Color(purple);
          leg2.strokeWidth = 1.5;
          leg2.strokeScaling = false;
          leg2.data = { isHelper: true };
          hGroup.addChild(leg2);

          const lbl = new scope.PointText(dp.add(new scope.Point(0, 14 / zoom)));
          lbl.content = `New dart point`;
          lbl.fillColor = new scope.Color("#4c1d95");
          lbl.fontSize = 9 / zoom;
          lbl.fontFamily = "Inter, sans-serif";
          lbl.fontWeight = "bold";
          lbl.justification = "center";
          lbl.data = { isHelper: true };
          hGroup.addChild(lbl);
        }
      }
    } else {
      addLineWithInfo(pt, t.apex, purple, [6, 3], false);
    }
    addHandle(pt, def.key, def.label, purple, 5.5, new scope.Point(0, -14 / zoom));
  }
  addHandle(armscyePt, "armscyeSide", "Armscye Side", purple, 6.5, new scope.Point(0, -14 / zoom));
  if (isAdjusted) {
    addHandle(sideSeamCtrl, "sideSeamControl", "Side Seam Curve", purple, 5.5, new scope.Point(0, -14 / zoom));
  }
  addHandle(wSide, "waistSide", "Waist Side", purple, 6.5, new scope.Point(0, -14 / zoom));
  addHandle(wCenter, "waistCenter", "Waist Centre", purple, 6.5, new scope.Point(0, -14 / zoom));

  const textItems = hGroup.children.filter((c): c is paper.PointText => c instanceof scope.PointText);
  for (const item of textItems) {
    item.bringToFront();
  }
}

export function updateBustHandle(handleName: string, pt: paper.Point) {
  if (!alterState.bustTemplate) return;
  if (handleName === "sideSeamControl") {
    alterState.customSideSeamControl = pt.clone();
    alterState.bustTemplate.sideSeamControl = pt.clone();
    applyBustAdjust(alterState.spreadAmount);
    return;
  }
  const extras = alterState.bustTemplate.extraPoints;
  if (extras && handleName in extras) {
    const t0 = alterState.bustTemplate;
    const b = alterState.baseBustTemplate;
    const def = getBustVariant(alterState.bustPatternType).extras.find((e) => e.key === handleName);
    extras[handleName] = pt.clone();
    if (b?.extraPoints) {
      if (def && alterState.spreadAmount > 1e-4) {
        // Dragged on the adjusted piece: map back onto the original edge.
        const [a1, b1, a0, b0] = def.rides === "side"
          ? [t0.armscyeSide || t0.armholePoint1, t0.waistSide, b.armscyeSide || b.armholePoint1, b.waistSide]
          : [t0.waistCenter, t0.waistSide, b.waistCenter, b.waistSide];
        const edge = b1.subtract(a1);
        const r = edge.length > 1e-3 ? pt.subtract(a1).dot(edge) / (edge.length * edge.length) : 0;
        b.extraPoints[handleName] = lerpAlong(a0, b0, r);
      } else {
        b.extraPoints[handleName] = pt.clone();
      }
    }
    applyBustAdjust(alterState.spreadAmount);
    return;
  }
  alterState.customSideSeamControl = null;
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
    const cfNDrop = Math.max(28, Math.abs(t.neckPoint.y - t.shoulderPoint.y) * 0.65 + Math.abs(t.apex.y - t.neckPoint.y) * 0.16);
    const cfNY = t.neckPoint.y + cfNDrop;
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
      logBustLandmarkLocations();
      return;
    }
    refreshBustWorkflow();
    logBustLandmarkLocations();
  }
}

export function getBustLandmarkLocations() {
  const t = alterState.bustTemplate;
  if (!t || !Engine.paperScope) return null;

  const scope = Engine.paperScope;
  const alteredLayer = alterState.alteredLayerName
    ? scope.project?.layers.find((l) => l.name === alterState.alteredLayerName)
    : null;
  const layer = alteredLayer || scope.project?.activeLayer;
  const origLayer = alterState.originalLayerName
    ? scope.project?.layers.find((l) => l.name === alterState.originalLayerName)
    : null;
  const bounds = origLayer?.bounds || layer.bounds;
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;

  const w = bounds.width;
  const h = bounds.height;

  const calcRel = (pt: paper.Point | null | undefined) => {
    if (!pt) return null;
    return {
      x: Number(pt.x.toFixed(1)),
      y: Number(pt.y.toFixed(1)),
      relX: Number(((pt.x - bounds.left) / w).toFixed(3)),
      relY: Number(((pt.y - bounds.top) / h).toFixed(3)),
    };
  };

  return {
    bounds: {
      left: Number(bounds.left.toFixed(1)),
      top: Number(bounds.top.toFixed(1)),
      width: Number(w.toFixed(1)),
      height: Number(h.toFixed(1)),
    },
    apex: calcRel(t.apex),
    neckPoint: calcRel(t.neckPoint),
    shoulderPoint: calcRel(t.shoulderPoint),
    armholePoint4: calcRel(t.armholePoint4),
    armholePoint5: calcRel(t.armholePoint5),
    armscyeSide: calcRel(t.armscyeSide || t.armholePoint1),
    waistSide: calcRel(t.waistSide || t.waistSlashEnd),
    waistCenter: calcRel(t.waistCenter || t.waistSlashStart),
    sideSeamControl: t.sideSeamControl ? calcRel(t.sideSeamControl) : null,
  };
}

export function logBustLandmarkLocations() {
  const locs = getBustLandmarkLocations();
  if (!locs) return;
  console.log("Bust Landmark Locations (Relative to Bodice Bounds):\n", JSON.stringify(locs, null, 2));
}

if (typeof window !== "undefined") {
  (window as any).getBustLandmarkLocations = getBustLandmarkLocations;
  (window as any).printBustLandmarks = logBustLandmarkLocations;
}

function insertLandmarkNodesIntoPath() {
  if (!alterState.bustTemplate || !Engine.paperScope) return;
  const t = alterState.bustTemplate;
  const variant = getBustVariant(alterState.bustPatternType);
  const landmarks: Array<{ key: string; pt: paper.Point; isCut: boolean }> = [
    ...variant.cuts.map((c) => ({ key: c.key as string, pt: (t as any)[c.key], isCut: true })),
    { key: "armholePoint1", pt: t.armholePoint1, isCut: false },
  ];
  for (const def of variant.extras) {
    if (def.rides === "side" && t.extraPoints?.[def.key]) {
      landmarks.push({ key: def.key, pt: t.extraPoints[def.key], isCut: true });
    }
  }

  const paths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof Engine.paperScope.Path);
  if (paths.length === 0) return;
  paths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
  const mainOutline = paths[0];
  const saPx = alterState.bustSeamAllowancePx;

  if (!mainOutline.closed && mainOutline.segments.length > 1) {
    const wCenter = t.waistCenter || t.waistSlashStart;
    const d0 = mainOutline.firstSegment.point.getDistance(wCenter);
    const dn = mainOutline.lastSegment.point.getDistance(wCenter);
    if (d0 > dn) {
      mainOutline.reverse();
    }
  }

  for (const lm of landmarks) {
    const loc = mainOutline.getNearestLocation(lm.pt);
    if (!loc) continue;

    let seg1: paper.Segment | null = null;
    if (loc.segment && loc.point.getDistance(loc.segment.point) < 8) {
      seg1 = loc.segment;
    } else if (mainOutline.firstSegment.point.getDistance(loc.point) < 8) {
      seg1 = mainOutline.firstSegment;
    } else if (mainOutline.lastSegment.point.getDistance(loc.point) < 8) {
      seg1 = mainOutline.lastSegment;
    } else {
      seg1 = mainOutline.divideAt(loc);
    }
    if (!seg1) {
      seg1 = loc.segment || mainOutline.segments[loc.index];
    }

    if (seg1) {
      if (lm.isCut) {
        const seg2 = mainOutline.insert(seg1.index + 1, new Engine.paperScope.Segment(seg1.point.clone()));
        seg2.handleOut = seg1.handleOut.clone();
        seg1.handleOut = new Engine.paperScope.Point(0, 0);
        seg2.handleIn = new Engine.paperScope.Point(0, 0);

        seg1.data = { ...(seg1.data || {}), bustCut: `${lm.key}_end` };
        seg2.data = { ...(seg2.data || {}), bustCut: `${lm.key}_start` };
      } else {
        seg1.data = { ...(seg1.data || {}), bustCut: lm.key };
      }
    }

    if (t.extraPoints && lm.key in t.extraPoints) {
      t.extraPoints[lm.key] = loc.point.clone();
    } else {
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

  const rawArm1 = getNearestIndex(t.armholePoint1);
  const cfWaistPt = segs[0].point.clone();
  const sideWaistPt = segs[n - 1].point.clone();

  const variant = getBustVariant(alterState.bustPatternType);
  if (variant.id === "dartless" && Math.abs(alterState.spreadAmount) > 1e-4 && rawArm1 >= Math.floor(n / 2) && n - 2 >= rawArm1 + 1) {
    mainOutline.removeSegments(rawArm1 + 1, n - 2);
  }

  const cuts = variant.cuts;
  const sideCuts = variant.extras.filter((e) => e.rides === "side");
  let span = 0;
  for (let i = 0; i < mainOutline.segments.length; i++) {
    const seg = mainOutline.segments[i];
    alterState.movedNodes.push({
      segment: seg,
      point: seg.point.clone(),
      handleIn: seg.handleIn.clone(),
      handleOut: seg.handleOut.clone(),
      spanIndex: span,
    });

    const cutIdx = cuts.findIndex((c) => seg.data?.bustCut === `${c.key}_end`);
    if (cutIdx >= 0) {
      span = cutIdx + 1;
    } else {
      const sideCutIdx = sideCuts.findIndex((c) => seg.data?.bustCut === `${c.key}_end`);
      if (sideCutIdx >= 0) {
        span = cuts.length + 1 + sideCutIdx;
      } else if (variant.id === "dartless" && (seg.data?.bustCut === "armholePoint1" || i === rawArm1)) {
        span = cuts.length + 1;
      }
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
      if (item.firstSegment) item.firstSegment.handleIn = new Engine.paperScope.Point(0, 0);
      if (item.lastSegment) item.lastSegment.handleOut = new Engine.paperScope.Point(0, 0);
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
    alterState.customSideSeamControl = null;
    t.waistPoint = baseT.waistPoint.clone();
    t.apex = baseT.apex.clone();
    t.waistSide = (baseT.waistSide || baseT.waistSlashEnd).clone();
    t.waistSlashEnd = (baseT.waistSide || baseT.waistSlashEnd).clone();
    t.neckPoint = baseT.neckPoint.clone();
    t.shoulderPoint = baseT.shoulderPoint.clone();
    t.armholePoint4 = baseT.armholePoint4.clone();
    t.armholePoint5 = baseT.armholePoint5.clone();
    t.waistCenter = (baseT.waistCenter || baseT.waistSlashStart).clone();
    t.waistSlashStart = t.waistCenter.clone();
    if (baseT.extraPoints) t.extraPoints = cloneBustTemplate(baseT).extraPoints;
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

  const variant = getBustVariant(alterState.bustPatternType);
  const cuts = variant.cuts;
  const vHingeToWaist = sideWaistPt.subtract(baseT[variant.lengthRef]);
  const cross = vHingeToWaist.x * waistDelta.y - vHingeToWaist.y * waistDelta.x;
  const rotSign = cross >= 0 ? 1 : -1;

  const armLength = Math.max(vHingeToWaist.length, 50);
  const totalAngleDeg = (amountPx / armLength) * (180 / Math.PI) * rotSign;

  const thetas = cuts.map(() => totalAngleDeg / cuts.length);

  const saPx = alterState.bustSeamAllowancePx;
  const getHinge = (edgePt: paper.Point, targetPt: paper.Point) => {
    if (saPx <= 0) return edgePt.clone();
    const dir = targetPt.subtract(edgePt);
    const len = dir.length;
    if (len < 1e-3) return edgePt.clone();
    const inset = Math.min(saPx, len * 0.7);
    return edgePt.add(dir.normalize(inset));
  };

  const baseSlice4Start = baseT.apex.add(baseT.shoulderPoint).multiply(0.5);
  const H: paper.Point[] = [];
  // Rotate a base point through the first `count` cuts, each about its own (already rotated) hinge.
  const rotateChain = (pt: paper.Point, count: number) => {
    let p = pt.clone();
    for (let i = 0; i < count; i++) p = p.rotate(thetas[i], H[i]);
    return p;
  };
  cuts.forEach((c, k) => {
    const target = c.hingeToward === "slice4" ? baseSlice4Start : baseT.apex;
    H.push(rotateChain(getHinge(baseT[c.key], target), k));
  });

  const landmarkPt = (key: BustCutKey) => {
    const k = cuts.findIndex((c) => c.key === key);
    return k < 0 ? baseT[key].clone() : rotateChain(baseT[key], k);
  };
  const neckPt = landmarkPt("neckPoint");
  const shoulderPt = landmarkPt("shoulderPoint");
  const arm4Pt = landmarkPt("armholePoint4");
  const arm5Pt = landmarkPt("armholePoint5");
  const arm1Pt = rotateChain(baseT.armscyeSide || baseT.armholePoint1, cuts.length);

  t.neckPoint = neckPt.clone();
  t.shoulderPoint = shoulderPt.clone();
  t.armholePoint4 = arm4Pt.clone();
  t.armholePoint5 = arm5Pt.clone();
  t.armholePoint1 = arm1Pt.clone();
  if (t.armscyeSide) t.armscyeSide = arm1Pt.clone();

  const baseArmscye = baseT.armscyeSide || baseT.armholePoint1;
  const baseWSide = baseT.waistSide || baseT.waistSlashEnd;
  const baseCtrl = baseT.sideSeamControl || baseArmscye.add(baseWSide).multiply(0.5);
  const origSideLen = baseArmscye.getDistance(baseWSide);

  const arm1Disp = arm1Pt.subtract(baseArmscye);
  const totalH = Math.max(sideWaistPt.y - baseArmscye.y, 20);
  const ctrlFactorY = Math.min(Math.max((baseCtrl.y - baseArmscye.y) / totalH, 0), 1);
  const waistOffsetForCtrl = alterState.reconnectMethod === "straight" ? waistDelta : new paper.Point(0, 0);
  const ctrlDisp = arm1Disp.multiply(1 - ctrlFactorY).add(waistOffsetForCtrl.multiply(ctrlFactorY));

  const expectedDeltaY = (amountPx * 0.5) * (direction === "remove" ? -1 : 1);
  const cfShift = new paper.Point(0, expectedDeltaY);

  const actualSideWaist = alterState.reconnectMethod === "straight" ? baseWSide.add(waistDelta) : baseWSide.clone();
  t.waistSide = actualSideWaist.clone();
  t.waistSlashEnd = actualSideWaist.clone();

  const defaultCtrl = arm1Pt.add(actualSideWaist).multiply(0.5);
  const currCtrl = alterState.customSideSeamControl
    ? alterState.customSideSeamControl.clone()
    : defaultCtrl;

  const baseCf = baseT.waistCenter || baseT.waistSlashStart;
  const cfWaist = baseCf.add(cfShift);
  t.waistCenter = cfWaist.clone();
  t.waistSlashStart = cfWaist.clone();

  const apexPt = baseT.apex.clone().add(waistDelta);
  const waistPt = baseT.waistPoint.clone().add(waistDelta);

  t.waistPoint = waistPt.clone();
  t.apex = apexPt.clone();

  // Reattach the chunk under the waistline maintaining total side seam length
  let currSideLen: number;
  if (alterState.customSideSeamControl) {
    const currCurve = new Engine.paperScope.Path({ insert: false });
    currCurve.add(arm1Pt);
    currCurve.quadraticCurveTo(currCtrl, actualSideWaist);
    currSideLen = currCurve.length;
    currCurve.remove();
  } else {
    currSideLen = arm1Pt.getDistance(actualSideWaist);
  }

  const deltaSideLen = currSideLen - origSideLen;

  let sideTan = alterState.customSideSeamControl
    ? actualSideWaist.subtract(currCtrl)
    : actualSideWaist.subtract(arm1Pt);
  if (sideTan.length < 1e-3) {
    sideTan = actualSideWaist.subtract(arm1Pt);
  }
  const sideDir = sideTan.length > 1e-3 ? sideTan.normalize() : new paper.Point(0, 1);
  const sTarget = actualSideWaist.subtract(sideDir.multiply(deltaSideLen));
  const cTarget = cfWaist;

  const cfDisp = cTarget.subtract(baseCf);
  const sideDisp = sTarget.subtract(baseWSide);
  const cfX = cfWaistPt ? cfWaistPt.x : baseCf.x;
  const sideX = baseWSide.x;
  const wDistX = sideX - cfX;

  const getTetherDisp = (pt: paper.Point) => {
    let proj = 0;
    if (Math.abs(wDistX) > 1e-4) {
      proj = (pt.x - cfX) / wDistX;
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
      if (backup.item.firstSegment) backup.item.firstSegment.handleIn = new Engine.paperScope.Point(0, 0);
      if (backup.item.lastSegment) backup.item.lastSegment.handleOut = new Engine.paperScope.Point(0, 0);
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
    } else if (span <= cuts.length) {
      seg.point = rotateChain(baseP, span);
      const totalR = thetas.slice(0, span).reduce((a, b) => a + b, 0);
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(totalR);
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(totalR);
    } else if (variant.id !== "dartless") {
      seg.point = baseP.add(waistDelta);
    }
  }

  if (variant.id === "dartless") {
    const lastCutBackups = alterState.movedNodes.filter((b) => b.spanIndex === cuts.length);
    if (lastCutBackups.length > 0) {
      const arm1Seg = lastCutBackups[lastCutBackups.length - 1].segment;
      arm1Seg.point = arm1Pt.clone();
      if (alterState.customSideSeamControl) {
        arm1Seg.handleOut = currCtrl.subtract(arm1Pt).multiply(2 / 3);
      } else {
        arm1Seg.handleOut = new paper.Point(0, 0);
      }
    }

    const span5Backups = alterState.movedNodes.filter((b) => b.spanIndex === cuts.length + 1);
    if (span5Backups.length > 0) {
      const m = span5Backups.length;
      for (let k = 0; k < m; k++) {
        const waistSeg = span5Backups[k].segment;
        if (k === m - 1) {
          waistSeg.point = actualSideWaist.clone();
          if (alterState.customSideSeamControl) {
            waistSeg.handleIn = currCtrl.subtract(actualSideWaist).multiply(2 / 3);
          } else {
            waistSeg.handleIn = new paper.Point(0, 0);
          }
          waistSeg.handleOut = new paper.Point(0, 0);
        } else {
          const tParam = (k + 1) / m;
          if (alterState.customSideSeamControl) {
            const pt = arm1Pt.multiply((1 - tParam) * (1 - tParam))
              .add(currCtrl.multiply(2 * (1 - tParam) * tParam))
              .add(actualSideWaist.multiply(tParam * tParam));
            waistSeg.point = pt;
            const tan = currCtrl.subtract(arm1Pt).multiply(2 * (1 - tParam))
              .add(actualSideWaist.subtract(currCtrl).multiply(2 * tParam));
            const segDist = actualSideWaist.subtract(arm1Pt).length / m;
            waistSeg.handleIn = tan.normalize().multiply(-segDist / 3);
            waistSeg.handleOut = tan.normalize().multiply(segDist / 3);
          } else {
            waistSeg.point = arm1Pt.multiply(1 - tParam).add(actualSideWaist.multiply(tParam));
            waistSeg.handleIn = new paper.Point(0, 0);
            waistSeg.handleOut = new paper.Point(0, 0);
          }
        }
      }
    }
  }

  const getUpperDisp = (pt: paper.Point): paper.Point => {
    const cps: Array<{ p: paper.Point; d: paper.Point }> = [
      { p: baseT.neckPoint, d: neckPt.subtract(baseT.neckPoint) },
      { p: baseT.shoulderPoint, d: shoulderPt.subtract(baseT.shoulderPoint) },
      { p: baseT.armholePoint4, d: arm4Pt.subtract(baseT.armholePoint4) },
      { p: baseT.armholePoint5, d: arm5Pt.subtract(baseT.armholePoint5) },
      { p: baseArmscye, d: arm1Disp },
      { p: baseCtrl, d: currCtrl.subtract(baseCtrl) },
      { p: baseWSide, d: actualSideWaist.subtract(baseWSide) },
      { p: baseCf, d: cfShift },
      { p: new paper.Point(baseCf.x, (baseT.neckPoint.y + baseT.apex.y) * 0.5), d: new paper.Point(0, 0) },
      { p: baseT.apex, d: waistDelta },
      { p: baseT.waistPoint, d: waistDelta },
    ];

    let wSum = 0;
    let dispX = 0;
    let dispY = 0;

    for (const cp of cps) {
      const dx = pt.x - cp.p.x;
      const dy = pt.y - cp.p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1e-4) {
        return cp.d.clone();
      }
      const w = 1 / d2;
      wSum += w;
      dispX += cp.d.x * w;
      dispY += cp.d.y * w;
    }

    return wSum > 0 ? new paper.Point(dispX / wSum, dispY / wSum) : new paper.Point(0, 0);
  };

  for (const backup of alterState.internalItemBackups) {
    const disp = getUpperDisp(backup.basePosition);
    backup.item.position = backup.basePosition.add(disp);
  }

  const displayExtras: Record<string, paper.Point> = {};
  for (const def of variant.extras) {
    const basePt = baseT.extraPoints?.[def.key];
    if (!basePt) continue;
    if (def.rides === "side") {
      displayExtras[def.key] = basePt.add(waistDelta);
    } else {
      const [a0, b0, a1, b1] = [baseCf, baseWSide, cfWaist, actualSideWaist];
      const edge = b0.subtract(a0);
      const r = edge.length > 1e-3 ? basePt.subtract(a0).dot(edge) / (edge.length * edge.length) : 0;
      displayExtras[def.key] = lerpAlong(a1, b1, r);
    }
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
    extraPoints: displayExtras,
  };

  drawBustTemplateHelpers(displayTemplate);
}
