import paper from "paper";
import * as Engine from "@/views/edit/engine";
import { BustPatternType, BustTemplate, ReconnectMethod, SpreadDirection, SpreadUnit } from "./types";
import { alterState, clearHelpers, getHelperGroup } from "./state";
import { detectBodiceOrientation, joinBoundaryPaths, parseLengthToPx, renderOriginalGhost } from "./utils";

export function setBustPatternType(type: BustPatternType) {
  alterState.bustPatternType = type;
}

export function proceedToWaistCut() {
  alterState.bustStep = "cut_waist";
  clearHelpers();
}

export function getWaistCutAngle(): number {
  const p1 = alterState.bustTemplate?.waistSlashStart || alterState.waistCutStart;
  const p2 = alterState.bustTemplate?.waistSlashEnd || alterState.waistCutEnd;
  if (!p1 || !p2) return 0;
  const delta = p2.subtract(p1);
  let deg = delta.angle;
  if (deg < 0) deg += 360;
  return Math.round(deg * 10) / 10;
}

export function setWaistCutAngle(newDeg: number) {
  const p1 = alterState.bustTemplate?.waistSlashStart || alterState.waistCutStart;
  const p2 = alterState.bustTemplate?.waistSlashEnd || alterState.waistCutEnd;
  if (!p1 || !p2) return;
  const length = p2.subtract(p1).length;
  const rad = (newDeg * Math.PI) / 180;
  const newP2 = new paper.Point(p1.x + length * Math.cos(rad), p1.y + length * Math.sin(rad));
  if (alterState.bustTemplate) {
    alterState.bustTemplate.waistSlashEnd = newP2.clone();
  }
  alterState.waistCutEnd = newP2.clone();
  refreshBustWorkflow();
}

export function drawWaistCutHelpers(p1: paper.Point, p2: paper.Point) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;
  const zoom = Engine.settings?.zoom || 1;

  clearHelpers();
  const hGroup = getHelperGroup();

  const line = new scope.Path.Line(p1, p2);
  line.strokeColor = new scope.Color("#ef4444");
  line.dashArray = [4, 4];
  line.strokeWidth = 1.5;
  line.strokeScaling = false;
  line.data = { isHelper: true };
  hGroup.addChild(line);

  const r = 7 / zoom;
  const handleStart = new scope.Path.Circle(p1, r);
  handleStart.fillColor = new scope.Color("#ffffff");
  handleStart.strokeColor = new scope.Color("#ef4444");
  handleStart.strokeWidth = 2;
  handleStart.strokeScaling = false;
  handleStart.data = { isHelper: true, isBustWaistHandle: "start" };
  hGroup.addChild(handleStart);

  const handleEnd = new scope.Path.Circle(p2, r);
  handleEnd.fillColor = new scope.Color("#ffffff");
  handleEnd.strokeColor = new scope.Color("#ef4444");
  handleEnd.strokeWidth = 2;
  handleEnd.strokeScaling = false;
  handleEnd.data = { isHelper: true, isBustWaistHandle: "end" };
  hGroup.addChild(handleEnd);

  const delta = p2.subtract(p1);
  let deg = delta.angle;
  if (deg < 0) deg += 360;
  const degText = `${Math.round(deg)}°`;

  const mid = p1.add(p2).multiply(0.5);
  const textPos = mid.add(new scope.Point(0, -12 / zoom));
  const label = new scope.PointText(textPos);
  label.content = `Waist Cut (${degText})`;
  label.fillColor = new scope.Color("#ef4444");
  label.fontSize = 11 / zoom;
  label.fontWeight = "bold";
  label.justification = "center";
  label.data = { isHelper: true };
  hGroup.addChild(label);
}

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

export function proceedToBustTemplate() {
  alterState.bustStep = "template";
  refreshBustWorkflow();
}

