/**
 * WebGL tile renderer for the project view.
 *
 * Replaces the CSS matrix3d approach on a live SVG DOM, which caused the browser
 * to re-rasterize thousands of DOM nodes on every pan frame.
 *
 * Each SVG tile is rasterized lazily (only when it first becomes visible) into a
 * GPU texture. During panning the vertex shader applies the perspective calibration
 * matrix in clip space with a non-trivial gl_Position.w, giving perspective-correct
 * texture interpolation for free via WebGL's standard varying interpolation.
 *
 * Color theme processing (optional push-darks gamma → contrast → recolor matrix) is
 * done entirely in the fragment shader — zero CPU cost per frame.
 * Push-darks is only applied when recoloring (dark/green theme); for light theme the
 * SVG rasterization is used as-is so colors are not distorted.
 */

import type { Matrix3x3 } from "@/views/project-engine";
import { TileCache, getOptimalTileSize, getVisibleTiles, type RasterSource } from "@/views/project-tiles";

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

const VERT_SRC = /* glsl */`
  attribute vec2 a_svgPos;
  attribute vec2 a_texCoord;

  // Row-major 3×3 perspective matrix (SVG coords → screen coords in CSS px).
  uniform float u_m[9];
  // Viewport in CSS px — used for NDC conversion regardless of canvas DPR sizing.
  uniform vec2 u_viewport;

  varying vec2 v_texCoord;

  void main() {
    float x = a_svgPos.x, y = a_svgPos.y;
    // Homogeneous multiply: [row0, row1, row2] · [x, y, 1]
    float px = u_m[0]*x + u_m[1]*y + u_m[2]; // screen x in CSS px (pre-divide)
    float py = u_m[3]*x + u_m[4]*y + u_m[5]; // screen y in CSS px (pre-divide)
    float pw = u_m[6]*x + u_m[7]*y + u_m[8]; // perspective divisor

    // Keep pw as gl_Position.w so WebGL performs perspective-correct
    // interpolation of v_texCoord across the quad automatically.
    gl_Position = vec4(
      px * 2.0 / u_viewport.x - pw,   // clipX = (screenX/vW*2 - 1) * pw
      pw - py * 2.0 / u_viewport.y,   // clipY (Y flipped, same form)
      0.0,
      pw
    );
    v_texCoord = a_texCoord;
  }
`;

const FRAG_SRC = /* glsl */`
  precision mediump float;

  uniform sampler2D u_tex;

  // push-darks + contrast (only used when recoloring; gamma=1/contrast=1 = identity)
  uniform float u_gamma;    // 1.0 (identity) or 2.0 (push-darks for dark theme)
  uniform float u_contrast; // 1.0 (identity) or 1.5

  // Optional recolor (dark / green / custom theme)
  uniform bool  u_useRecolor;
  uniform float u_colorMatrix[9]; // row-major 3×3 applied to RGB
  uniform vec3  u_colorOffset;    // added after matrix multiply

  varying vec2 v_texCoord;

  void main() {
    vec4 c = texture2D(u_tex, v_texCoord);
    if (c.a < 0.01) { gl_FragColor = vec4(0.0); return; }

    if (u_useRecolor) {
      // push-darks: gamma compresses highlights so anti-aliased edges look sharp on dark bg
      c.rgb = pow(c.rgb, vec3(u_gamma));
      c.rgb = clamp((c.rgb - 0.5) * u_contrast + 0.5, 0.0, 1.0);

      // recolor (dark = invert to white lines on black, green = green lines, etc.)
      vec3 orig = c.rgb;
      c.r = u_colorMatrix[0]*orig.r + u_colorMatrix[1]*orig.g + u_colorMatrix[2]*orig.b + u_colorOffset.r;
      c.g = u_colorMatrix[3]*orig.r + u_colorMatrix[4]*orig.g + u_colorMatrix[5]*orig.b + u_colorOffset.g;
      c.b = u_colorMatrix[6]*orig.r + u_colorMatrix[7]*orig.g + u_colorMatrix[8]*orig.b + u_colorOffset.b;
      c.rgb = clamp(c.rgb, 0.0, 1.0);
    }

    gl_FragColor = c;
  }
`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function compileShader(gl: WebGLRenderingContext, src: string, type: number): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

