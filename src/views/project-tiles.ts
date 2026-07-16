/**
 * SVG tile rasterization and cache management for the WebGL pattern renderer.
 *
 * Key design decisions:
 * - Lazy: tiles are NEVER rasterized eagerly. Only visible tiles (from render())
 *   trigger rasterization, keeping the main thread free during load.
 * - Concurrent limit: at most MAX_CONCURRENT tiles rasterize simultaneously so a
 *   large SVG doesn't flood the browser with simultaneous blob URL loads.
 * - DPR-aware: each tile is rendered at tileSize CSS pixels but the SVG viewBox
 *   covers tileSize/dpr SVG units, giving full Retina resolution at no extra GPU memory.
 */

import type { Matrix3x3 } from "@/views/project-engine";
import { transformPoint } from "@/views/project-engine";

const MAX_CONCURRENT = 2; // max simultaneous SVG renders

export interface TileCoord {
  tx: number;
  ty: number;
}

/** Pick the largest tile size that the device's GPU supports, capped at 1024. */
export function getOptimalTileSize(gl: WebGLRenderingContext): number {
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  if (maxTex >= 4096) return 1024;
  if (maxTex >= 2048) return 512;
  return Math.min(256, maxTex);
}

/**
 * Returns tile coordinates whose screen-space bounding box overlaps the viewport.
 * Uses the forward matrix (SVG → screen CSS px) to project each tile's corners.
 */
export function getVisibleTiles(
  matrix: Matrix3x3,
  viewportW: number,
  viewportH: number,
  svgW: number,
  svgH: number,
  svgUnitsPerTile: number
): TileCoord[] {
  const numX = Math.ceil(svgW / svgUnitsPerTile);
  const numY = Math.ceil(svgH / svgUnitsPerTile);
  const visible: TileCoord[] = [];

  for (let ty = 0; ty < numY; ty++) {
    for (let tx = 0; tx < numX; tx++) {
      const x0 = tx * svgUnitsPerTile;
      const y0 = ty * svgUnitsPerTile;
      const x1 = Math.min((tx + 1) * svgUnitsPerTile, svgW);
      const y1 = Math.min((ty + 1) * svgUnitsPerTile, svgH);

      const corners = [
        transformPoint({ x: x0, y: y0 }, matrix),
        transformPoint({ x: x1, y: y0 }, matrix),
        transformPoint({ x: x1, y: y1 }, matrix),
        transformPoint({ x: x0, y: y1 }, matrix),
      ];

      const sMinX = Math.min(...corners.map(c => c.x));
      const sMaxX = Math.max(...corners.map(c => c.x));
      const sMinY = Math.min(...corners.map(c => c.y));
      const sMaxY = Math.max(...corners.map(c => c.y));

      if (sMaxX > 0 && sMinX < viewportW && sMaxY > 0 && sMinY < viewportH) {
        visible.push({ tx, ty });
      }
    }
  }
  return visible;
}

/** Rewrite the root <svg> element's width, height, and viewBox via string replacement. */
function buildTileSvg(
  svgText: string,
  x0: number, y0: number,
  svgTileW: number, svgTileH: number,  // SVG unit coverage
  pixW: number, pixH: number           // pixel output size
): string {
  return svgText.replace(
    /<svg([^>]*)>/,
    (_match, attrs: string) => {
      const cleaned = attrs
        .replace(/\s+width="[^"]*"/g, "")
        .replace(/\s+height="[^"]*"/g, "")
        .replace(/\s+viewBox="[^"]*"/gi, "");
      return `<svg${cleaned} width="${pixW}" height="${pixH}" viewBox="${x0} ${y0} ${svgTileW} ${svgTileH}">`;
    }
  );
}

export type RasterSource = ImageBitmap | HTMLCanvasElement;

export class TileCache {
  private svgText = "";
  private bitmapCache = new Map<string, RasterSource>();
  private pendingCache = new Map<string, Promise<RasterSource>>();
  private taskQueue: (() => void)[] = [];
  private activeTasks = 0;
  private sessionId = 0; // incremented on setPattern to cancel stale work

  svgWidth = 0;
  svgHeight = 0;
  /** GPU texture size in pixels (e.g. 1024) */
  tileSize = 512;
  /** SVG units covered per tile = tileSize / dpr */
  svgUnitsPerTile = 512;

