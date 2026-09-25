import { state } from "@/state";
import type paper from "paper";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export type AlterationMode = "none" | "slash_spread" | "join";
export type SlashSpreadStep = "select" | "slash" | "pivot" | "spread" | "apply";
export type JoinStep = "select1" | "select2" | "points1" | "points2" | "apply";
export type SpreadUnit = "cm" | "in";
export type SpreadDirection = "add" | "remove";
export type SpreadType = "pivot" | "parallel";

export interface AlterState {
  mode: AlterationMode;
  slashSpreadStep: SlashSpreadStep;
  joinStep: JoinStep;
  spreadType: SpreadType;
  spreadAmount: number;
  spreadUnit: SpreadUnit;
  spreadDirection: SpreadDirection;
  currentSpreadAngle: number;
  currentSpreadTranslation: paper.Point | null;

  // Canvas elements state
  slashLine: paper.Path.Line | null;
  pivotPoint: paper.Path.Circle | null;
  spreadPoint: paper.Path.Circle | null;
  joinPoints1: paper.Path.Circle[];
  joinPoints2: paper.Path.Circle[];

  // Selected items state
  splitSideA: paper.Item[];
  splitSideB: paper.Item[];
  piece1Items: paper.Item[];
  piece2Items: paper.Item[];
  isPanning: boolean;
}

export const alterState: AlterState = {
  mode: "none",
  slashSpreadStep: "select",
  joinStep: "select1",
  spreadType: (localStorage.getItem(STORAGE_KEYS.SPREAD_TYPE) as SpreadType) || "pivot",
  spreadAmount: parseFloat(localStorage.getItem(STORAGE_KEYS.SPREAD_AMOUNT) || "1"),
  spreadUnit: (localStorage.getItem(STORAGE_KEYS.SPREAD_UNIT) as SpreadUnit) || "in",
  spreadDirection: (localStorage.getItem(STORAGE_KEYS.SPREAD_DIRECTION) as SpreadDirection) || "add",
  currentSpreadAngle: 0,
  currentSpreadTranslation: null,
  slashLine: null,
  pivotPoint: null,
  spreadPoint: null,
  joinPoints1: [],
  joinPoints2: [],
  splitSideA: [],
  splitSideB: [],
  piece1Items: [],
  piece2Items: [],
  isPanning: false,
};

// Actions passed to the UI layer
export interface AlterActions {
  setMode: (mode: AlterationMode) => void;
  cancel: () => void;
  confirmSelection: () => void;
  setSpreadType: (type: SpreadType) => void;
  applySpread: (amount: number, unit: SpreadUnit, direction: SpreadDirection) => void;
  applyJoin: () => void;
  export: (format: "pdf" | "svg", fileName: string, loadAfterExport?: boolean) => void;
  done: () => void;
}

// Engine functions that require the paper.js Project instance
export function applyJoinEngine(paperProject: paper.Project, recenterView: () => void, refreshUI: () => void, activateTool: () => void) {
  if (alterState.joinPoints1.length !== 2 || alterState.joinPoints2.length !== 2 || !paperProject) return;

  const p1Start = alterState.joinPoints1[0].position;
  const p1End = alterState.joinPoints1[1].position;
  const p2Start = alterState.joinPoints2[0].position;
  const p2End = alterState.joinPoints2[1].position;

  const v1 = p1End.subtract(p1Start);
  const v2 = p2End.subtract(p2Start);

  const angle1 = v1.angle;
  const angle2 = v2.angle;
  const rotationAngle = angle1 - angle2;
  const translation = p1Start.subtract(p2Start);

  alterState.piece2Items.forEach((item) => {
    item.translate(translation);
    item.rotate(rotationAngle, p1Start);
  });

  alterState.joinPoints1.forEach(p => p.remove());
  alterState.joinPoints1 = [];
  alterState.joinPoints2.forEach(p => p.remove());
  alterState.joinPoints2 = [];
  alterState.joinStep = "apply";
  
  recenterView();
  refreshUI();
  activateTool();
}

