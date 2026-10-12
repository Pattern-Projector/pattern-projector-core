import paper from "paper";
import * as Engine from "@/views/edit/engine";

export type AlterMode = "none" | "slash_spread" | "bust_adjustment";
export type SlashSpreadStep = "select" | "slash" | "spread";
export type SpreadType = "pivot" | "parallel";
export type SpreadUnit = "in" | "cm";
export type SpreadDirection = "add" | "remove";
export type SlashMethod = "move_nodes" | "cut";
export type BustPatternType = "dartless" | "darted" | "princess";
export type BustStep = "select_type" | "cut_waist" | "template" | "adjust";
export type ReconnectMethod = "auto_smooth" | "bridge_segment";

export interface BustTemplate {
  apex: paper.Point;
  waistPoint: paper.Point;
  armholePoint1: paper.Point;
  shoulderPoint: paper.Point;
  neckPoint: paper.Point;
  armholePoint4: paper.Point;
  armholePoint5: paper.Point;
}

export interface AlterNodeBackup {
  segment: paper.Segment;
  point: paper.Point;
  handleIn: paper.Point;
  handleOut: paper.Point;
  spanIndex?: number;
}

export interface AlterState {
  mode: AlterMode;
  slashSpreadStep: SlashSpreadStep;
  spreadType: SpreadType;
  spreadAmount: number;
  spreadUnit: SpreadUnit;
  spreadDirection: SpreadDirection;
  slashMethod: SlashMethod;

  // Active items and transforms
  originalLayerName: string | null;
  alteredLayerName: string | null;
  hiddenLayerNames: string[];
  slashStart: paper.Point | null;
  slashEnd: paper.Point | null;
  splitSideA: paper.Item[];
  splitSideB: paper.Item[];
  movedNodes: AlterNodeBackup[];
  currentSpreadAngle: number;
  currentSpreadTranslation: paper.Point | null;

  // Bust adjustment state
  bustPatternType: BustPatternType;
  bustStep: BustStep;
  waistCutStart: paper.Point | null;
  waistCutEnd: paper.Point | null;
  reconnectMethod: ReconnectMethod;
  bustTemplate: BustTemplate | null;
  baseBustTemplate: BustTemplate | null;
  showOriginalPiece: boolean;
  upperSectionItems: paper.Item[];
  lowerSectionItems: paper.Item[];
  cfWaistPoint: paper.Point | null;
  sideWaistPoint: paper.Point | null;

  // Helper visuals
  helperGroup: paper.Group | null;
}

export const alterState: AlterState = {
  mode: "none",
  slashSpreadStep: "slash",
  spreadType: "pivot",
  spreadAmount: 1,
  spreadUnit: "in",
  spreadDirection: "add",
  slashMethod: "move_nodes",

  originalLayerName: null,
  alteredLayerName: null,
  hiddenLayerNames: [],
  slashStart: null,
  slashEnd: null,
  splitSideA: [],
  splitSideB: [],
  movedNodes: [],
  currentSpreadAngle: 0,
  currentSpreadTranslation: null,

  bustPatternType: "dartless",
  bustStep: "select_type",
  waistCutStart: null,
  waistCutEnd: null,
  reconnectMethod: "auto_smooth",
  bustTemplate: null,
  baseBustTemplate: null,
  showOriginalPiece: false,
  upperSectionItems: [],
  lowerSectionItems: [],
  cfWaistPoint: null,
  sideWaistPoint: null,

  helperGroup: null,
};

function getHelperGroup(): paper.Group {
  if (!alterState.helperGroup || !alterState.helperGroup.project) {
    if (Engine.paperScope && Engine.paperScope.project) {
      alterState.helperGroup = new Engine.paperScope.Group();
      alterState.helperGroup.data = { isHelper: true };
      const topLayer = Engine.paperScope.project.layers[Engine.paperScope.project.layers.length - 1];
      if (topLayer) {
        topLayer.addChild(alterState.helperGroup);
      }
    }
  }
  if (alterState.helperGroup && Engine.paperScope?.project) {
    const topLayer = Engine.paperScope.project.layers[Engine.paperScope.project.layers.length - 1];
    if (topLayer && alterState.helperGroup.layer !== topLayer) {
      topLayer.addChild(alterState.helperGroup);
    }
    alterState.helperGroup.bringToFront();
  }
  return alterState.helperGroup!;
}