export function refreshBustWorkflow() {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;
  const wCenter = t.waistCenter || t.waistSlashStart;
  const wSide = t.waistSide || t.waistSlashEnd;
  const armscye = t.armscyeSide || t.armholePoint1;

  performWaistCut(wCenter, wSide, false);
  insertLandmarkNodesIntoPath();

  if (!alterState.baseBustTemplate || Math.abs(alterState.spreadAmount) < 1e-4) {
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
    armholePoint4 = new scope.Point(bounds.left + w * 0.08, bounds.top + h * 0.35);
    armholePoint5 = new scope.Point(bounds.left + w * 0.06, bounds.top + h * 0.50);
    armholePoint1 = new scope.Point(bounds.left + w * 0.05, bounds.top + h * 0.65);
    waistCenter = new scope.Point(bounds.right + w * 0.05, waistY);
    waistSide = new scope.Point(bounds.left - w * 0.05, waistY);
    sideSeamControl = new scope.Point(bounds.left + w * 0.02, bounds.top + h * 0.75);
  } else {
    apex = new scope.Point(bounds.left + w * 0.45, bounds.top + h * 0.55);
    waistPoint = new scope.Point(apex.x, waistY);
    neckPoint = new scope.Point(bounds.left + w * 0.25, bounds.top + h * 0.20);
    shoulderPoint = new scope.Point(bounds.left + w * 0.55, bounds.top + h * 0.05);
    armholePoint4 = new scope.Point(bounds.right - w * 0.08, bounds.top + h * 0.35);
    armholePoint5 = new scope.Point(bounds.right - w * 0.06, bounds.top + h * 0.50);
    armholePoint1 = new scope.Point(bounds.right - w * 0.05, bounds.top + h * 0.65);
    waistCenter = new scope.Point(bounds.left - w * 0.05, waistY);
    waistSide = new scope.Point(bounds.right + w * 0.05, waistY);
    sideSeamControl = new scope.Point(bounds.right - w * 0.02, bounds.top + h * 0.75);
  }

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
    armholePoint4 = offsetEdge(armholePoint4);
    armholePoint5 = offsetEdge(armholePoint5);
    armholePoint1 = offsetEdge(armholePoint1);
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
      t.armholePoint4 = offsetEdge(t.armholePoint4);
      t.armholePoint5 = offsetEdge(t.armholePoint5);
      t.armholePoint1 = offsetEdge(t.armholePoint1);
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

  const addLine = (pA: paper.Point, pB: paper.Point, col = "#2563eb", dash: number[] = [4, 4]) => {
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
  const armscyePt = t.armscyeSide || t.armholePoint1;

  // Bodice block guide overlay
  const isCfLeft = t.neckPoint.x <= armscyePt.x;
  const cfNeckY = t.neckPoint.y + Math.max(15, Math.abs(t.shoulderPoint.y - t.neckPoint.y) * 0.7);
  const cfNeck = new scope.Point(wCenter.x, cfNeckY);

  const blockOverlay = new scope.Path();
  blockOverlay.data = { isHelper: true, isBlockOverlay: true };
  blockOverlay.add(cfNeck);
  const neckControl = new scope.Point(t.neckPoint.x, cfNeck.y);
  blockOverlay.quadraticCurveTo(neckControl, t.neckPoint);
  blockOverlay.lineTo(t.shoulderPoint);

  const armholeCurve = new scope.Path([t.shoulderPoint, t.armholePoint4, t.armholePoint5, armscyePt]);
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

  blockOverlay.fillColor = new scope.Color("rgba(99, 102, 241, 0.22)");
  blockOverlay.strokeColor = null;
  blockOverlay.strokeWidth = 0;
  hGroup.addChild(blockOverlay);

  // Center front fold / line
  const cfLine = new scope.Path.Line(cfNeck, wCenter);
  cfLine.strokeColor = new scope.Color("#4f46e5");
  cfLine.strokeWidth = 1.5;
  cfLine.dashArray = [8, 4];
  cfLine.strokeScaling = false;
  cfLine.data = { isHelper: true };
  hGroup.addChild(cfLine);

  const cfMid = cfNeck.add(wCenter).multiply(0.5);
  const cfText = new scope.PointText(cfMid.add(new scope.Point(isCfLeft ? -10 / zoom : 10 / zoom, 0)));
  cfText.content = "CENTER FRONT / FOLD";
  cfText.fillColor = new scope.Color("#4f46e5");
  cfText.fontSize = 10 / zoom;
  cfText.fontFamily = "Inter, sans-serif";
  cfText.fontWeight = "bold";
  cfText.justification = isCfLeft ? "right" : "left";
  cfText.rotation = 90;
  cfText.data = { isHelper: true };
  hGroup.addChild(cfText);

  const chestCenter = t.apex.add(t.shoulderPoint).multiply(0.5);
  const blockTitle = new scope.PointText(chestCenter);
  blockTitle.content = "BODICE BLOCK TEMPLATE";
  blockTitle.fillColor = new scope.Color("rgba(99, 102, 241, 0.4)");
  blockTitle.fontSize = 13 / zoom;
  blockTitle.fontFamily = "Inter, sans-serif";
  blockTitle.fontWeight = "bold";
  blockTitle.justification = "center";
  blockTitle.data = { isHelper: true };
  hGroup.addChild(blockTitle);

  addLine(t.waistPoint, t.apex, "#2563eb");
  addLine(t.apex, armscyePt, "#2563eb");
  addLine(t.apex, t.shoulderPoint, "#7c3aed");
  addLine(t.apex, t.neckPoint, "#059669");

  // Lines 4 & 5: evenly spread along Line 2 (apex to shoulder) to the armhole
  const slice4Start = t.apex.multiply(1 / 3).add(t.shoulderPoint.multiply(2 / 3));
  addLine(slice4Start, t.armholePoint4, "#0891b2");

  const slice5Start = t.apex.multiply(2 / 3).add(t.shoulderPoint.multiply(1 / 3));
  addLine(slice5Start, t.armholePoint5, "#0891b2");

  // Side seam line with Bezier curve
  if (t.sideSeamControl) {
    const sideSeamLine = new scope.Path();
    sideSeamLine.add(armscyePt);
    sideSeamLine.quadraticCurveTo(t.sideSeamControl, wSide);
    sideSeamLine.strokeColor = new scope.Color("#8b5cf6");
    sideSeamLine.strokeWidth = 2;
    sideSeamLine.dashArray = [5, 3];
    sideSeamLine.strokeScaling = false;
    sideSeamLine.data = { isHelper: true };
    hGroup.addChild(sideSeamLine);

    const ctrlLine1 = new scope.Path.Line(armscyePt, t.sideSeamControl);
    ctrlLine1.strokeColor = new scope.Color("#c4b5fd");
    ctrlLine1.dashArray = [2, 2];
    ctrlLine1.strokeWidth = 1;
    ctrlLine1.strokeScaling = false;
    ctrlLine1.data = { isHelper: true };
    hGroup.addChild(ctrlLine1);

    const ctrlLine2 = new scope.Path.Line(wSide, t.sideSeamControl);
    ctrlLine2.strokeColor = new scope.Color("#c4b5fd");
    ctrlLine2.dashArray = [2, 2];
    ctrlLine2.strokeWidth = 1;
    ctrlLine2.strokeScaling = false;
    ctrlLine2.data = { isHelper: true };
    hGroup.addChild(ctrlLine2);
  }

  // Waist slash line
  const waistLine = new scope.Path.Line(wCenter, wSide);
  waistLine.strokeColor = new scope.Color("#ef4444");
  waistLine.dashArray = [4, 4];
  waistLine.strokeWidth = 1.5;
  waistLine.strokeScaling = false;
  waistLine.data = { isHelper: true };
  hGroup.addChild(waistLine);

  const delta = wSide.subtract(wCenter);
  let deg = delta.angle;
  if (deg < 0) deg += 360;
  const degText = `${Math.round(deg)}°`;

  const mid = wCenter.add(wSide).multiply(0.5);
  const waistLabel = new scope.PointText(mid.add(new scope.Point(0, -10 / zoom)));
  waistLabel.content = `Waist Slash (${degText})`;
  waistLabel.fillColor = new scope.Color("#ef4444");
  waistLabel.fontSize = 10 / zoom;
  waistLabel.fontFamily = "Inter, sans-serif";
  waistLabel.fontWeight = "bold";
  waistLabel.justification = "center";
  waistLabel.data = { isHelper: true };
  hGroup.addChild(waistLabel);

  const paths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);
  if (paths.length > 0 && alterState.bustSeamAllowancePx > 0) {
    paths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
    const outline = paths[0];
    const seamlinePts = [t.neckPoint, t.shoulderPoint, t.armholePoint4, t.armholePoint5, armscyePt];
    for (const pt of seamlinePts) {
      const loc = outline.getNearestLocation(pt);
      if (loc && loc.point.getDistance(pt) > 1) {
        const link = new scope.Path.Line(pt, loc.point);
        link.strokeColor = new scope.Color("#94a3b8");
        link.dashArray = [2, 2];
        link.strokeWidth = 1;
        link.strokeScaling = false;
        link.data = { isHelper: true };
        hGroup.addChild(link);
      }
    }
  }

  const addHandle = (
    pt: paper.Point,
    name: string,
    labelText: string,
    col: string,
    radius = 6.5,
    offset = new scope.Point(0, -12 / zoom)
  ) => {
    const r = radius / zoom;
    const c = new scope.Path.Circle(pt, r);
    c.fillColor = new scope.Color("#ffffff");
    c.strokeColor = new scope.Color(col);
    c.strokeWidth = 2;
    c.strokeScaling = false;
    c.data = { isHelper: true, isBustHandle: name };
    hGroup.addChild(c);

    const label = new scope.PointText(pt.add(offset));
    label.content = labelText;
    label.fillColor = new scope.Color(col);
    label.fontSize = 10 / zoom;
    label.fontFamily = "Inter, sans-serif";
    label.fontWeight = "bold";
    label.justification = "center";
    label.data = { isHelper: true };
    hGroup.addChild(label);

    return c;
  };

  addHandle(t.apex, "apex", "Apex / Bust Point", "#dc2626", 8, new scope.Point(0, -14 / zoom));
  addHandle(t.waistPoint, "waistPoint", "Waist Seam", "#2563eb", 6.5, new scope.Point(0, 16 / zoom));
  addHandle(armscyePt, "armscyeSide", "Armscye (Side)", "#2563eb", 6.5, new scope.Point(14 / zoom, 2 / zoom));
  if (t.sideSeamControl) {
    addHandle(t.sideSeamControl, "sideSeamControl", "Side Seam (Curve)", "#8b5cf6", 5.5, new scope.Point(14 / zoom, 0));
  }
  addHandle(t.shoulderPoint, "shoulderPoint", "Shoulder Hinge", "#7c3aed", 6.5, new scope.Point(0, -12 / zoom));
  addHandle(t.neckPoint, "neckPoint", "Neckline Hinge", "#059669", 6.5, new scope.Point(-10 / zoom, -12 / zoom));
  addHandle(t.armholePoint4, "armholePoint4", "Armhole (Upper Slice)", "#0891b2", 6.5, new scope.Point(14 / zoom, -8 / zoom));
  addHandle(t.armholePoint5, "armholePoint5", "Armhole (Mid Slice)", "#0891b2", 6.5, new scope.Point(14 / zoom, 2 / zoom));
  addHandle(wSide, "waistSide", "Waist (Side)", "#ef4444", 6.5, new scope.Point(0, 14 / zoom));
  addHandle(wCenter, "waistCenter", "Waist (Centre)", "#ef4444", 6.5, new scope.Point(0, 14 / zoom));
}