export function applySpreadEngine(amount: number, unit: SpreadUnit, direction: SpreadDirection, recenterView: () => void, refreshUI: () => void) {
  if (alterState.splitSideB.length === 0 || !alterState.slashLine) return;
  alterState.spreadAmount = amount;
  alterState.spreadUnit = unit;
  alterState.spreadDirection = direction;
  localStorage.setItem(STORAGE_KEYS.SPREAD_AMOUNT, String(amount));
  localStorage.setItem(STORAGE_KEYS.SPREAD_UNIT, unit);
  localStorage.setItem(STORAGE_KEYS.SPREAD_DIRECTION, direction);

  const amountMm = unit === "cm" ? amount * 10 : amount * 25.4;

  const p1 = alterState.slashLine.firstSegment.point;
  const p2 = alterState.slashLine.lastSegment.point;
  const vLine = p2.subtract(p1);
  
  // Find normal towards Side B
  const centerB = alterState.splitSideB[0].bounds.center;
  const vToB = centerB.subtract(p1);
  
  let normal = p1.clone();
  normal.x = -vLine.y;
  normal.y = vLine.x;
  normal = normal.normalize(1);
  if (normal.dot(vToB) < 0) {
     normal = normal.multiply(-1);
  }

  // Undo previous spread if it exists
  if (alterState.currentSpreadAngle !== 0 && alterState.pivotPoint) {
    for (const item of alterState.splitSideB) {
      item.rotate(-alterState.currentSpreadAngle, alterState.pivotPoint.position);
    }
    if (alterState.spreadPoint) {
      alterState.spreadPoint.rotate(-alterState.currentSpreadAngle, alterState.pivotPoint.position);
    }
    alterState.currentSpreadAngle = 0;
  }
  
  if (alterState.currentSpreadTranslation) {
    const invTranslation = alterState.currentSpreadTranslation.multiply(-1);
    for (const item of alterState.splitSideB) {
      item.translate(invTranslation);
    }
    alterState.currentSpreadTranslation = null;
  }

  if (alterState.spreadType === "pivot") {
    if (!alterState.pivotPoint || !alterState.spreadPoint) return;
    const vArm = alterState.spreadPoint.position.subtract(alterState.pivotPoint.position);
    const armLength = vArm.length;
    if (armLength < 1) return;

    // Displacement direction for positive (clockwise) rotation
    const clockwiseDir = vArm.clone();
    clockwiseDir.x = -vArm.y;
    clockwiseDir.y = vArm.x;
    
    // Does clockwise rotation add space (move towards Side B normal)?
    const addsSpace = clockwiseDir.dot(normal) > 0;
    
    let signedMm = amountMm;
    if (direction === "add") {
      signedMm = addsSpace ? amountMm : -amountMm;
    } else {
      // remove
      signedMm = addsSpace ? -amountMm : amountMm;
    }

    const angleRad = signedMm / armLength;
    const angleDeg = (angleRad * 180) / Math.PI;

    alterState.currentSpreadAngle = angleDeg;
    for (const item of alterState.splitSideB) {
      item.rotate(angleDeg, alterState.pivotPoint.position);
    }
    alterState.spreadPoint.rotate(angleDeg, alterState.pivotPoint.position);
  } else {
    // Parallel spread
    const translationAmount = direction === "add" ? amountMm : -amountMm;
    const translation = normal.multiply(translationAmount);
    alterState.currentSpreadTranslation = translation;
    for (const item of alterState.splitSideB) {
      item.translate(translation);
    }
  }

  refreshUI();
}

export function exportSvgEngine(paperCore: any, paperProject: paper.Project): string {
  if (!paperProject) return "";
  
  const originalColors = new Map<paper.Item, paper.Color | null>();
  
  for (const item of [...alterState.splitSideA, ...alterState.splitSideB, ...alterState.piece1Items, ...alterState.piece2Items]) {
    originalColors.set(item, item.strokeColor); // store temporary colored state just in case
    if ('originalStrokeColor' in item.data) {
      item.strokeColor = item.data.originalStrokeColor;
    }
  }
  
  if (alterState.slashLine) { alterState.slashLine.remove(); alterState.slashLine = null; }
  if (alterState.pivotPoint) { alterState.pivotPoint.remove(); alterState.pivotPoint = null; }
  if (alterState.spreadPoint) { alterState.spreadPoint.remove(); alterState.spreadPoint = null; }
  if (alterState.joinPoints1) { alterState.joinPoints1.forEach(p => p.remove()); alterState.joinPoints1 = []; }
  if (alterState.joinPoints2) { alterState.joinPoints2.forEach(p => p.remove()); alterState.joinPoints2 = []; }
  
  const rasters = paperProject.activeLayer.getItems({ match: (i: paper.Item) => i.className === 'Raster' });
  rasters.forEach(r => r.remove());
  
  const hiddenItems: { item: paper.Item; parent: paper.Item | null; index: number }[] = [];
  const visibleItems: paper.Item[] = [];
  
  const purgeInvisible = (item: paper.Item) => {
    if (!item.visible) {
      hiddenItems.push({
        item,
        parent: item.parent,
        index: item.parent ? item.parent.children.indexOf(item) : -1
      });
      item.remove();
    } else if (item.children && item.className !== 'CompoundPath') {
      for (let i = item.children.length - 1; i >= 0; i--) {
        purgeInvisible(item.children[i]);
      }
      visibleItems.push(item);
    } else {
      visibleItems.push(item);
    }
  };
  
  const topLevelChildren = [...paperProject.activeLayer.children];
  topLevelChildren.forEach(purgeInvisible);
  
  const bounds = paperProject.activeLayer.bounds;
  const offset = new paperCore.Point(-bounds.x, -bounds.y);
  
  visibleItems.forEach(item => item.translate(offset));
  
  let finalSvg = paperProject.exportSVG({ asString: true, bounds: 'content' }) as string;
  
  visibleItems.forEach(item => item.translate(new paperCore.Point(-offset.x, -offset.y)));
  
  hiddenItems.forEach(record => {
    if (record.parent) {
      if (record.index !== -1 && record.index <= record.parent.children.length) {
        record.parent.insertChild(record.index, record.item);
      } else {
        record.parent.addChild(record.item);
      }
    } else {
      paperProject.activeLayer.addChild(record.item);
    }
  });
  
  if (!finalSvg.includes('xmlns=')) {
    finalSvg = finalSvg.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  
  finalSvg = finalSvg.replace(/\bwidth="([^"p]+)"/, (_, w) => `width="${w}pt"`);
  finalSvg = finalSvg.replace(/\bheight="([^"p]+)"/, (_, h) => `height="${h}pt"`);

  return finalSvg;
}

