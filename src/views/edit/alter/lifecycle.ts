import paper from "paper";
import * as Engine from "@/views/edit/engine";
import { AlterMode } from "./types";
import { alterState, clearHelpers } from "./state";
import { initBustTemplate, refreshBustWorkflow } from "./bust-adjust";
import { applySpread, performSlash } from "./slash-spread";

export function startAlteration(mode: AlterMode) {
  cancelAlteration();
  if (!Engine.paperScope || !Engine.paperScope.project) return;

  const activeLayer = Engine.getActiveLayer();
  if (!activeLayer || activeLayer.name === "Background" || Engine.isLayerLocked(activeLayer)) return;

  if (activeLayer.data?.isAlteredLayer || activeLayer.name.endsWith(" (Altered)")) {
    reopenAlteration(activeLayer);
    return;
  }

  Engine.pushHistory();

  alterState.mode = mode;
  alterState.originalLayerName = activeLayer.name;
  alterState.hiddenLayerNames = [];

  // Hide all other layers
  for (const layer of Engine.paperScope.project.layers) {
    if (layer.name !== "Background" && layer !== activeLayer && layer.visible) {
      layer.visible = false;
      alterState.hiddenLayerNames.push(layer.name);
    }
  }

  // Create a duplicated layer appended with " (Altered)"
  const alteredLayer = new Engine.paperScope.Layer();
  alteredLayer.name = `${activeLayer.name} (Altered)`;

  for (const item of activeLayer.children) {
    if (!item.data?.isHelper && item.name !== "fabricBoundary") {
      const cloned = item.clone({ insert: false });
      alteredLayer.addChild(cloned);
    }
  }

  // Hide the original layer so only the preview layer is visible
  activeLayer.visible = false;
  alterState.alteredLayerName = alteredLayer.name;
  Engine.settings.activeLayerName = alteredLayer.name;

  if (mode === "slash_spread") {
    alterState.slashSpreadStep = "slash";
    Engine.settings.activeTool = "alter";
  } else if (mode === "bust_adjustment") {
    alterState.bustPatternType = "dartless";
    alterState.bustStep = "adjust";
    alterState.waistCutStart = null;
    alterState.waistCutEnd = null;
    alterState.bustTemplate = null;
    alterState.baseBustTemplate = null;
    alterState.reconnectMethod = "auto_smooth";
    alterState.upperSectionItems = [];
    alterState.lowerSectionItems = [];
    alterState.spreadAmount = 0;
    alterState.spreadUnit = "in";
    alterState.spreadDirection = "add";
    alterState.showOriginalPiece = true;
    Engine.settings.activeTool = "alter";
    initBustTemplate();
  }
}

export function startBustAdjustment() {
  startAlteration("bust_adjustment");
}

export function cancelAlteration() {
  if (alterState.mode === "none") return;

  clearHelpers();

  if (Engine.paperScope && Engine.paperScope.project) {
    if (alterState.alteredLayerName) {
      const alteredLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.alteredLayerName
      );
      if (alteredLayer) alteredLayer.remove();
    }

    if (alterState.originalLayerName) {
      const origLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.originalLayerName
      );
      if (origLayer) {
        origLayer.visible = true;
        Engine.settings.activeLayerName = origLayer.name;
      }
    }

    for (const name of alterState.hiddenLayerNames) {
      const layer = Engine.paperScope.project.layers.find((l) => l.name === name);
      if (layer) layer.visible = true;
    }
  }

  alterState.mode = "none";
  alterState.slashSpreadStep = "slash";
  alterState.slashStart = null;
  alterState.slashEnd = null;
  alterState.originalLayerName = null;
  alterState.alteredLayerName = null;
  alterState.hiddenLayerNames = [];
  alterState.splitSideA = [];
  alterState.splitSideB = [];
  alterState.movedNodes = [];
  alterState.internalItemBackups = [];
  alterState.currentSpreadAngle = 0;
  alterState.currentSpreadTranslation = null;

  alterState.bustStep = "select_type";
  alterState.waistCutStart = null;
  alterState.waistCutEnd = null;
  alterState.bustTemplate = null;
  alterState.baseBustTemplate = null;
  alterState.showOriginalPiece = false;
  alterState.upperSectionItems = [];
  alterState.lowerSectionItems = [];

  Engine.settings.activeTool = "select";
}