export function updateBustHandle(handleName: string, pt: paper.Point) {
  if (!alterState.bustTemplate) return;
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

    if (n - 1 > iArm1 + 1) {
      mainOutline.removeSegments(iArm1 + 1, n - 1);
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

  const vHingeToWaist = sideWaistPt.subtract(baseT.neckPoint);
  const cross = vHingeToWaist.x * waistDelta.y - vHingeToWaist.y * waistDelta.x;
  const rotSign = cross >= 0 ? 1 : -1;

  const armLength = Math.max(vHingeToWaist.length, 50);
  const totalAngleDeg = (amountPx / armLength) * (180 / Math.PI) * rotSign;

  const theta1 = totalAngleDeg * 0.25;
  const theta2 = totalAngleDeg * 0.25;
  const theta3 = totalAngleDeg * 0.25;
  const theta4 = totalAngleDeg * 0.25;

  const neckPt = baseT.neckPoint.clone();
  const shoulderPt = baseT.shoulderPoint.clone().rotate(theta1, neckPt);
  const arm4Pt = baseT.armholePoint4.clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt);
  const arm5Pt = baseT.armholePoint5.clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt);
  const arm1Pt = baseT.armholePoint1.clone().rotate(theta1, neckPt).rotate(theta2, shoulderPt).rotate(theta3, arm4Pt).rotate(theta4, arm5Pt);
  const waistPt = baseT.waistPoint.clone().add(waistDelta);
  const apexPt = baseT.apex.clone().add(waistDelta);
  t.waistPoint = waistPt.clone();
  t.apex = apexPt.clone();

  const baseArmscye = baseT.armscyeSide || baseT.armholePoint1;
  const baseWSide = baseT.waistSide || baseT.waistSlashEnd;
  const baseCtrl = baseT.sideSeamControl || baseArmscye.add(baseWSide).multiply(0.5);

  const baseCurve = new Engine.paperScope.Path({ insert: false });
  baseCurve.add(baseArmscye);
  baseCurve.quadraticCurveTo(baseCtrl, baseWSide);
  const origSideLen = baseCurve.length;

  const arm1Disp = arm1Pt.subtract(baseArmscye);
  const totalH = Math.max(sideWaistPt.y - baseArmscye.y, 20);
  const ctrlFactorY = Math.min(Math.max((baseCtrl.y - baseArmscye.y) / totalH, 0), 1);
  const waistOffsetForCtrl = alterState.reconnectMethod === "auto_smooth" ? new paper.Point(0, 0) : waistDelta;
  const ctrlDisp = arm1Disp.multiply(1 - ctrlFactorY).add(waistOffsetForCtrl.multiply(ctrlFactorY));
  const currCtrl = baseCtrl.add(ctrlDisp);
  const currWSide = baseWSide.add(waistDelta);

  const targetSideWaist = alterState.reconnectMethod === "auto_smooth"
    ? baseWSide
    : currWSide;

  const tempCurve = new Engine.paperScope.Path({ insert: false });
  tempCurve.add(arm1Pt);
  tempCurve.quadraticCurveTo(currCtrl, targetSideWaist);
  const currSideLen = tempCurve.length;
  tempCurve.remove();

  const cfPivot = cfWaistPt;
  const waistDist = sideWaistPt.x - cfPivot.x;
  let pivotAngleDeg = 0;
  if (Math.abs(waistDist) > 5) {
    const ratio = Math.max(-0.15, Math.min(0.15, (origSideLen - currSideLen) / waistDist));
    pivotAngleDeg = Math.asin(ratio) * (180 / Math.PI);
  }

  if (Math.abs(pivotAngleDeg) > 1e-4) {
    for (const backup of alterState.lowerItemBackups) {
      backup.item.rotate(pivotAngleDeg, cfPivot);
    }
  }

  const actualSideWaist = targetSideWaist.rotate(pivotAngleDeg, cfPivot);
  t.waistSide = actualSideWaist.clone();
  t.waistSlashEnd = actualSideWaist.clone();

  for (const backup of alterState.movedNodes) {
    const span = backup.spanIndex ?? 0;
    const seg = backup.segment;
    const baseP = backup.point.clone();
    const baseHIn = backup.handleIn.clone();
    const baseHOut = backup.handleOut.clone();

    if (span === 0) {
      continue;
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

  baseCurve.remove();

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
    waistCenter: (baseT.waistCenter || baseT.waistSlashStart).clone(),
    waistSlashStart: (baseT.waistCenter || baseT.waistSlashStart).clone(),
    waistSlashEnd: actualSideWaist.clone(),
    neckPoint: baseT.neckPoint.clone(),
    sideSeamControl: currCtrl.clone(),
  };

  drawBustTemplateHelpers(displayTemplate);
}