export async function importSvgEngine(paperCore: any, paperProject: paper.Project, svgData: string): Promise<void> {
  return new Promise((resolve) => {
    // Paper.js ignores x/y attributes on nested <svg> elements (which we use for stitched pages).
    // We must convert them to <g transform="translate(x, y)"> so they don't overlap.
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgData, "image/svg+xml");
    const root = doc.documentElement;
    
    // 0. Remove width and height if viewBox exists to prevent Paper.js from misinterpreting "in" or "cm" as raw pixels
    // which scales the entire imported SVG down to sub-pixel sizes.
    if (root.hasAttribute("viewBox")) {
      root.removeAttribute("width");
      root.removeAttribute("height");
    }

    // 1. Physically remove elements that are hidden via CSS, because Paper.js ignores CSS
    const styleTags = Array.from(root.querySelectorAll("style"));
    const cssText = styleTags.map(s => s.textContent).join(" ");
    
    const hiddenIds = Array.from(cssText.matchAll(/data-style-group-id="([^"]+)"[^\{]*\{\s*display:\s*none/gi))
      .map(m => m[1]);
    hiddenIds.forEach(id => {
      const els = Array.from(root.querySelectorAll(`[data-style-group-id="${id}"]`));
      els.forEach(el => el.remove());
    });

    // Remove any background rects with url pattern fills because Paper.js renders them as solid black blocks
    const patternRects = Array.from(root.querySelectorAll("rect[fill^='url(']"));
    patternRects.forEach(rect => rect.remove());

    // 2. Flatten <tspan> tags into <text> tags to fix Paper.js coordinate addition bugs
    const texts = Array.from(root.querySelectorAll("text"));
    texts.forEach(textEl => {
      const tspans = Array.from(textEl.querySelectorAll("tspan"));
      if (tspans.length > 0) {
        const firstTspan = tspans.find(ts => ts.hasAttribute("x") || ts.hasAttribute("y"));
        if (firstTspan) {
          if (firstTspan.hasAttribute("x")) textEl.setAttribute("x", firstTspan.getAttribute("x")!);
          if (firstTspan.hasAttribute("y")) textEl.setAttribute("y", firstTspan.getAttribute("y")!);
        }
        // Extract text content and remove child tspan elements
        const content = textEl.textContent;
        while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
        textEl.textContent = content;
      }
    });

    // 3. Fix Paper.js nested SVG bugs by converting to <g> tags
    const nestedSvgs = Array.from(root.querySelectorAll("svg.pattern-page"));
    
    nestedSvgs.forEach((nestedSvg) => {
      const x = nestedSvg.getAttribute("x") || "0";
      const y = nestedSvg.getAttribute("y") || "0";
      
      const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("id", `pattern-page-translate_${x}_${y}`);
      
      while (nestedSvg.firstChild) {
        g.appendChild(nestedSvg.firstChild);
      }
      nestedSvg.parentNode?.replaceChild(g, nestedSvg);
    });
    
    // 4. Strip all clip-path attributes and clipPath elements to prevent Paper.js clipping bugs
    // We were previously removing clipMasks after import, but Paper.js has bugs where un-clipping groups
    // or removing clip masks can cause the remaining items (like lines) to become invisible or used as masks.
    const clipPaths = Array.from(root.querySelectorAll("clipPath"));
    clipPaths.forEach(cp => cp.remove());
    const clippedEls = Array.from(root.querySelectorAll("[clip-path]"));
    clippedEls.forEach(el => el.removeAttribute("clip-path"));

    const serializer = new XMLSerializer();
    const processedSvgData = serializer.serializeToString(doc);

    paperProject.importSVG(processedSvgData, {
      onLoad: (item: paper.Item) => {
        // Translate the stitched pages manually using Paper.js API
        const pages = item.getItems({ match: (i: paper.Item) => i.name && i.name.startsWith("pattern-page-translate_") });
        pages.forEach(page => {
          if (page.name) {
            const parts = page.name.split("_");
            if (parts.length === 3) {
              const tx = parseFloat(parts[1]);
              const ty = parseFloat(parts[2]);
              page.translate(new paperCore.Point(tx, ty));
            }
          }
        });

        // Adjust view to fit the imported SVG
        paperCore.view.center = item.bounds.center;
        // Scale to fit (roughly)
        const ratio = Math.min(
          paperCore.view.bounds.width / item.bounds.width,
          paperCore.view.bounds.height / item.bounds.height
        ) * 0.9;
        paperCore.view.zoom = ratio;

        resolve();
      }
    });
  });
}