export function clearHelpers() {
  if (alterState.helperGroup) {
    alterState.helperGroup.remove();
    alterState.helperGroup = null;
  }
}

export function drawSlashHelpers(p1: paper.Point, p2: paper.Point) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;
  const zoom = Engine.settings?.zoom || 1;

  clearHelpers();
  const hGroup = getHelperGroup();

  // 1. Red dashed line for the slash cut
  const line = new scope.Path.Line(p1, p2);
  line.strokeColor = new scope.Color("#ef4444");
  line.dashArray = [4, 4];
  line.strokeWidth = 1.5;
  line.strokeScaling = false;
  line.data = { isHelper: true };
  hGroup.addChild(line);

  // 2. Pivot handle at p1 (Blue circle)
  const handleP1 = new scope.Path.Circle(p1, 6 / zoom);
  handleP1.fillColor = new scope.Color("#2563eb");
  handleP1.strokeColor = new scope.Color("#ffffff");
  handleP1.strokeWidth = 1.5;
  handleP1.strokeScaling = false;
  handleP1.data = { isHelper: true, isSlashHandle: "start" };
  hGroup.addChild(handleP1);

  // 3. End handle at p2 (Red circle)
  const handleP2 = new scope.Path.Circle(p2, 6 / zoom);
  handleP2.fillColor = new scope.Color("#ef4444");
  handleP2.strokeColor = new scope.Color("#ffffff");
  handleP2.strokeWidth = 1.5;
  handleP2.strokeScaling = false;
  handleP2.data = { isHelper: true, isSlashHandle: "end" };
  hGroup.addChild(handleP2);

  // 4. Angle label near the midpoint
  const mid = p1.add(p2).divide(2);
  const angleText = new scope.PointText({
    point: mid.add(new scope.Point(8 / zoom, -8 / zoom)),
    content: `${getSlashAngle()}°`,
    fillColor: new scope.Color("#ef4444"),
    fontSize: 12 / zoom,
    fontFamily: "Inter, sans-serif",
    fontWeight: "bold",
  });
  angleText.data = { isHelper: true };
  hGroup.addChild(angleText);

  hGroup.bringToFront();
}

export function startAlteration(mode: AlterMode) {
  cancelAlteration();
  alterState.mode = mode;
  if (!Engine.paperScope || !Engine.paperScope.project) return;

  const activeLayer = Engine.getActiveLayer();
  if (!activeLayer || activeLayer.name === "Background" || Engine.isLayerLocked(activeLayer)) return;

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
    alterState.bustStep = "select_type";
    alterState.waistCutStart = null;
    alterState.waistCutEnd = null;
    alterState.bustTemplate = null;
    alterState.reconnectMethod = "auto_smooth";
    alterState.upperSectionItems = [];
    alterState.lowerSectionItems = [];
    Engine.settings.activeTool = "alter";
  }
}