  /** Replace current pattern. Clears all cached tiles and cancels pending work. */
  setPattern(svgText: string, width: number, height: number, tileSize: number, dpr: number): void {
    this.sessionId++;
    this.taskQueue.length = 0; // cancel queued (not-yet-started) tasks

    this.bitmapCache.forEach(src => {
      if (src instanceof ImageBitmap) src.close();
    });
    this.bitmapCache.clear();
    this.pendingCache.clear();

    this.svgText = svgText;
    this.svgWidth = width;
    this.svgHeight = height;
    this.tileSize = tileSize;
    // Each tile covers fewer SVG units on HiDPI so we render at full physical resolution
    this.svgUnitsPerTile = tileSize / dpr;
  }

  /** Synchronously return a cached tile, or null. */
  getTile(tx: number, ty: number): RasterSource | null {
    return this.bitmapCache.get(`${tx},${ty}`) ?? null;
  }

  /** Start rasterization of a tile if not already started/cached. */
  ensureTile(tx: number, ty: number): Promise<RasterSource> {
    const key = `${tx},${ty}`;
    const cached = this.bitmapCache.get(key);
    if (cached) return Promise.resolve(cached);

    const pending = this.pendingCache.get(key);
    if (pending) return pending;

    const sessionAtStart = this.sessionId;
    const promise = new Promise<RasterSource>((resolve, reject) => {
      const run = () => {
        // Session changed → pattern replaced, abandon this tile
        if (this.sessionId !== sessionAtStart) { this.finishTask(); reject(new Error("stale")); return; }
        this.activeTasks++;
        this.rasterize(tx, ty, sessionAtStart)
          .then(src => {
            this.finishTask();
            if (this.sessionId === sessionAtStart) {
              this.bitmapCache.set(key, src);
              this.pendingCache.delete(key);
              resolve(src);
            } else {
              if (src instanceof ImageBitmap) src.close();
              reject(new Error("stale"));
            }
          })
          .catch(err => { this.finishTask(); reject(err); });
      };

      if (this.activeTasks < MAX_CONCURRENT) {
        run();
      } else {
        this.taskQueue.push(run);
      }
    });

    this.pendingCache.set(key, promise);
    return promise;
  }

  private finishTask(): void {
    this.activeTasks--;
    while (this.activeTasks < MAX_CONCURRENT && this.taskQueue.length > 0) {
      const next = this.taskQueue.shift()!;
      next();
    }
  }

  private rasterize(tx: number, ty: number, _sessionId: number): Promise<RasterSource> {
    const ts = this.tileSize;
    const spt = this.svgUnitsPerTile;
    const x0 = tx * spt;
    const y0 = ty * spt;
    const svgTileW = Math.min(spt, this.svgWidth - x0);
    const svgTileH = Math.min(spt, this.svgHeight - y0);

    // Pixel dimensions: proportional to SVG tile size, max = tileSize
    const pixW = Math.round(ts * (svgTileW / spt));
    const pixH = Math.round(ts * (svgTileH / spt));

    const tileSvg = buildTileSvg(this.svgText, x0, y0, svgTileW, svgTileH, pixW, pixH);
    const blob = new Blob([tileSvg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);

    const img = new Image(pixW, pixH);
    return new Promise<RasterSource>((resolve, reject) => {
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement("canvas");
        canvas.width = ts;
        canvas.height = ts;
        const ctx = canvas.getContext("2d")!;
        // Draw image into top-left of the tile canvas; remaining area is transparent
        ctx.drawImage(img, 0, 0, pixW, pixH);

        if (typeof createImageBitmap !== "undefined") {
          createImageBitmap(canvas).then(resolve).catch(() => resolve(canvas));
        } else {
          resolve(canvas);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Tile rasterization failed for (${tx},${ty})`));
      };
      img.src = url;
    });
  }

  getNumTilesX(): number { return Math.ceil(this.svgWidth / this.svgUnitsPerTile); }
  getNumTilesY(): number { return Math.ceil(this.svgHeight / this.svgUnitsPerTile); }

  destroy(): void {
    this.sessionId++;
    this.taskQueue.length = 0;
    this.bitmapCache.forEach(src => {
      if (src instanceof ImageBitmap) src.close();
    });
    this.bitmapCache.clear();
    this.pendingCache.clear();
    this.svgText = "";
  }
}