function linkProgram(gl: WebGLRenderingContext, vert: string, frag: string): WebGLProgram {
  const program = gl.createProgram()!;
  gl.attachShader(program, compileShader(gl, vert, gl.VERTEX_SHADER));
  gl.attachShader(program, compileShader(gl, frag, gl.FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link error: ${log}`);
  }
  return program;
}

/**
 * Parse a CSS hex color into the 3×3 matrix + offset that maps
 * black→hex and white→black (matching the existing feColorMatrix recolor filter).
 */
export function parseRecolourHex(hex: string): { matrix: Float32Array; offset: Float32Array } {
  const v = hex.replace("#", "");
  const n = v.length === 3 ? `${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}` : v;
  const p = parseInt(n, 16);
  const r = ((p >> 16) & 255) / 255;
  const g = ((p >> 8) & 255) / 255;
  const b = (p & 255) / 255;
  return {
    matrix: new Float32Array([
      -r * 0.2126, -r * 0.7152, -r * 0.0722,
      -g * 0.2126, -g * 0.7152, -g * 0.0722,
      -b * 0.2126, -b * 0.7152, -b * 0.0722,
    ]),
    offset: new Float32Array([r, g, b]),
  };
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

interface ShaderLocs {
  a_svgPos: number;
  a_texCoord: number;
  u_m: WebGLUniformLocation;
  u_viewport: WebGLUniformLocation;
  u_tex: WebGLUniformLocation;
  u_gamma: WebGLUniformLocation;
  u_contrast: WebGLUniformLocation;
  u_useRecolor: WebGLUniformLocation;
  u_colorMatrix: WebGLUniformLocation;
  u_colorOffset: WebGLUniformLocation;
}

export class WebGLTileRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private loc: ShaderLocs;
  private vertBuf: WebGLBuffer;
  private texCache = new Map<string, WebGLTexture>();
  readonly tiles: TileCache;
  private lastSvgText = "";
  private lastLineWeight: number | undefined;
  private tileReadyScheduled = false;

  /** Called (debounced to one rAF) whenever a new tile becomes available.
   *  Wire this to updateTransform() in the view so the canvas re-renders. */
  onTileReady: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: true,
      premultipliedAlpha: false,
    });
    if (!gl) throw new Error("WebGL not supported on this device");
    this.gl = gl;

    this.tiles = new TileCache();
    this.program = linkProgram(gl, VERT_SRC, FRAG_SRC);
    this.vertBuf = gl.createBuffer()!;

    const u = (name: string) => gl.getUniformLocation(this.program, name)!;
    this.loc = {
      a_svgPos: gl.getAttribLocation(this.program, "a_svgPos"),
      a_texCoord: gl.getAttribLocation(this.program, "a_texCoord"),
      u_m: u("u_m"),
      u_viewport: u("u_viewport"),
      u_tex: u("u_tex"),
      u_gamma: u("u_gamma"),
      u_contrast: u("u_contrast"),
      u_useRecolor: u("u_useRecolor"),
      u_colorMatrix: u("u_colorMatrix"),
      u_colorOffset: u("u_colorOffset"),
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  get tileSize(): number { return this.tiles.tileSize; }
  get svgUnitsPerTile(): number { return this.tiles.svgUnitsPerTile; }

  /**
   * Set a new SVG pattern. Clears GPU texture cache. Tiles rasterize lazily
   * on first appearance in render() — no eager main-thread work here.
   */
  setPattern(svgText: string, width: number, height: number, lineWeight?: number): void {
    this.lastSvgText = svgText;
    this.lastLineWeight = lineWeight;

    // Inject line-weight style override
    const processedSvg = lineWeight !== undefined
      ? injectSvgStyle(svgText, `path,line,polyline,polygon,circle,ellipse,rect{stroke-width:${lineWeight}px!important}`)
      : svgText;

    const gl = this.gl;
    const tileSize = getOptimalTileSize(gl);
    const dpr = window.devicePixelRatio || 1;

    // Clear GPU textures for old pattern
    this.texCache.forEach(t => gl.deleteTexture(t));
    this.texCache.clear();

    // Reset tile cache — no eager rasterization; tiles start on first render()
    this.tiles.setPattern(processedSvg, width, height, tileSize, dpr);
  }

  /** Re-rasterize with an updated line weight without reloading the SVG. */
  updateLineWeight(lineWeight: number): void {
    if (this.lastSvgText) {
      this.setPattern(this.lastSvgText, this.tiles.svgWidth, this.tiles.svgHeight, lineWeight);
    }
  }

  private uploadTile(tx: number, ty: number, src: RasterSource): void {
    const gl = this.gl;
    const key = `${tx},${ty}`;
    if (this.texCache.has(key)) return;

    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
    this.texCache.set(key, tex);
    this.scheduleNotify();
  }

  private scheduleNotify(): void {
    if (this.tileReadyScheduled) return;
    this.tileReadyScheduled = true;
    requestAnimationFrame(() => {
      this.tileReadyScheduled = false;
      this.onTileReady?.();
    });
  }

  /**
   * Render all visible tiles with the given perspective matrix and theme.
   * Triggers lazy rasterization for any visible tiles not yet cached.
   *
   * @param matrix      Row-major 3×3 matrix (SVG coords → screen coords in CSS px)
   * @param viewportW   Viewport width in CSS px
   * @param viewportH   Viewport height in CSS px
   * @param recolourHex Optional hex color for the recolor filter (dark/green theme)
   */
  render(
    matrix: Matrix3x3,
    viewportW: number,
    viewportH: number,
    recolourHex?: string
  ): void {
    const gl = this.gl;
    const dpr = window.devicePixelRatio || 1;

    // Canvas backing store is in physical pixels for sharp Retina rendering.
    // u_viewport stays in CSS px so the matrix (which outputs CSS px) works correctly.
    const physW = Math.round(viewportW * dpr);
    const physH = Math.round(viewportH * dpr);
    if (this.canvas.width !== physW || this.canvas.height !== physH) {
      this.canvas.width = physW;
      this.canvas.height = physH;
      gl.viewport(0, 0, physW, physH);
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const svgW = this.tiles.svgWidth;
    const svgH = this.tiles.svgHeight;
    if (!svgW || !svgH) return;

    const spt = this.tiles.svgUnitsPerTile;
    const visible = getVisibleTiles(matrix, viewportW, viewportH, svgW, svgH, spt);
    if (visible.length === 0) return;

    gl.useProgram(this.program);
    gl.uniform1fv(this.loc.u_m, matrix as number[]);
    // Pass CSS px viewport — shader uses this for NDC conversion, matching matrix output
    gl.uniform2f(this.loc.u_viewport, viewportW, viewportH);

    if (recolourHex) {
      // Push-darks only makes sense for dark/tinted themes where lines need boost
      gl.uniform1f(this.loc.u_gamma, 2.0);
      gl.uniform1f(this.loc.u_contrast, 1.5);
      const { matrix: cm, offset } = parseRecolourHex(recolourHex);
      gl.uniform1i(this.loc.u_useRecolor, 1);
      gl.uniform1fv(this.loc.u_colorMatrix, cm);
      gl.uniform3fv(this.loc.u_colorOffset, offset);
    } else {
      // Light theme: identity — pass SVG colors through unchanged
      gl.uniform1f(this.loc.u_gamma, 1.0);
      gl.uniform1f(this.loc.u_contrast, 1.0);
      gl.uniform1i(this.loc.u_useRecolor, 0);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.loc.u_tex, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertBuf);

    const FLOAT = Float32Array.BYTES_PER_ELEMENT;
    const STRIDE = 4 * FLOAT; // (svgX, svgY, u, v) per vertex = 16 bytes
    gl.enableVertexAttribArray(this.loc.a_svgPos);
    gl.enableVertexAttribArray(this.loc.a_texCoord);
    gl.vertexAttribPointer(this.loc.a_svgPos,   2, gl.FLOAT, false, STRIDE, 0);
    gl.vertexAttribPointer(this.loc.a_texCoord, 2, gl.FLOAT, false, STRIDE, 2 * FLOAT);

    const ts = this.tiles.tileSize;

    for (const { tx, ty } of visible) {
      const key = `${tx},${ty}`;
      let tex = this.texCache.get(key);

      if (!tex) {
        const cached = this.tiles.getTile(tx, ty);
        if (cached) {
          this.uploadTile(tx, ty, cached);
          tex = this.texCache.get(key);
        } else {
          // Trigger lazy rasterization; tile will appear on next notified render
          this.tiles.ensureTile(tx, ty)
            .then(src => this.uploadTile(tx, ty, src))
            .catch(() => {/* stale session or rasterize error, silently skip */});
          continue;
        }
      }
      if (!tex) continue;

      // Quad in SVG coordinate space using svgUnitsPerTile for coverage
      const x0 = tx * spt;
      const y0 = ty * spt;
      const x1 = Math.min((tx + 1) * spt, svgW);
      const y1 = Math.min((ty + 1) * spt, svgH);

      // UV coords — the tile texture is always ts×ts; edge tiles use a fraction of it
      const u1 = (x1 - x0) / spt;
      const v1 = (y1 - y0) / spt;

      // Two CCW triangles forming a quad
      const verts = new Float32Array([
        x0, y0, 0,  0,
        x1, y0, u1, 0,
        x0, y1, 0,  v1,
        x1, y0, u1, 0,
        x1, y1, u1, v1,
        x0, y1, 0,  v1,
      ]);

      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  /** Free all GPU resources. */
  destroy(): void {
    this.texCache.forEach(t => this.gl.deleteTexture(t));
    this.texCache.clear();
    this.tiles.destroy();
    this.gl.deleteBuffer(this.vertBuf);
    this.gl.deleteProgram(this.program);
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

/** Inject a <style> block into the SVG's root element. */
function injectSvgStyle(svgText: string, css: string): string {
  const styleTag = `<style>${css}</style>`;
  return svgText.replace(/(<svg[^>]*>)/, `$1${styleTag}`);
}