export function commitAlteration() {
  if (alterState.mode === "none") return;

  clearHelpers();

  if (Engine.paperScope && Engine.paperScope.project) {
    for (const name of alterState.hiddenLayerNames) {
      const layer = Engine.paperScope.project.layers.find((l) => l.name === name);
      if (layer) layer.visible = true;
    }

    if (alterState.alteredLayerName) {
      const alteredLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.alteredLayerName
      );
      if (alteredLayer) {
        alteredLayer.visible = true;
        Engine.settings.activeLayerName = alteredLayer.name;
        alteredLayer.data = {
          ...(alteredLayer.data || {}),
          isAlteredLayer: true,
          alterationRecord: {
            type: "slash_spread",
            originalLayerName: alterState.originalLayerName,
            spreadAmount: alterState.spreadAmount,
            spreadUnit: alterState.spreadUnit,
            spreadDirection: alterState.spreadDirection,
            spreadType: alterState.spreadType,
            slashMethod: alterState.slashMethod,
            slashStart: alterState.slashStart ? { x: alterState.slashStart.x, y: alterState.slashStart.y } : null,
            slashEnd: alterState.slashEnd ? { x: alterState.slashEnd.x, y: alterState.slashEnd.y } : null,
          },
        };
      }
    }
  }

  Engine.pushHistory();
  Engine.saveSettings();

  alterState.mode = "none";
  alterState.slashSpreadStep = "slash";
  alterState.slashStart = null;
  alterState.slashEnd = null;
  alterState.originalLayerName = null;
  alterState.alteredLayerName = null;
  alterState.hiddenLayerNames = [];
  alterState.splitSideA = [];
  alterState.splitSideB = [];
  alterState.movedNodes = [];
  alterState.currentSpreadAngle = 0;
  alterState.currentSpreadTranslation = null;

  Engine.settings.activeTool = "select";
}

