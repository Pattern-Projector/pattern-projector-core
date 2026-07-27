import { state } from "@/state";
import type paper from "paper";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export type AlterationMode = "none" | "slash_spread" | "join";
export type SlashSpreadStep = "select" | "slash" | "pivot" | "spread" | "apply";
export type JoinStep = "select1" | "select2" | "line1" | "line2" | "apply";
export type SpreadUnit = "cm" | "in";
export type SpreadDirection = "add" | "remove";

export interface AlterState {
  mode: AlterationMode;
  slashSpreadStep: SlashSpreadStep;
  joinStep: JoinStep;
  spreadAmount: number;
  spreadUnit: SpreadUnit;
  spreadDirection: SpreadDirection;

  // Canvas elements state
  slashLine: paper.Path.Line | null;
  pivotPoint: paper.Path.Circle | null;
  spreadPoint: paper.Path.Circle | null;
  joinLine1: paper.Path.Line | null;
  joinLine2: paper.Path.Line | null;

  // Selected items state
  splitSideA: paper.Item[];
  splitSideB: paper.Item[];
  piece1Items: paper.Item[];
  piece2Items: paper.Item[];
}

export const alterState: AlterState = {
  mode: "none",
  slashSpreadStep: "select",
  joinStep: "select1",
  spreadAmount: parseFloat(localStorage.getItem(STORAGE_KEYS.SPREAD_AMOUNT) || "1"),
  spreadUnit: (localStorage.getItem(STORAGE_KEYS.SPREAD_UNIT) as SpreadUnit) || "in",
  spreadDirection: (localStorage.getItem(STORAGE_KEYS.SPREAD_DIRECTION) as SpreadDirection) || "add",
  slashLine: null,
  pivotPoint: null,
  spreadPoint: null,
  joinLine1: null,
  joinLine2: null,
  splitSideA: [],
  splitSideB: [],
  piece1Items: [],
  piece2Items: [],
};

// Actions passed to the UI layer
export interface AlterActions {
  setMode: (mode: AlterationMode) => void;
  cancel: () => void;
  confirmSelection: () => void;
  applySpread: (amount: number, unit: SpreadUnit, direction: SpreadDirection) => void;
  applyJoin: () => void;
  exportSvg: () => void;
  done: () => void;
}

// Engine functions that require the paper.js Project instance
export function applyJoinEngine(paperProject: paper.Project, recenterView: () => void, refreshUI: () => void, activateTool: () => void) {
  if (!alterState.joinLine1 || !alterState.joinLine2 || !paperProject) return;

  const p1Start = alterState.joinLine1.firstSegment.point;
  const p1End = alterState.joinLine1.lastSegment.point;
  const p2Start = alterState.joinLine2.firstSegment.point;
  const p2End = alterState.joinLine2.lastSegment.point;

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

  alterState.joinLine1.remove(); alterState.joinLine1 = null;
  alterState.joinLine2.remove(); alterState.joinLine2 = null;
  alterState.joinStep = "apply";
  
  recenterView();
  refreshUI();
  activateTool();
}

export function applySpreadEngine(amount: number, unit: SpreadUnit, direction: SpreadDirection, recenterView: () => void, refreshUI: () => void) {
  if (!alterState.pivotPoint || !alterState.spreadPoint || alterState.splitSideB.length === 0) return;
  alterState.spreadAmount = amount;
  alterState.spreadUnit = unit;
  alterState.spreadDirection = direction;
  localStorage.setItem(STORAGE_KEYS.SPREAD_AMOUNT, String(amount));
  localStorage.setItem(STORAGE_KEYS.SPREAD_UNIT, unit);
  localStorage.setItem(STORAGE_KEYS.SPREAD_DIRECTION, direction);

  const amountMm = unit === "cm" ? amount * 10 : amount * 25.4;
  const signedMm = direction === "add" ? -amountMm : amountMm;

  const armLength = alterState.spreadPoint.position.subtract(alterState.pivotPoint.position).length;
  if (armLength < 1) return;

  const angleRad = signedMm / armLength;
  const angleDeg = (angleRad * 180) / Math.PI;

  for (const item of alterState.splitSideB) {
    item.rotate(angleDeg, alterState.pivotPoint.position);
  }
  alterState.spreadPoint.rotate(angleDeg, alterState.pivotPoint.position);

  recenterView();
  refreshUI();
}

export function exportSvgEngine(paperCore: any, paperProject: paper.Project) {
  if (!paperProject) return;
  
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
  if (alterState.joinLine1) { alterState.joinLine1.remove(); alterState.joinLine1 = null; }
  if (alterState.joinLine2) { alterState.joinLine2.remove(); alterState.joinLine2 = null; }
  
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
  
  finalSvg = finalSvg.replace(/width="([^"p]+)"/, (_, w) => `width="${w}pt"`);
  finalSvg = finalSvg.replace(/height="([^"p]+)"/, (_, h) => `height="${h}pt"`);

  const blob = new Blob([finalSvg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (state.currentFileName.replace(/\.[^.]+$/, "") || "pattern") + "-altered.svg";
  a.click();
  URL.revokeObjectURL(url);
}

export async function importSvgEngine(paperCore: any, paperProject: paper.Project, svgData: string): Promise<void> {
  return new Promise((resolve) => {
    // Paper.js ignores x/y attributes on nested <svg> elements (which we use for stitched pages).
    // We must convert them to <g transform="translate(x, y)"> so they don't overlap.
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgData, "image/svg+xml");
    const root = doc.documentElement;
    
    // 1. Physically remove elements that are hidden via CSS, because Paper.js ignores CSS
    const styleTags = Array.from(root.querySelectorAll("style"));
    const cssText = styleTags.map(s => s.textContent).join(" ");
    const hiddenIds = new Set<string>();
    // Use a more robust regex that allows for other selectors before the { display: none
    const regex = /data-style-group-id="([^"]+)"[^\{]*\{\s*display:\s*none/gi;
    let match;
    while ((match = regex.exec(cssText)) !== null) {
      hiddenIds.add(match[1]);
    }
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


        // Remove all clipping masks to prevent pieces from disappearing when moved
        const clipItems = item.getItems({ match: (i: paper.Item) => i.clipMask });
        clipItems.forEach(c => {
          if (c.parent && c.parent.className === 'Group') {
            (c.parent as paper.Group).clipped = false;
          }
          c.remove();
        });

        resolve();
      }
    });
  });
}
