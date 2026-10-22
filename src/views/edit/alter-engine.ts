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
  armscyeSide: paper.Point;
  armholePoint1: paper.Point;
  shoulderPoint: paper.Point;
  neckPoint: paper.Point;
  armholePoint4: paper.Point;
  armholePoint5: paper.Point;
  waistSide: paper.Point;
  waistCenter: paper.Point;
  waistSlashStart: paper.Point;
  waistSlashEnd: paper.Point;
  sideSeamControl: paper.Point;
}

export interface AlterNodeBackup {
  segment: paper.Segment;
  point: paper.Point;
  handleIn: paper.Point;
  handleOut: paper.Point;
  spanIndex?: number;
}

export interface InternalItemBackup {
  item: paper.Item;
  basePosition: paper.Point;
  relX: number;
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
  internalItemBackups: InternalItemBackup[];
  lowerItemBackups: Array<{
    item: paper.Item;
    basePosition: paper.Point;
    segments?: Array<{ point: paper.Point; handleIn: paper.Point; handleOut: paper.Point }> | null;
  }>;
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
  bustSeamAllowanceStr: string;
  bustSeamAllowancePx: number;

  // Helper visuals
  helperGroup: paper.Group | null;
}

export const alterState: AlterState = {
  mode: "none",
  slashSpreadStep: "slash",
  spreadType: "pivot",
  spreadAmount: 0,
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
  internalItemBackups: [],
  lowerItemBackups: [],
  currentSpreadAngle: 0,
  currentSpreadTranslation: null,

  bustPatternType: "dartless",
  bustStep: "adjust",
  waistCutStart: null,
  waistCutEnd: null,
  reconnectMethod: "auto_smooth",
  bustTemplate: null,
  baseBustTemplate: null,
  showOriginalPiece: true,
  upperSectionItems: [],
  lowerSectionItems: [],
  cfWaistPoint: null,
  sideWaistPoint: null,
  bustSeamAllowanceStr: "5/8 in",
  bustSeamAllowancePx: (5 / 8) * 96,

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

export function parseLengthToPx(str: string, defaultUnit: "in" | "cm" = "in"): number {
  if (!str) return 0;
  const trimmed = str.trim().toLowerCase();
  let unit = defaultUnit;
  let numStr = trimmed;

  if (trimmed.endsWith("cm")) {
    unit = "cm";
    numStr = trimmed.replace("cm", "").trim();
  } else if (trimmed.endsWith("mm")) {
    const mm = parseFloat(trimmed.replace("mm", "").trim());
    return isNaN(mm) ? 0 : (mm / 10 / 2.54) * 96;
  } else if (trimmed.endsWith("in") || trimmed.endsWith('"')) {
    unit = "in";
    numStr = trimmed.replace(/in|"|''/g, "").trim();
  }

  let val = 0;
  if (numStr.includes("/")) {
    const parts = numStr.split(/\s+/);
    if (parts.length === 2) {
      const whole = parseFloat(parts[0]);
      const [num, den] = parts[1].split("/").map(Number);
      val = (isNaN(whole) ? 0 : whole) + (den ? num / den : 0);
    } else {
      const [num, den] = numStr.split("/").map(Number);
      val = den ? num / den : 0;
    }
  } else {
    val = parseFloat(numStr) || 0;
  }

  return unit === "cm" ? (val / 2.54) * 96 : val * 96;
}

export function joinBoundaryPaths(layer: paper.Layer): paper.Path | null {
  const scope = Engine.paperScope;
  if (!scope || !layer) return null;

  const rawPaths = layer.getItems({
    match: (i: paper.Item) => !i.data?.isHelper && i.name !== "fabricBoundary" && i.className === "Path",
  }) as paper.Path[];

  if (rawPaths.length === 0) return null;

  const openCandidates = rawPaths.filter((p) => !p.closed && p.length > 20);

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < openCandidates.length; i++) {
      const p1 = openCandidates[i];
      if (!p1.parent) continue;

      if (p1.segments.length > 2 && p1.firstSegment.point.getDistance(p1.lastSegment.point) < 20) {
        p1.closed = true;
        openCandidates.splice(i, 1);
        changed = true;
        break;
      }

      for (let j = i + 1; j < openCandidates.length; j++) {
        const p2 = openCandidates[j];
        if (!p2.parent) continue;

        const d1 = p1.firstSegment.point.getDistance(p2.firstSegment.point);
        const d2 = p1.firstSegment.point.getDistance(p2.lastSegment.point);
        const d3 = p1.lastSegment.point.getDistance(p2.firstSegment.point);
        const d4 = p1.lastSegment.point.getDistance(p2.lastSegment.point);

        const minDist = Math.min(d1, d2, d3, d4);
        if (minDist < 20) {
          p1.join(p2, 20);
          openCandidates.splice(j, 1);
          if (p1.segments.length > 2 && p1.firstSegment.point.getDistance(p1.lastSegment.point) < 20) {
            p1.closed = true;
            openCandidates.splice(i, 1);
          }
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  const allPaths = layer.getItems({
    match: (i: paper.Item) => !i.data?.isHelper && i.name !== "fabricBoundary" && i.className === "Path",
  }) as paper.Path[];

  allPaths.sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height));
  return allPaths[0] || null;
}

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

  if (drawHelpers) {
    drawWaistCutHelpers(p1, p2);
  }
}

export function proceedToBustTemplate() {
  alterState.bustStep = "template";
  initBustTemplate();
}

export function refreshBustWorkflow() {
  if (!alterState.bustTemplate || !Engine.paperScope || !Engine.paperScope.project) return;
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

export function detectBodiceOrientation(layer: paper.Layer, bounds: paper.Rectangle): {
  isCfOnRight: boolean;
  needsRotate90: boolean;
} {
  const paths = layer.getItems({
    match: (i: paper.Item) =>
      !i.data?.isHelper &&
      i.name !== "fabricBoundary" &&
      i.className === "Path" &&
      (!bounds || bounds.intersects(i.bounds)),
  }) as paper.Path[];

  let pieceBounds: paper.Rectangle | null = null;
  for (const p of paths) {
    pieceBounds = pieceBounds ? pieceBounds.unite(p.bounds) : p.bounds.clone();
  }
  const refCenter = pieceBounds ? pieceBounds.center : bounds.center;

  // 1. Text items indicating CF or fold
  const texts = layer.getItems({
    match: (i: paper.Item) =>
      (i.className === "PointText" || Boolean((i as any).content)) &&
      (!bounds || bounds.intersects(i.bounds)),
  });
  for (const t of texts) {
    const content = ((t as any).content || "").toLowerCase();
    if (
      content.includes("center front") ||
      content.includes("centre front") ||
      content.includes("place on fold") ||
      /\bcf\b/.test(content) ||
      content.includes("fold")
    ) {
      if (t.bounds.center.x > refCenter.x + 5) {
        return { isCfOnRight: true, needsRotate90: false };
      }
      if (t.bounds.center.x < refCenter.x - 5) {
        return { isCfOnRight: false, needsRotate90: false };
      }
    }
  }

  // 2. Straight boundary segments
  let rightVertLength = 0;
  let leftVertLength = 0;
  let horizLength = 0;

  for (const p of paths) {
    for (const c of p.curves) {
      const p1 = c.point1;
      const p2 = c.point2;
      const dx = Math.abs(p2.x - p1.x);
      const dy = Math.abs(p2.y - p1.y);
      const len = c.length;

      const isStraight = c.isLinear() || (c.handle1.length < 2 && c.handle2.length < 2);
      if (isStraight && len > 20) {
        if (dy > dx * 1.5) {
          const midX = (p1.x + p2.x) / 2;
          if (midX > refCenter.x) {
            rightVertLength += len;
          } else {
            leftVertLength += len;
          }
        } else if (dx > dy * 1.5) {
          horizLength += len;
        }
      }
    }
  }

  const isHorizontalPiece = pieceBounds
    ? pieceBounds.width > pieceBounds.height * 1.35
    : bounds.width > bounds.height * 1.35;
  const needsRotate90 = isHorizontalPiece && horizLength > (rightVertLength + leftVertLength);
  const isCfOnRight = rightVertLength > leftVertLength * 1.15;

  return { isCfOnRight, needsRotate90 };
}

export function initBustTemplate() {
  const scope = Engine.paperScope;
  if (!scope || !scope.project) return;

  const alteredLayer = alterState.alteredLayerName
    ? scope.project.layers.find((l) => l.name === alterState.alteredLayerName)
    : scope.project.activeLayer;
  if (!alteredLayer) return;

  const mainOutline = joinBoundaryPaths(alteredLayer);

  // Size template to the viewport, framing the piece within the viewport without group-wide hidden elements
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

  const { isCfOnRight, needsRotate90 } = detectBodiceOrientation(alteredLayer, bounds);

  const w = bounds.width;
  const h = bounds.height;
  const waistY = bounds.top + h * 0.85;

  let apex: paper.Point;
  let waistPoint: paper.Point;
  let armholePoint1: paper.Point;
  let shoulderPoint: paper.Point;
  let neckPoint: paper.Point;
  let armholePoint4: paper.Point;
  let armholePoint5: paper.Point;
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
    armscyeSide,
    armholePoint1,
    shoulderPoint,
    neckPoint,
    armholePoint4,
    armholePoint5,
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

export function proceedToBustAdjust() {
  alterState.bustStep = "adjust";
  refreshBustWorkflow();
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
      if (i <= iNeck) span = 0; // Front edge from waist to neckline: stationary
      else if (i <= iShoulder) span = 1;
      else if (i <= iArm4) span = 2;
      else if (i <= iArm5) span = 3;
      else if (i <= iArm1) span = 4;
      else span = 5; // Side seam down to side waist

      alterState.movedNodes.push({
        segment: mainOutline.segments[i],
        point: mainOutline.segments[i].point.clone(),
        handleIn: mainOutline.segments[i].handleIn.clone(),
        handleOut: mainOutline.segments[i].handleOut.clone(),
        spanIndex: span,
      });
    }
  } else {
    // Closed path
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

  // Backup internal items for rigid translation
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

  // True side seam length: pivot lower section around cfPivot so center seam stays the same length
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
    }
  }

  // Set side seam to exact smooth Bezier curve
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
        const sideWaistPt = alterState.sideWaistPoint || (alterState.bustTemplate?.waistPoint ?? upper.bounds.bottomRight);

        // Identify which end of upper is on the side seam
        const uLastDist = upper.lastSegment.point.getDistance(sideWaistPt);
        const uFirstDist = upper.firstSegment.point.getDistance(sideWaistPt);
        const uSideIsLast = uLastDist < uFirstDist;

        if (!uSideIsLast) {
          upper.reverse();
        }

        // Identify which end of lower is on the side seam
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
            waistCutStart: alterState.waistCutStart ? { x: alterState.waistCutStart.x, y: alterState.waistCutStart.y } : null,
            waistCutEnd: alterState.waistCutEnd ? { x: alterState.waistCutEnd.x, y: alterState.waistCutEnd.y } : null,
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

  // Remove the previous altered layer
  layer.remove();

  // Hide other layers
  alterState.hiddenLayerNames = [];
  for (const l of scope.project.layers) {
    if (l.name !== "Background" && l !== origLayer && l.visible) {
      l.visible = false;
      alterState.hiddenLayerNames.push(l.name);
    }
  }

  // Create new altered layer from original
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

    if (record?.bustTemplate) {
      const bt = record.bustTemplate;
      const p = (ptObj: { x: number; y: number } | null | undefined) =>
        ptObj ? new scope.Point(ptObj.x, ptObj.y) : null;
      alterState.bustTemplate = {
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