export function commitBustAlteration() {
  if (alterState.mode !== "bust_adjustment") return;
  clearHelpers();

  const scope = Engine.paperScope;
  if (scope && scope.project) {
    for (const item of alterState.lowerSectionItems) {
      item.opacity = 1;
      if (item instanceof scope.Path) {
        item.dashArray = [];
      }
    }

    if (alterState.reconnectMethod === "auto_smooth") {
      const uPaths = alterState.upperSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);
      const lPaths = alterState.lowerSectionItems.filter((i): i is paper.Path => i instanceof scope.Path);

      const upper = uPaths.sort((a, b) => b.segments.length - a.segments.length)[0];
      const lower = lPaths.sort((a, b) => b.segments.length - a.segments.length)[0];

      if (upper && lower && upper.segments.length > 1 && lower.segments.length > 1) {
        const sideWaistPt = alterState.bustTemplate?.waistSide || alterState.sideWaistPoint || upper.bounds.bottomRight;

        const uLastDist = upper.lastSegment.point.getDistance(sideWaistPt);
        const uFirstDist = upper.firstSegment.point.getDistance(sideWaistPt);
        const uSideIsLast = uLastDist < uFirstDist;

        if (!uSideIsLast) {
          upper.reverse();
        }

        const lLastDist = lower.lastSegment.point.getDistance(sideWaistPt);
        const lFirstDist = lower.firstSegment.point.getDistance(sideWaistPt);
        const lSideIsLast = lLastDist < lFirstDist;

        if (lSideIsLast) {
          lower.reverse();
        }

        const lSidePt = lower.firstSegment.point.clone();
        const startIdx = upper.lastSegment.point.getDistance(lSidePt) < 8 ? 1 : 0;
        for (let i = startIdx; i < lower.segments.length; i++) {
          upper.add(lower.segments[i].clone());
        }
        if (upper.lastSegment.point.getDistance(upper.firstSegment.point) < 8) {
          upper.removeSegment(upper.segments.length - 1);
        }
        upper.closed = true;
        lower.remove();
      }
    } else {
      const alteredLayer = alterState.alteredLayerName
        ? scope.project.layers.find((l) => l.name === alterState.alteredLayerName)
        : scope.project.activeLayer;

      if (alteredLayer) {
        for (const upper of alterState.upperSectionItems) {
          if (upper instanceof scope.Path) {
            for (const lower of alterState.lowerSectionItems) {
              if (lower instanceof scope.Path) {
                const pairs = [
                  { p1: upper.firstSegment?.point, p2: lower.firstSegment?.point },
                  { p1: upper.firstSegment?.point, p2: lower.lastSegment?.point },
                  { p1: upper.lastSegment?.point, p2: lower.firstSegment?.point },
                  { p1: upper.lastSegment?.point, p2: lower.lastSegment?.point },
                ];
                for (const pair of pairs) {
                  if (pair.p1 && pair.p2) {
                    const dist = pair.p1.getDistance(pair.p2);
                    if (dist > 1 && dist < 50) {
                      const bridge = new scope.Path.Line(pair.p1, pair.p2);
                      bridge.strokeColor = upper.strokeColor || new scope.Color("#000000");
                      bridge.strokeWidth = upper.strokeWidth || 1;
                      bridge.strokeScaling = false;
                      alteredLayer.addChild(bridge);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    for (const name of alterState.hiddenLayerNames) {
      const layer = scope.project.layers.find((l) => l.name === name);
      if (layer) layer.visible = true;
    }

    if (alterState.alteredLayerName) {
      const alteredLayer = scope.project.layers.find((l) => l.name === alterState.alteredLayerName);
      if (alteredLayer) {
        alteredLayer.visible = true;
        Engine.settings.activeLayerName = alteredLayer.name;
        alteredLayer.data = {
          ...(alteredLayer.data || {}),
          isAlteredLayer: true,
          alterationRecord: {
            type: "bust_adjustment",
            originalLayerName: alterState.originalLayerName,
            spreadAmount: alterState.spreadAmount,
            spreadUnit: alterState.spreadUnit,
            spreadDirection: alterState.spreadDirection,
            reconnectMethod: alterState.reconnectMethod,
            bustSeamAllowanceStr: alterState.bustSeamAllowanceStr,
            bustSeamAllowancePx: alterState.bustSeamAllowancePx,
            waistCutStart: alterState.baseBustTemplate?.waistCenter ? { x: alterState.baseBustTemplate.waistCenter.x, y: alterState.baseBustTemplate.waistCenter.y } : (alterState.waistCutStart ? { x: alterState.waistCutStart.x, y: alterState.waistCutStart.y } : null),
            waistCutEnd: alterState.baseBustTemplate?.waistSide ? { x: alterState.baseBustTemplate.waistSide.x, y: alterState.baseBustTemplate.waistSide.y } : (alterState.waistCutEnd ? { x: alterState.waistCutEnd.x, y: alterState.waistCutEnd.y } : null),
            baseBustTemplate: alterState.baseBustTemplate ? {
              apex: { x: alterState.baseBustTemplate.apex.x, y: alterState.baseBustTemplate.apex.y },
              waistPoint: { x: alterState.baseBustTemplate.waistPoint.x, y: alterState.baseBustTemplate.waistPoint.y },
              armscyeSide: alterState.baseBustTemplate.armscyeSide ? { x: alterState.baseBustTemplate.armscyeSide.x, y: alterState.baseBustTemplate.armscyeSide.y } : null,
              armholePoint1: { x: alterState.baseBustTemplate.armholePoint1.x, y: alterState.baseBustTemplate.armholePoint1.y },
              shoulderPoint: { x: alterState.baseBustTemplate.shoulderPoint.x, y: alterState.baseBustTemplate.shoulderPoint.y },
              neckPoint: { x: alterState.baseBustTemplate.neckPoint.x, y: alterState.baseBustTemplate.neckPoint.y },
              armholePoint4: { x: alterState.baseBustTemplate.armholePoint4.x, y: alterState.baseBustTemplate.armholePoint4.y },
              armholePoint5: { x: alterState.baseBustTemplate.armholePoint5.x, y: alterState.baseBustTemplate.armholePoint5.y },
              waistSide: alterState.baseBustTemplate.waistSide ? { x: alterState.baseBustTemplate.waistSide.x, y: alterState.baseBustTemplate.waistSide.y } : null,
              waistCenter: alterState.baseBustTemplate.waistCenter ? { x: alterState.baseBustTemplate.waistCenter.x, y: alterState.baseBustTemplate.waistCenter.y } : null,
              waistSlashStart: { x: alterState.baseBustTemplate.waistSlashStart.x, y: alterState.baseBustTemplate.waistSlashStart.y },
              waistSlashEnd: { x: alterState.baseBustTemplate.waistSlashEnd.x, y: alterState.baseBustTemplate.waistSlashEnd.y },
              sideSeamControl: alterState.baseBustTemplate.sideSeamControl ? { x: alterState.baseBustTemplate.sideSeamControl.x, y: alterState.baseBustTemplate.sideSeamControl.y } : null,
            } : null,
            bustTemplate: alterState.bustTemplate ? {
              apex: { x: alterState.bustTemplate.apex.x, y: alterState.bustTemplate.apex.y },
              waistPoint: { x: alterState.bustTemplate.waistPoint.x, y: alterState.bustTemplate.waistPoint.y },
              armscyeSide: alterState.bustTemplate.armscyeSide ? { x: alterState.bustTemplate.armscyeSide.x, y: alterState.bustTemplate.armscyeSide.y } : null,
              armholePoint1: { x: alterState.bustTemplate.armholePoint1.x, y: alterState.bustTemplate.armholePoint1.y },
              shoulderPoint: { x: alterState.bustTemplate.shoulderPoint.x, y: alterState.bustTemplate.shoulderPoint.y },
              neckPoint: { x: alterState.bustTemplate.neckPoint.x, y: alterState.bustTemplate.neckPoint.y },
              armholePoint4: { x: alterState.bustTemplate.armholePoint4.x, y: alterState.bustTemplate.armholePoint4.y },
              armholePoint5: { x: alterState.bustTemplate.armholePoint5.x, y: alterState.bustTemplate.armholePoint5.y },
              waistSide: alterState.bustTemplate.waistSide ? { x: alterState.bustTemplate.waistSide.x, y: alterState.bustTemplate.waistSide.y } : null,
              waistCenter: alterState.bustTemplate.waistCenter ? { x: alterState.bustTemplate.waistCenter.x, y: alterState.bustTemplate.waistCenter.y } : null,
              waistSlashStart: { x: alterState.bustTemplate.waistSlashStart.x, y: alterState.bustTemplate.waistSlashStart.y },
              waistSlashEnd: { x: alterState.bustTemplate.waistSlashEnd.x, y: alterState.bustTemplate.waistSlashEnd.y },
              sideSeamControl: alterState.bustTemplate.sideSeamControl ? { x: alterState.bustTemplate.sideSeamControl.x, y: alterState.bustTemplate.sideSeamControl.y } : null,
            } : null,
          },
        };
      }
    }
  }

  Engine.pushHistory();
  Engine.saveSettings();

  alterState.mode = "none";
  alterState.bustStep = "select_type";
  alterState.waistCutStart = null;
  alterState.waistCutEnd = null;
  alterState.bustTemplate = null;
  alterState.baseBustTemplate = null;
  alterState.showOriginalPiece = false;
  alterState.upperSectionItems = [];
  alterState.lowerSectionItems = [];
  alterState.originalLayerName = null;
  alterState.alteredLayerName = null;
  alterState.hiddenLayerNames = [];
  alterState.movedNodes = [];
  alterState.internalItemBackups = [];
  alterState.lowerItemBackups = [];

  Engine.settings.activeTool = "select";
}

export function revertAlteration(targetLayer?: paper.Layer) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;
  const layer = targetLayer || Engine.getActiveLayer();
  if (!layer) return;

  const record = layer.data?.alterationRecord;
  const origName = record?.originalLayerName || layer.name.replace(/ \(Altered\)$/, "");
  const origLayer = scope.project.layers.find((l) => l.name === origName);

  if (origLayer) {
    origLayer.visible = true;
    Engine.settings.activeLayerName = origLayer.name;
    layer.remove();
    Engine.pushHistory();
    Engine.saveSettings();
  }
}

export function reopenAlteration(targetLayer?: paper.Layer) {
  cancelAlteration();
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;

  const layer = targetLayer || Engine.getActiveLayer();
  if (!layer) return;

  const record = layer.data?.alterationRecord;
  const origName = record?.originalLayerName || layer.name.replace(/ \(Altered\)$/, "");
  const origLayer = scope.project.layers.find((l) => l.name === origName && l !== layer);

  if (!origLayer) return;

  Engine.pushHistory();

  layer.remove();

  alterState.hiddenLayerNames = [];
  for (const l of scope.project.layers) {
    if (l.name !== "Background" && l !== origLayer && l.visible) {
      l.visible = false;
      alterState.hiddenLayerNames.push(l.name);
    }
  }

  const alteredLayer = new scope.Layer();
  alteredLayer.name = `${origName} (Altered)`;
  for (const item of origLayer.children) {
    if (!item.data?.isHelper && item.name !== "fabricBoundary") {
      alteredLayer.addChild(item.clone({ insert: false, deep: true }));
    }
  }
  origLayer.visible = false;

  alterState.originalLayerName = origName;
  alterState.alteredLayerName = alteredLayer.name;
  Engine.settings.activeLayerName = alteredLayer.name;
  Engine.settings.activeTool = "alter";

  const mode = record?.type || "bust_adjustment";
  alterState.mode = mode;

  if (mode === "bust_adjustment") {
    alterState.bustPatternType = "dartless";
    alterState.bustStep = "adjust";
    alterState.showOriginalPiece = true;
    alterState.spreadAmount = record?.spreadAmount ?? 0;
    alterState.spreadUnit = record?.spreadUnit ?? "in";
    alterState.spreadDirection = record?.spreadDirection ?? "add";
    alterState.reconnectMethod = record?.reconnectMethod ?? "auto_smooth";
    alterState.bustSeamAllowanceStr = record?.bustSeamAllowanceStr ?? "5/8 in";
    alterState.bustSeamAllowancePx = record?.bustSeamAllowancePx ?? (5 / 8) * 96;

    if (record?.waistCutStart && record?.waistCutEnd) {
      alterState.waistCutStart = new scope.Point(record.waistCutStart.x, record.waistCutStart.y);
      alterState.waistCutEnd = new scope.Point(record.waistCutEnd.x, record.waistCutEnd.y);
    }

    const templateSource = record?.baseBustTemplate || record?.bustTemplate;
    if (templateSource) {
      const bt = templateSource;
      const p = (ptObj: { x: number; y: number } | null | undefined) =>
        ptObj ? new scope.Point(ptObj.x, ptObj.y) : null;
      const parsedBase = {
        apex: p(bt.apex)!,
        waistPoint: p(bt.waistPoint)!,
        armscyeSide: p(bt.armscyeSide) || p(bt.armholePoint1)!,
        armholePoint1: p(bt.armholePoint1)!,
        shoulderPoint: p(bt.shoulderPoint)!,
        neckPoint: p(bt.neckPoint)!,
        armholePoint4: p(bt.armholePoint4)!,
        armholePoint5: p(bt.armholePoint5)!,
        waistSide: p(bt.waistSide) || p(bt.waistSlashEnd)!,
        waistCenter: p(bt.waistCenter) || p(bt.waistSlashStart)!,
        waistSlashStart: p(bt.waistSlashStart)!,
        waistSlashEnd: p(bt.waistSlashEnd)!,
        sideSeamControl: p(bt.sideSeamControl) || p(bt.waistSide)!,
      };
      alterState.baseBustTemplate = {
        apex: parsedBase.apex.clone(),
        waistPoint: parsedBase.waistPoint.clone(),
        armscyeSide: parsedBase.armscyeSide.clone(),
        armholePoint1: parsedBase.armholePoint1.clone(),
        shoulderPoint: parsedBase.shoulderPoint.clone(),
        neckPoint: parsedBase.neckPoint.clone(),
        armholePoint4: parsedBase.armholePoint4.clone(),
        armholePoint5: parsedBase.armholePoint5.clone(),
        waistSide: parsedBase.waistSide.clone(),
        waistCenter: parsedBase.waistCenter.clone(),
        waistSlashStart: parsedBase.waistSlashStart.clone(),
        waistSlashEnd: parsedBase.waistSlashEnd.clone(),
        sideSeamControl: parsedBase.sideSeamControl ? parsedBase.sideSeamControl.clone() : parsedBase.armscyeSide.add(parsedBase.waistSide).multiply(0.5),
      };
      alterState.bustTemplate = {
        apex: parsedBase.apex.clone(),
        waistPoint: parsedBase.waistPoint.clone(),
        armscyeSide: parsedBase.armscyeSide.clone(),
        armholePoint1: parsedBase.armholePoint1.clone(),
        shoulderPoint: parsedBase.shoulderPoint.clone(),
        neckPoint: parsedBase.neckPoint.clone(),
        armholePoint4: parsedBase.armholePoint4.clone(),
        armholePoint5: parsedBase.armholePoint5.clone(),
        waistSide: parsedBase.waistSide.clone(),
        waistCenter: parsedBase.waistCenter.clone(),
        waistSlashStart: parsedBase.waistSlashStart.clone(),
        waistSlashEnd: parsedBase.waistSlashEnd.clone(),
        sideSeamControl: parsedBase.sideSeamControl ? parsedBase.sideSeamControl.clone() : parsedBase.armscyeSide.add(parsedBase.waistSide).multiply(0.5),
      };
      alterState.waistCutStart = parsedBase.waistCenter.clone();
      alterState.waistCutEnd = parsedBase.waistSide.clone();
      refreshBustWorkflow();
    } else {
      initBustTemplate();
    }
  } else if (mode === "slash_spread") {
    alterState.slashSpreadStep = "spread";
    alterState.spreadAmount = record?.spreadAmount ?? 0;
    alterState.spreadUnit = record?.spreadUnit ?? "in";
    alterState.spreadDirection = record?.spreadDirection ?? "add";
    alterState.spreadType = record?.spreadType ?? "pivot";
    alterState.slashMethod = record?.slashMethod ?? "move_nodes";
    if (record?.slashStart && record?.slashEnd) {
      performSlash(
        new scope.Point(record.slashStart.x, record.slashStart.y),
        new scope.Point(record.slashEnd.x, record.slashEnd.y)
      );
      applySpread(alterState.spreadAmount);
    }
  }
}