export function cancelAlteration() {
  if (alterState.mode === "none") return;

  clearHelpers();

  if (Engine.paperScope && Engine.paperScope.project) {
    // Remove the altered preview layer
    if (alterState.alteredLayerName) {
      const alteredLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.alteredLayerName
      );
      if (alteredLayer) alteredLayer.remove();
    }

    // Restore original layer visibility
    if (alterState.originalLayerName) {
      const origLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.originalLayerName
      );
      if (origLayer) {
        origLayer.visible = true;
        Engine.settings.activeLayerName = origLayer.name;
      }
    }

    // Restore other hidden layers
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
    // Restore other hidden layers
    for (const name of alterState.hiddenLayerNames) {
      const layer = Engine.paperScope.project.layers.find((l) => l.name === name);
      if (layer) layer.visible = true;
    }

    // Set the altered layer active
    if (alterState.alteredLayerName) {
      const alteredLayer = Engine.paperScope.project.layers.find(
        (l) => l.name === alterState.alteredLayerName
      );
      if (alteredLayer) {
        alteredLayer.visible = true;
        Engine.settings.activeLayerName = alteredLayer.name;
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

export function getSlashAngle(): number {
  if (!alterState.slashStart || !alterState.slashEnd) return 0;
  const delta = alterState.slashEnd.subtract(alterState.slashStart);
  let deg = delta.angle;
  if (deg < 0) deg += 360;
  return Math.round(deg * 10) / 10;
}

export function setSlashAngle(newDeg: number) {
  if (!alterState.slashStart || !alterState.slashEnd) return;
  const p1 = alterState.slashStart;
  const length = alterState.slashEnd.subtract(p1).length;
  const rad = (newDeg * Math.PI) / 180;
  const newP2 = new paper.Point(p1.x + length * Math.cos(rad), p1.y + length * Math.sin(rad));

  performSlash(p1, newP2);
}

export function setSlashMethod(method: SlashMethod) {
  alterState.slashMethod = method;
  if (alterState.slashStart && alterState.slashEnd) {
    performSlash(alterState.slashStart, alterState.slashEnd);
  }
}

export function performSlash(p1: paper.Point, p2: paper.Point) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;

  alterState.slashStart = p1.clone();
  alterState.slashEnd = p2.clone();

  // Extended line for splitting / testing
  const vLine = p2.subtract(p1);
  if (vLine.length < 1e-4) return;

  const extendedSlash = new scope.Path.Line(
    p1.subtract(vLine.normalize(10000)),
    p2.add(vLine.normalize(10000))
  );

  const getSide = (pt: paper.Point): number => {
    const v1 = p2.subtract(p1);
    const v2 = pt.subtract(p1);
    return v1.x * v2.y - v1.y * v2.x;
  };

  // Reset any previous transformation accumulator state
  alterState.currentSpreadAngle = 0;
  alterState.currentSpreadTranslation = null;
  alterState.movedNodes = [];
  alterState.splitSideA = [];
  alterState.splitSideB = [];

  // Always recreate the preview layer cleanly from the original layer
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
  }

  const layer = alteredLayer || Engine.paperScope.project.activeLayer;

  // Flatten any shapes and collect all paths in preview layer
  const pathsToProcess: paper.Path[] = [];
  const rawItems = layer.getItems({
    match: (i: paper.Item) =>
      !i.data?.isHelper &&
      i.name !== "fabricBoundary" &&
      i.className !== "Layer" &&
      (i.className === "Path" || i.className === "Shape" || i.className === "CompoundPath")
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

  const sideA: paper.Item[] = [];
  const sideB: paper.Item[] = [];
  const movedNodes: AlterNodeBackup[] = [];

  if (alterState.slashMethod === "move_nodes") {
    // In move_nodes mode, keep pieces intact and collect all segments on Side B (< 0)
    for (const p of pathsToProcess) {
      let hasSideBNode = false;
      for (const seg of p.segments) {
        if (getSide(seg.point) < 0) {
          hasSideBNode = true;
          movedNodes.push({
            segment: seg,
            point: seg.point.clone(),
            handleIn: seg.handleIn.clone(),
            handleOut: seg.handleOut.clone(),
          });
        }
      }
      if (hasSideBNode) {
        sideB.push(p);
      } else {
        sideA.push(p);
      }
    }
  } else {
    // Cut mode: physically split paths at slash line
    const processPath = (path: paper.Path) => {
      let intersections = path.getIntersections(extendedSlash);

      if (intersections.length === 0) {
        if (getSide(path.bounds.center) >= 0) sideA.push(path);
        else sideB.push(path);
        return;
      }

      if (path.closed) {
        path.splitAt(intersections[0].offset);
        intersections = path.getIntersections(extendedSlash);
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

      const pathPieces = [remaining, ...splitPairs.map((s) => s.p2)];
      for (const piece of pathPieces) {
        if (getSide(piece.bounds.center) >= 0) sideA.push(piece);
        else sideB.push(piece);
      }
    };

    for (const p of pathsToProcess) {
      processPath(p);
    }
  }

  extendedSlash.remove();

  alterState.splitSideA = sideA;
  alterState.splitSideB = sideB;
  alterState.movedNodes = movedNodes;

  alterState.slashSpreadStep = "spread";
  drawSlashHelpers(p1, p2);
  applySpread();
}

export function applySpread(
  amount: number = alterState.spreadAmount,
  unit: SpreadUnit = alterState.spreadUnit,
  direction: SpreadDirection = alterState.spreadDirection,
  type: SpreadType = alterState.spreadType,
  method: SlashMethod = alterState.slashMethod
) {
  if (!alterState.slashStart || !alterState.slashEnd) return;

  alterState.spreadAmount = amount;
  alterState.spreadUnit = unit;
  alterState.spreadDirection = direction;
  alterState.spreadType = type;
  alterState.slashMethod = method;

  const p1 = alterState.slashStart;
  const p2 = alterState.slashEnd;
  const vLine = p2.subtract(p1);
  const amountPx = unit === "cm" ? (amount / 2.54) * 96 : amount * 96;

  // Normal pointing into Side B: getSide(pt) = vLine.x * v2.y - vLine.y * v2.x < 0
  // Note: normal = (vLine.y, -vLine.x) gives getSide(p1 + normal) = - (vLine.x^2 + vLine.y^2) < 0
  const normal = new paper.Point(vLine.y, -vLine.x).normalize();

  if (alterState.slashMethod === "move_nodes") {
    // 1. Restore baseline node positions & handles
    for (const backup of alterState.movedNodes) {
      backup.segment.point = backup.point.clone();
      backup.segment.handleIn = backup.handleIn.clone();
      backup.segment.handleOut = backup.handleOut.clone();
    }

    // 2. Transform nodes
    if (type === "pivot") {
      const armLength = vLine.length;
      if (armLength < 1) return;

      // Rotating about p1: direction add widens p2 towards normal
      // Tangent vector of rotation at p2 about p1 is (-vLine.y, vLine.x) which is -normal
      // So rotating with negative angle rotates p2 in direction of normal
      const angleRad = (direction === "add" ? amountPx : -amountPx) / armLength;
      const angleDeg = (-angleRad * 180) / Math.PI;

      alterState.currentSpreadAngle = angleDeg;
      for (const backup of alterState.movedNodes) {
        const seg = backup.segment;
        seg.point = seg.point.rotate(angleDeg, p1);
        if (!seg.handleIn.isZero()) seg.handleIn = seg.handleIn.rotate(angleDeg);
        if (!seg.handleOut.isZero()) seg.handleOut = seg.handleOut.rotate(angleDeg);
      }
    } else {
      // Parallel
      const translation = normal.multiply(direction === "add" ? amountPx : -amountPx);
      alterState.currentSpreadTranslation = translation;
      for (const backup of alterState.movedNodes) {
        backup.segment.point = backup.segment.point.add(translation);
      }
    }
  } else {
    // Cut mode
    if (alterState.splitSideB.length === 0) return;

    // 1. Revert previous spread
    if (alterState.currentSpreadAngle !== 0) {
      for (const item of alterState.splitSideB) {
        if (item && item.project) {
          item.rotate(-alterState.currentSpreadAngle, p1);
        }
      }
      alterState.currentSpreadAngle = 0;
    }
    if (alterState.currentSpreadTranslation) {
      const inv = alterState.currentSpreadTranslation.multiply(-1);
      for (const item of alterState.splitSideB) {
        if (item && item.project) {
          item.translate(inv);
        }
      }
      alterState.currentSpreadTranslation = null;
    }

    // 2. Apply new spread
    if (type === "pivot") {
      const armLength = vLine.length;
      if (armLength < 1) return;

      const angleRad = (direction === "add" ? amountPx : -amountPx) / armLength;
      const angleDeg = (-angleRad * 180) / Math.PI;

      alterState.currentSpreadAngle = angleDeg;
      for (const item of alterState.splitSideB) {
        if (item && item.project) {
          item.rotate(angleDeg, p1);
        }
      }
    } else {
      // Parallel spread
      const translation = normal.multiply(direction === "add" ? amountPx : -amountPx);
      alterState.currentSpreadTranslation = translation;
      for (const item of alterState.splitSideB) {
        if (item && item.project) {
          item.translate(translation);
        }
      }
    }
  }
}

export function startBustAdjustment() {
  startAlteration("bust_adjustment");
}

export function setBustPatternType(type: BustPatternType) {
  alterState.bustPatternType = type;
}

export function proceedToWaistCut() {
  alterState.bustStep = "cut_waist";
  clearHelpers();
}

export function getWaistCutAngle(): number {
  if (!alterState.waistCutStart || !alterState.waistCutEnd) return 0;
  const delta = alterState.waistCutEnd.subtract(alterState.waistCutStart);
  let deg = delta.angle;
  if (deg < 0) deg += 360;
  return Math.round(deg * 10) / 10;
}

export function setWaistCutAngle(newDeg: number) {
  if (!alterState.waistCutStart || !alterState.waistCutEnd) return;
  const p1 = alterState.waistCutStart;
  const length = alterState.waistCutEnd.subtract(p1).length;
  const rad = (newDeg * Math.PI) / 180;
  const newP2 = new paper.Point(p1.x + length * Math.cos(rad), p1.y + length * Math.sin(rad));
  performWaistCut(p1, newP2);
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

export function performWaistCut(p1: paper.Point, p2: paper.Point) {
  if (!Engine.paperScope || !Engine.paperScope.project) return;
  const scope = Engine.paperScope;

  alterState.waistCutStart = p1.clone();
  alterState.waistCutEnd = p2.clone();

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

        // Split closed path at first intersection to open it
        path.splitAt(distinctIx[0].offset);

        // Split the now-open path at the second intersection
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

  drawWaistCutHelpers(p1, p2);
}

export function proceedToBustTemplate() {
  alterState.bustStep = "template";
  initBustTemplate();
}

export function initBustTemplate() {
  const scope = Engine.paperScope;
  if (!scope || alterState.upperSectionItems.length === 0) return;

  let bounds: paper.Rectangle | null = null;
  for (const item of alterState.upperSectionItems) {
    bounds = bounds ? bounds.unite(item.bounds) : item.bounds.clone();
  }
  if (!bounds) return;

  const w = bounds.width;
  const h = bounds.height;

  const apex = new scope.Point(bounds.left + w * 0.45, bounds.top + h * 0.55);
  const waistPoint = new scope.Point(apex.x, bounds.bottom);
  const armholePoint1 = new scope.Point(bounds.right - w * 0.05, bounds.top + h * 0.65);
  const shoulderPoint = new scope.Point(bounds.left + w * 0.55, bounds.top + h * 0.05);
  const neckPoint = new scope.Point(bounds.left + w * 0.25, bounds.top + h * 0.2);
  const armholePoint4 = new scope.Point(bounds.right - w * 0.08, bounds.top + h * 0.35);
  const armholePoint5 = new scope.Point(bounds.right - w * 0.06, bounds.top + h * 0.5);

  alterState.bustTemplate = {
    apex,
    waistPoint,
    armholePoint1,
    shoulderPoint,
    neckPoint,
    armholePoint4,
    armholePoint5,
  };

  drawBustTemplateHelpers();
}

export function renderOriginalGhost() {
  if (!Engine.paperScope || !Engine.paperScope.project || !alterState.originalLayerName) return;
  const scope = Engine.paperScope;
  const origLayer = scope.project.layers.find((l) => l.name === alterState.originalLayerName);
  if (!origLayer) return;

  const hGroup = getHelperGroup();
  const existingGhost = hGroup.children.find((c) => c.data?.isOriginalGhost);
  if (existingGhost) existingGhost.remove();

  if (!alterState.showOriginalPiece) return;

  const ghostGroup = new scope.Group();
  ghostGroup.data = { isHelper: true, isOriginalGhost: true };

  for (const item of origLayer.children) {
    if (!item.data?.isHelper && item.name !== "fabricBoundary") {
      const cloned = item.clone({ insert: false, deep: true });
      cloned.data = { isHelper: true, isOriginalGhost: true };
      if (cloned instanceof scope.Path || cloned instanceof scope.CompoundPath) {
        cloned.strokeColor = new scope.Color("#3b82f6");
        cloned.dashArray = [5, 4];
        cloned.strokeWidth = 1.5;
        cloned.strokeScaling = false;
        cloned.opacity = 0.6;
        if (cloned.fillColor) cloned.fillColor = null;
      }
      ghostGroup.addChild(cloned);
    }
  }

  hGroup.insertChild(0, ghostGroup);
}

export function toggleShowOriginalPiece(val?: boolean) {
  alterState.showOriginalPiece = val !== undefined ? val : !alterState.showOriginalPiece;
  renderOriginalGhost();
}

export function flipBustTemplate() {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;

  let bounds: paper.Rectangle | null = null;
  for (const item of alterState.upperSectionItems) {
    bounds = bounds ? bounds.unite(item.bounds) : item.bounds.clone();
  }
  const centerX = bounds ? bounds.center.x : t.apex.x;

  t.apex.x = 2 * centerX - t.apex.x;
  t.waistPoint.x = 2 * centerX - t.waistPoint.x;
  t.armholePoint1.x = 2 * centerX - t.armholePoint1.x;
  t.shoulderPoint.x = 2 * centerX - t.shoulderPoint.x;
  t.neckPoint.x = 2 * centerX - t.neckPoint.x;
  t.armholePoint4.x = 2 * centerX - t.armholePoint4.x;
  t.armholePoint5.x = 2 * centerX - t.armholePoint5.x;

  drawBustTemplateHelpers();
}

export function rotateBustTemplate(deg = 90) {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;

  let bounds: paper.Rectangle | null = null;
  for (const item of alterState.upperSectionItems) {
    bounds = bounds ? bounds.unite(item.bounds) : item.bounds.clone();
  }
  const center = bounds ? bounds.center : t.apex;

  t.apex = t.apex.rotate(deg, center);
  t.waistPoint = t.waistPoint.rotate(deg, center);
  t.armholePoint1 = t.armholePoint1.rotate(deg, center);
  t.shoulderPoint = t.shoulderPoint.rotate(deg, center);
  t.neckPoint = t.neckPoint.rotate(deg, center);
  t.armholePoint4 = t.armholePoint4.rotate(deg, center);
  t.armholePoint5 = t.armholePoint5.rotate(deg, center);

  drawBustTemplateHelpers();
}

export function drawBustTemplateHelpers() {
  if (!Engine.paperScope || !Engine.paperScope.project || !alterState.bustTemplate) return;
  const scope = Engine.paperScope;
  const zoom = Engine.settings?.zoom || 1;
  const t = alterState.bustTemplate;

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

  addLine(t.waistPoint, t.apex, "#2563eb");
  addLine(t.apex, t.armholePoint1, "#2563eb");
  addLine(t.apex, t.shoulderPoint, "#7c3aed");
  addLine(t.apex, t.neckPoint, "#059669");

  // Lines 4 & 5: evenly spread along Line 2 (apex to shoulder) to the armhole
  const slice4Start = t.apex.multiply(1 / 3).add(t.shoulderPoint.multiply(2 / 3));
  addLine(slice4Start, t.armholePoint4, "#0891b2");

  const slice5Start = t.apex.multiply(2 / 3).add(t.shoulderPoint.multiply(1 / 3));
  addLine(slice5Start, t.armholePoint5, "#0891b2");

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
  addHandle(t.armholePoint1, "armholePoint1", "Armhole (Lower Hinge)", "#2563eb", 6.5, new scope.Point(12 / zoom, 14 / zoom));
  addHandle(t.shoulderPoint, "shoulderPoint", "Shoulder Hinge", "#7c3aed", 6.5, new scope.Point(0, -12 / zoom));
  addHandle(t.neckPoint, "neckPoint", "Neckline Hinge", "#059669", 6.5, new scope.Point(-10 / zoom, -12 / zoom));
  addHandle(t.armholePoint4, "armholePoint4", "Armhole (Upper Slice)", "#0891b2", 6.5, new scope.Point(14 / zoom, -8 / zoom));
  addHandle(t.armholePoint5, "armholePoint5", "Armhole (Mid Slice)", "#0891b2", 6.5, new scope.Point(14 / zoom, 2 / zoom));
}

export function updateBustHandle(handleName: string, pt: paper.Point) {
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate as any;
  if (t[handleName]) {
    t[handleName] = pt.clone();
    drawBustTemplateHelpers();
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

  for (const lm of landmarks) {
    let bestDist = Infinity;
    let bestLoc: paper.CurveLocation | null = null;
    let bestItem: paper.Path | null = null;

    for (const item of alterState.upperSectionItems) {
      if (item instanceof Engine.paperScope.Path) {
        const loc = item.getNearestLocation(lm.pt);
        if (loc) {
          const d = loc.point.getDistance(lm.pt);
          if (d < bestDist) {
            bestDist = d;
            bestLoc = loc;
            bestItem = item;
          }
        }
      }
    }

    if (bestLoc && bestItem && bestDist < 60) {
      if (bestLoc.segment && bestLoc.point.getDistance(bestLoc.segment.point) < 8) {
        (t as any)[lm.key] = bestLoc.segment.point.clone();
      } else if (bestItem.firstSegment.point.getDistance(bestLoc.point) < 8) {
        (t as any)[lm.key] = bestItem.firstSegment.point.clone();
      } else if (bestItem.lastSegment.point.getDistance(bestLoc.point) < 8) {
        (t as any)[lm.key] = bestItem.lastSegment.point.clone();
      } else {
        const newSeg = bestItem.divideAt(bestLoc);
        if (newSeg) {
          (t as any)[lm.key] = newSeg.point.clone();
        }
      }
    }
  }
}

export function proceedToBustAdjust() {
  alterState.bustStep = "adjust";
  insertLandmarkNodesIntoPath();

  if (alterState.bustTemplate) {
    const t = alterState.bustTemplate;
    alterState.baseBustTemplate = {
      apex: t.apex.clone(),
      waistPoint: t.waistPoint.clone(),
      armholePoint1: t.armholePoint1.clone(),
      shoulderPoint: t.shoulderPoint.clone(),
      neckPoint: t.neckPoint.clone(),
      armholePoint4: t.armholePoint4.clone(),
      armholePoint5: t.armholePoint5.clone(),
    };
  }

  alterState.spreadAmount = 0;
  backupUpperNodes();
  applyBustAdjust(0);
}

function backupUpperNodes() {
  alterState.movedNodes = [];
  if (!alterState.bustTemplate) return;
  const t = alterState.bustTemplate;
  const isCfOnLeft = t.neckPoint.x <= t.armholePoint1.x;

  for (const item of alterState.upperSectionItems) {
    if (item instanceof Engine.paperScope.Path) {
      const segs = item.segments;
      const n = segs.length;
      if (n === 0) continue;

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

      const iNeck = getNearestIndex(t.neckPoint);
      const iShoulder = getNearestIndex(t.shoulderPoint);
      const iArm4 = getNearestIndex(t.armholePoint4);
      const iArm5 = getNearestIndex(t.armholePoint5);
      const iArm1 = getNearestIndex(t.armholePoint1);

      let cfWaistPt: paper.Point;
      let sideWaistPt: paper.Point;

      if (!item.closed) {
        // Open path (cut at waist). Endpoints are index 0 and index n - 1.
        const firstIsCf = segs[0].point.getDistance(t.neckPoint) < segs[n - 1].point.getDistance(t.neckPoint);
        if (firstIsCf) {
          cfWaistPt = segs[0].point.clone();
          sideWaistPt = segs[n - 1].point.clone();
          for (let i = 0; i < n; i++) {
            let span = 0;
            if (i <= iNeck) span = 0; // Front edge from waist to neckline: stationary
            else if (i <= iShoulder) span = 1;
            else if (i <= iArm4) span = 2;
            else if (i <= iArm5) span = 3;
            else if (i <= iArm1) span = 4;
            else span = 5; // Side seam down to side waist

            alterState.movedNodes.push({
              segment: segs[i],
              point: segs[i].point.clone(),
              handleIn: segs[i].handleIn.clone(),
              handleOut: segs[i].handleOut.clone(),
              spanIndex: span,
            });
          }
        } else {
          cfWaistPt = segs[n - 1].point.clone();
          sideWaistPt = segs[0].point.clone();
          for (let i = 0; i < n; i++) {
            let span = 0;
            if (i >= iNeck) span = 0; // Front edge from waist to neckline: stationary
            else if (i >= iShoulder) span = 1;
            else if (i >= iArm4) span = 2;
            else if (i >= iArm5) span = 3;
            else if (i >= iArm1) span = 4;
            else span = 5; // Side seam down to side waist

            alterState.movedNodes.push({
              segment: segs[i],
              point: segs[i].point.clone(),
              handleIn: segs[i].handleIn.clone(),
              handleOut: segs[i].handleOut.clone(),
              spanIndex: span,
            });
          }
        }
      } else {
        // Closed path
        const waistY = item.bounds.bottom;
        const iCfWaist = getNearestIndex(new paper.Point(isCfOnLeft ? item.bounds.left : item.bounds.right, waistY));
        const iSideWaist = getNearestIndex(new paper.Point(isCfOnLeft ? item.bounds.right : item.bounds.left, waistY));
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
          if (isBetween(i, iCfWaist, iNeck)) span = 0; // Front edge: stationary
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
    }
  }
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

  const isCfLeft = baseT.neckPoint.x <= baseT.armholePoint1.x;
  const cfWaistPt = alterState.cfWaistPoint || (isCfLeft
    ? new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y)
    : new paper.Point(baseT.neckPoint.x, baseT.waistPoint.y));
  const sideWaistPt = alterState.sideWaistPoint || (isCfLeft
    ? new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y)
    : new paper.Point(baseT.armholePoint1.x, baseT.waistPoint.y));

  // Vector from stationary CF waist to movable side waist
  const waistVec = sideWaistPt.subtract(cfWaistPt);
  const waistDir = waistVec.length > 1e-4 ? waistVec.normalize() : new paper.Point(isCfLeft ? 1 : -1, 0);

  // Shorten waist seam if SBA (remove); lengthen waist seam if FBA (add)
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

  for (const backup of alterState.movedNodes) {
    const span = backup.spanIndex ?? 0;
    const seg = backup.segment;
    const baseP = backup.point.clone();
    const baseHIn = backup.handleIn.clone();
    const baseHOut = backup.handleOut.clone();

    if (span === 0) {
      // Stationary front edge from neckline hinge to waist seam: do not move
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
    } else if (span === 5) {
      const totalR = theta1 + theta2 + theta3 + theta4;
      const arm1Disp = arm1Pt.subtract(baseT.armholePoint1);
      const totalH = Math.max(sideWaistPt.y - baseT.armholePoint1.y, 20);
      const factorY = Math.min(Math.max((baseP.y - baseT.armholePoint1.y) / totalH, 0), 1);
      const segDisp = arm1Disp.multiply(1 - factorY).add(waistDelta.multiply(factorY));
      seg.point = baseP.add(segDisp);
      if (!baseHIn.isZero()) seg.handleIn = baseHIn.rotate(totalR * (1 - factorY));
      if (!baseHOut.isZero()) seg.handleOut = baseHOut.rotate(totalR * (1 - factorY));
    }
  }

  t.apex = apexPt.clone();
  t.shoulderPoint = shoulderPt.clone();
  t.armholePoint4 = arm4Pt.clone();
  t.armholePoint5 = arm5Pt.clone();
  t.armholePoint1 = arm1Pt.clone();
  t.waistPoint = waistPt.clone();

  drawBustTemplateHelpers();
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

      if (upper && lower && upper.segments.length > 2 && lower.segments.length > 1) {
        const sideWaistPt = alterState.sideWaistPoint || (alterState.bustTemplate?.waistPoint ?? upper.bounds.bottomRight);

        // Identify which end of upper is on the side seam
        const uLastDist = upper.lastSegment.point.getDistance(sideWaistPt);
        const uFirstDist = upper.firstSegment.point.getDistance(sideWaistPt);
        const uSideIsLast = uLastDist < uFirstDist;

        // Remove the cut node added to the bodice on the side seam
        if (uSideIsLast) {
          upper.lastSegment.remove();
        } else {
          upper.firstSegment.remove();
        }

        // Orient upper so the next node up the bodice on the side seam is at the end
        if (!uSideIsLast) {
          upper.reverse();
        }

        // Identify which end of lower is on the side seam
        const lLastDist = lower.lastSegment.point.getDistance(sideWaistPt);
        const lFirstDist = lower.firstSegment.point.getDistance(sideWaistPt);
        const lSideIsLast = lLastDist < lFirstDist;

        // Orient lower so the skirt anchor node on the side seam is at the start
        if (lSideIsLast) {
          lower.reverse();
        }

        const lSidePt = lower.firstSegment.point.clone();

        // Deduplicate any node right at the bottom of the bodice side seam that is close (< 8px) to the skirt anchor
        if (upper.lastSegment.point.getDistance(lSidePt) < 8 && upper.segments.length > 2) {
          upper.lastSegment.remove();
        }

        // Reconnect next bodice node directly to skirt anchor node, and skirt CF to bodice CF
        for (const seg of lower.segments) {
          upper.add(seg.clone());
        }
        upper.closed = true;
        lower.remove();

        // Smooth only the waist anchor node itself; do not alter adjacent nodes
        for (let i = 0; i < upper.segments.length; i++) {
          const seg = upper.segments[i];
          if (seg.point.getDistance(lSidePt) < 2) {
            seg.smooth({ type: "catmull-rom" });
            break;
          }
        }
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

  Engine.settings.activeTool = "select";
}

