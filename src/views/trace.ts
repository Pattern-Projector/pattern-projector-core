import { state, type ViewResult } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderPiecesPanel } from "@/views/trace-pieces";
import { renderHeader } from "@/components/header";
import { renderStepper } from "@/components/stepper";
import { getBezierPoint, getBezierNormal, getPpi, getRotationMatrix, getPathVertices, getMirroredElements, getUnfoldedPieceBounds, warpImageToCanvas, getImageQuadCoords, getWarpBounds } from "./trace-math";
import { toMatrix3dString } from "@/lib/canvas-utils";
import { exportSvgContent } from "@/lib/pdf-export";

import { setupTraceGestures } from "@/views/trace-gestures";
import { getMagnifierPosition } from "@/lib/magnifier";

type TraceTab = "setup" | "trace";
// activeTab will be determined dynamically in renderTraceView

export async function renderTraceView(): Promise<ViewResult> {
  await Engine.loadPatternSettings(state.currentFileName);
  const imageUrl = Engine.getImageUrl();
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(state.currentFileName);
  let activeTab: TraceTab = isImage ? "setup" : "trace";
  let currentImageBounds = { minX: 0, minY: 0, maxX: 2304, maxY: 1536, width: 2304, height: 1536 };

  let cachedImg: HTMLImageElement | null = null;
  let cachedImgSrc = "";

  function getLoadedImage(url: string, onLoad: () => void): HTMLImageElement | null {
    if (!url) return null;
    if (cachedImg && cachedImgSrc === url && cachedImg.complete && cachedImg.naturalWidth > 0) {
      return cachedImg;
    }
    if (!cachedImg || cachedImgSrc !== url) {
      cachedImgSrc = url;
      cachedImg = new Image();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        cachedImg.crossOrigin = "anonymous";
      }
      cachedImg.onload = () => onLoad();
      cachedImg.src = url;
    }
    return (cachedImg.complete && cachedImg.naturalWidth > 0) ? cachedImg : null;
  }

  const workspace = el("div", { class: "trace-workspace", style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none;" }) as HTMLElement;
  const svgContainer = el("div", { style: "position: absolute; top: 0; left: 0; transform-origin: 0 0; width: 100%; height: 100%; will-change: transform;" }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  const backgroundCanvas = el("canvas", { 
    class: "trace-background-canvas", 
    style: "position: absolute; top: 0; left: 0; pointer-events: none;" 
  }) as HTMLCanvasElement;
  svgContainer.appendChild(backgroundCanvas);

  const setupBackgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  
  const traceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10;" }) as SVGElement;
  svgContainer.appendChild(traceSvg);

  const magContent = el("div", { class: "magnifier-content trace-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: block;` });
  const magBackgroundCanvas = el("canvas", { 
    class: "trace-background-canvas", 
    style: "position: absolute; top: 0; left: 0; pointer-events: none;" 
  }) as HTMLCanvasElement;
  magContent.appendChild(magBackgroundCanvas);
  
  const magTraceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10; background-color: transparent !important;" }) as SVGElement;
  magContent.appendChild(magTraceSvg);

  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);

  let setupLayer: HTMLElement | null = null;

  const getSetupLayer = (): HTMLElement => {
    if (!setupLayer) {
      setupLayer = renderCalibrateGrid(Engine.settings, { 
        onUpdate: () => {
          if (setupLayer && setupLayer.clientWidth > 50) {
            Engine.settings.setupWidth = setupLayer.clientWidth;
            Engine.settings.setupHeight = setupLayer.clientHeight;
          }
        }, 
        content: [setupBackgroundLayer],
        theme: "light", // Document imagery typically requires light-mode calibration lines
        isLoaded: () => true,
        onSave: () => {
          if (setupLayer && setupLayer.clientWidth > 50) {
            Engine.settings.setupWidth = setupLayer.clientWidth;
            Engine.settings.setupHeight = setupLayer.clientHeight;
          }
          Engine.saveSettings();
        },
        onResetPoints: (width, height, s) => {
          Engine.recordSnapshot();
          Engine.resetCorners(width, height);
          Engine.saveSettings();
        },
        onDragHandle: (x, y, isDragging) => {
          if (isDragging && setupLayer) {
            const rect = setupLayer.getBoundingClientRect();
            Engine.settings.setupWidth = rect.width;
            Engine.settings.setupHeight = rect.height;
            magnifier.style.display = "block";
            const magPos = getMagnifierPosition({
              cursorX: x,
              cursorY: y,
              magWidth: 250,
              magHeight: 250,
            });
            magnifier.style.left = `${magPos.left}px`;
            magnifier.style.top = `${magPos.top}px`;
            magContent.style.width = `${rect.width}px`;
            magContent.style.height = `${rect.height}px`;
            const localX = x - rect.left;
            const localY = y - rect.top;
            magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px)`;
          } else {
            magnifier.style.display = "none";
          }
        }
      });
    }
    return setupLayer;
  };

  const renderTraceOverlay = () => {
    const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
    const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
    const u = Engine.settings.unit || "in";
    const widthInInches = u === "cm" ? w / 2.54 : w;
    const heightInInches = u === "cm" ? h / 2.54 : h;
    const targetW = widthInInches * 96;
    const targetH = heightInInches * 96;

    let html = `
      <defs>
        <marker id="arrowhead" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="0 0, 6 2, 0 4" fill="var(--highlight)" />
        </marker>
        <marker id="arrowhead-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="0 0, 6 2, 0 4" fill="var(--primary)" />
        </marker>
        <marker id="arrowhead-black" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="0 0, 6 2, 0 4" fill="#000000" />
        </marker>
        <marker id="arrowhead-start" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="6 0, 0 2, 6 4" fill="var(--highlight)" />
        </marker>
        <marker id="arrowhead-start-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="6 0, 0 2, 6 4" fill="var(--primary)" />
        </marker>
        <marker id="arrowhead-start-black" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="6 0, 0 2, 6 4" fill="#000000" />
        </marker>
      </defs>
      <rect x="0" y="0" width="${targetW}" height="${targetH}" fill="none" stroke="var(--primary)" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.6" style="pointer-events: none;" />
    `;

    Engine.settings.pieces.forEach((piece) => {
      if (!piece.visible) return;
      const isActivePiece = piece.id === Engine.settings.activePieceId;

      // Check if piece has been moved completely off the image bounds
      const pb = getUnfoldedPieceBounds(piece);
      const pieceHasContent = piece.lines.length > 0 || piece.texts.length > 0 || piece.stamps.length > 0;
      const hasOverlap = pieceHasContent && (
        pb.maxX >= currentImageBounds.minX &&
        pb.minX <= currentImageBounds.maxX &&
        pb.maxY >= currentImageBounds.minY &&
        pb.minY <= currentImageBounds.maxY
      );
      const isOffImage = !hasOverlap && pieceHasContent;
      const defaultColor = isOffImage ? "#000000" : "var(--highlight)";

      // Find selected path lines if any in active piece
      const selectedLine = (isActivePiece && Engine.settings.selectedLineIndex >= 0) ? piece.lines[Engine.settings.selectedLineIndex] : null;
      const activePathId = isActivePiece ? (Engine.settings.selectedPathId || selectedLine?.pathId || null) : null;
      const selectedPathLines = activePathId
        ? piece.lines.filter((l) => l.pathId === activePathId)
        : (isActivePiece && Engine.settings.selectedLineIndex >= 0 ? [piece.lines[Engine.settings.selectedLineIndex]] : []);

      const selectedPathVertices = isActivePiece ? getPathVertices(selectedPathLines) : [];
      const groupOpacity = isActivePiece ? "1" : "0.6";

      html += `<g data-piece-id="${piece.id}" opacity="${groupOpacity}">`;

      // Draw piece lines
      piece.lines.forEach((line, index) => {
        const isSelected = isActivePiece && selectedPathLines.includes(line);
        const color = isSelected ? "var(--primary)" : defaultColor;
        const weight = 4;
        const legacyLine = line as any;

        let markerHtml = "";
        if (line.isGrainline) {
          const markerSuffix = isSelected ? "-selected" : (isOffImage ? "-black" : "");
          if (line.grainlineArrows === "end" || line.grainlineArrows === "both") {
            markerHtml += `marker-end="url(#arrowhead${markerSuffix})" `;
          }
          if (line.grainlineArrows === "start" || line.grainlineArrows === "both") {
            markerHtml += `marker-start="url(#arrowhead-start${markerSuffix})" `;
          }
        }

        if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
          html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" ${markerHtml}/>`;
        } else if (legacyLine.cx !== undefined && legacyLine.cy !== undefined) {
          html += `<path d="M ${line.x1} ${line.y1} Q ${legacyLine.cx} ${legacyLine.cy} ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" ${markerHtml}/>`;
        } else if (line.isGrainline) {
          html += `<path d="M ${line.x1} ${line.y1} L ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" ${markerHtml}/>`;
        } else {
          html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${color}" stroke-width="${weight}" ${markerHtml}/>`;
        }

        // Render grainline label
        if (line.isGrainline) {
          const label = line.grainlineLabel || "GRAINLINE";
          const midX = (line.x1 + line.x2) / 2;
          const midY = (line.y1 + line.y2) / 2;
          let angle = (Math.atan2(line.y2 - line.y1, line.x2 - line.x1) * 180) / Math.PI;
          if (angle > 90 || angle < -90) angle = (angle + 180) % 360;
          const normal = getBezierNormal(line, 0.5);
          const textOffX = midX - normal.x * 12;
          const textOffY = midY - normal.y * 12;
          html += `<text x="${textOffX}" y="${textOffY}" font-family="sans-serif" font-size="11px" font-weight="600" letter-spacing="1.5px" fill="${color}" transform="rotate(${angle} ${textOffX} ${textOffY})" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none; user-select: none;">${label}</text>`;
        }

        // Invisible hit target
        if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
          html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="transparent" stroke-width="15" fill="none" class="trace-line-hit-target" data-piece-id="${piece.id}" data-line-index="${index}" style="cursor: pointer;" />`;
        } else if (legacyLine.cx !== undefined && legacyLine.cy !== undefined) {
          html += `<path d="M ${line.x1} ${line.y1} Q ${legacyLine.cx} ${legacyLine.cy} ${line.x2} ${line.y2}" stroke="transparent" stroke-width="15" fill="none" class="trace-line-hit-target" data-piece-id="${piece.id}" data-line-index="${index}" style="cursor: pointer;" />`;
        } else {
          html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="transparent" stroke-width="15" class="trace-line-hit-target" data-piece-id="${piece.id}" data-line-index="${index}" style="cursor: pointer;" />`;
        }

        // Render control handles for curved segments in selected path
        if (isSelected && !line.isGrainline) {
          let cx1 = line.cx1; let cy1 = line.cy1;
          let cx2 = line.cx2; let cy2 = line.cy2;

          if (cx1 === undefined && legacyLine.cx !== undefined) {
            cx1 = legacyLine.cx; cy1 = legacyLine.cy;
            cx2 = legacyLine.cx; cy2 = legacyLine.cy;
          }

          if (cx1 !== undefined && cy1 !== undefined && cx2 !== undefined && cy2 !== undefined) {
            html += `<line x1="${line.x1}" y1="${line.y1}" x2="${cx1}" y2="${cy1}" stroke="${color}" stroke-width="1" stroke-dasharray="2 2" />`;
            html += `<line x1="${line.x2}" y1="${line.y2}" x2="${cx2}" y2="${cy2}" stroke="${color}" stroke-width="1" stroke-dasharray="2 2" />`;
            html += `<circle cx="${cx1}" cy="${cy1}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-piece-id="${piece.id}" data-line-index="${index}" data-handle-type="control1" style="cursor: move;" />`;
            html += `<circle cx="${cx2}" cy="${cy2}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-piece-id="${piece.id}" data-line-index="${index}" data-handle-type="control2" style="cursor: move;" />`;
          }
        }

        if (line.notches) {
          line.notches.forEach((notch) => {
            const pt = getBezierPoint(line, notch.t);
            const normal = getBezierNormal(line, notch.t);
            const length = 12;
            const gap = 4;

            const drawTick = (offset: number) => {
              const tangent = { x: normal.y, y: -normal.x };
              const ox = pt.x + tangent.x * offset;
              const oy = pt.y + tangent.y * offset;
              const ex = ox + normal.x * length;
              const ey = oy + normal.y * length;
              html += `<line x1="${ox}" y1="${oy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="${weight}" />`;
            };

            if (notch.type === 1) {
              drawTick(0);
            } else if (notch.type === 2) {
              drawTick(-gap / 2);
              drawTick(gap / 2);
            } else if (notch.type === 3) {
              drawTick(-gap);
              drawTick(0);
              drawTick(gap);
            }
          });
        }
      });

      // Draw vertex handles for selected path of active piece
      if (isActivePiece) {
        selectedPathVertices.forEach((v, vIdx) => {
          html += `<circle cx="${v.x}" cy="${v.y}" r="6" fill="#fff" stroke="var(--primary)" stroke-width="2" class="handle" data-piece-id="${piece.id}" data-handle-type="vertex" data-vertex-index="${vIdx}" data-vertex-x="${v.x}" data-vertex-y="${v.y}" style="cursor: move;" />`;
        });
      }

      // Draw texts
      piece.texts.forEach((txt, index) => {
        const isSelected = isActivePiece && Engine.settings.selectedTextIndex === index;
        const color = isSelected ? "var(--primary)" : defaultColor;
        const transform = txt.rotation ? `rotate(${txt.rotation} ${txt.x} ${txt.y})` : "";

        html += `<text x="${txt.x}" y="${txt.y}" font-family="sans-serif" font-size="${txt.fontSize}px" fill="${color}" transform="${transform}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${txt.text}</text>`;

        const w = Math.max(20, txt.text.length * txt.fontSize * 0.6);
        const h = txt.fontSize * 1.2;
        html += `<rect x="${txt.x - w / 2}" y="${txt.y - h / 2}" width="${w}" height="${h}" fill="transparent" transform="${transform}" class="trace-text-hit-target" data-piece-id="${piece.id}" data-text-index="${index}" style="cursor: pointer;" />`;
      });

      // Draw stamps
      piece.stamps.forEach((stamp, index) => {
        const isSelected = isActivePiece && Engine.settings.selectedStampIndex === index;
        const color = isSelected ? "var(--primary)" : defaultColor;
        const transform = `translate(${stamp.x} ${stamp.y}) rotate(${stamp.rotation}) scale(${stamp.size / 24})`;

        let innerHtml = "";
        if (stamp.icon === "svg-buttonhole") {
          innerHtml = `
            <g stroke="${color}" stroke-width="2" fill="none">
              <line x1="0" y1="-10" x2="0" y2="10" />
              <line x1="-5" y1="-10" x2="5" y2="-10" />
              <line x1="-5" y1="10" x2="5" y2="10" />
            </g>
          `;
        } else if (stamp.icon === "svg-custom" && stamp.svgData) {
          let cleanSvg = stamp.svgData.replace(/<\?xml.*?\?>/i, "").replace(/<!DOCTYPE.*?>/i, "").trim();
          innerHtml = `<g style="color: ${color}; fill: currentColor; transform: translate(-12px, -12px); width: 24px; height: 24px;">${cleanSvg}</g>`;
        } else {
          innerHtml = `<text x="0" y="0" class="material-symbols-rounded" font-size="24px" fill="${color}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${stamp.icon}</text>`;
        }

        html += `<g transform="${transform}">
          ${innerHtml}
          <rect x="-12" y="-12" width="24" height="24" fill="transparent" class="trace-stamp-hit-target" data-piece-id="${piece.id}" data-stamp-index="${index}" style="cursor: pointer;" />
        </g>`;
      });

      // Render Fold Line and Mirrored Elements if Unfold is active
      const foldLine = Engine.getPieceFoldLine(piece);
      if (foldLine) {
        html += `<line x1="${foldLine.x1}" y1="${foldLine.y1}" x2="${foldLine.x2}" y2="${foldLine.x2}" stroke="var(--primary)" stroke-width="2" stroke-dasharray="6 3 2 3" opacity="0.8" style="pointer-events: none;" />`;
        const midFX = (foldLine.x1 + foldLine.x2) / 2;
        const midFY = (foldLine.y1 + foldLine.y2) / 2;
        let foldAngle = (Math.atan2(foldLine.y2 - foldLine.y1, foldLine.x2 - foldLine.x1) * 180) / Math.PI;
        if (foldAngle > 90 || foldAngle < -90) foldAngle = (foldAngle + 180) % 360;
        html += `<text x="${midFX}" y="${midFY}" font-family="sans-serif" font-size="10px" font-weight="700" letter-spacing="1.5px" fill="var(--primary)" transform="rotate(${foldAngle} ${midFX} ${midFY}) translate(0, -6)" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none; user-select: none;">FOLD LINE</text>`;

        const mirrored = getMirroredElements(piece, foldLine);
        mirrored.lines.forEach((line) => {
          let markerHtml = "";
          if (line.isGrainline) {
            const markerSuffix = isOffImage ? "-black" : "";
            if (line.grainlineArrows === "end" || line.grainlineArrows === "both") {
              markerHtml += `marker-end="url(#arrowhead${markerSuffix})" `;
            }
            if (line.grainlineArrows === "start" || line.grainlineArrows === "both") {
              markerHtml += `marker-start="url(#arrowhead-start${markerSuffix})" `;
            }
          }

          if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
            html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="${defaultColor}" stroke-width="4" fill="none" opacity="0.9" ${markerHtml}/>`;
          } else {
            html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${defaultColor}" stroke-width="4" opacity="0.9" ${markerHtml}/>`;
          }

          if (line.notches) {
            line.notches.forEach((notch) => {
              const pt = getBezierPoint(line, notch.t);
              const normal = getBezierNormal(line, notch.t);
              const length = 12;
              const gap = 4;

              const drawTick = (offset: number) => {
                const tangent = { x: normal.y, y: -normal.x };
                const ox = pt.x + tangent.x * offset;
                const oy = pt.y + tangent.y * offset;
                const ex = ox + normal.x * length;
                const ey = oy + normal.y * length;
                html += `<line x1="${ox}" y1="${oy}" x2="${ex}" y2="${ey}" stroke="${defaultColor}" stroke-width="4" opacity="0.9" />`;
              };

              if (notch.type === 1) {
                drawTick(0);
              } else if (notch.type === 2) {
                drawTick(-gap / 2);
                drawTick(gap / 2);
              } else if (notch.type === 3) {
                drawTick(-gap);
                drawTick(0);
                drawTick(gap);
              }
            });
          }
        });

        mirrored.texts.forEach((txt) => {
          const transform = txt.rotation ? `rotate(${txt.rotation} ${txt.x} ${txt.y})` : "";
          html += `<text x="${txt.x}" y="${txt.y}" font-family="sans-serif" font-size="${txt.fontSize}px" fill="${defaultColor}" transform="${transform}" dominant-baseline="middle" text-anchor="middle" opacity="0.9" style="pointer-events: none;">${txt.text}</text>`;
        });

        mirrored.stamps.forEach((stamp) => {
          const transform = `translate(${stamp.x} ${stamp.y}) rotate(${stamp.rotation}) scale(${stamp.size / 24})`;
          let innerHtml = "";
          if (stamp.icon === "svg-buttonhole") {
            innerHtml = `
              <g stroke="${defaultColor}" stroke-width="2" fill="none" opacity="0.9">
                <line x1="0" y1="-10" x2="0" y2="10" />
                <line x1="-5" y1="-10" x2="5" y2="-10" />
                <line x1="-5" y1="10" x2="5" y2="10" />
              </g>
            `;
          } else if (stamp.icon === "svg-custom" && stamp.svgData) {
            let cleanSvg = stamp.svgData.replace(/<\?xml.*?\?>/i, "").replace(/<!DOCTYPE.*?>/i, "").trim();
            innerHtml = `<g style="color: ${defaultColor}; fill: currentColor; transform: translate(-12px, -12px); width: 24px; height: 24px; opacity: 0.9;">${cleanSvg}</g>`;
          } else {
            innerHtml = `<text x="0" y="0" class="material-symbols-rounded" font-size="24px" fill="${defaultColor}" dominant-baseline="middle" text-anchor="middle" opacity="0.9" style="pointer-events: none;">${stamp.icon}</text>`;
          }
          html += `<g transform="${transform}">${innerHtml}</g>`;
        });
      }

      html += `</g>`;
    });

    // Draw current trace points (preview)
    if (Engine.settings.activeTool === "trace") {
      const pts = Engine.settings.currentTracePoints;
      for (let i = 0; i < pts.length; i++) {
        html += `<circle cx="${pts[i].x}" cy="${pts[i].y}" r="4" fill="var(--highlight)" />`;
      }
    }

    // Draw current grainline preview
    if (Engine.settings.activeTool === "grainline" && Engine.settings.currentGrainlineStart) {
      const p1 = Engine.settings.currentGrainlineStart;
      const p2 = Engine.settings.currentGrainlineHover || p1;
      html += `<circle cx="${p1.x}" cy="${p1.y}" r="5" fill="var(--primary)" />`;
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 2) {
        html += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="var(--primary)" stroke-width="2" stroke-dasharray="4 4" marker-end="url(#arrowhead-selected)" />`;
      }
    }

    traceSvg.innerHTML = html;
    magTraceSvg.innerHTML = html;
  };

  const actions: TraceActions = {
    refresh: () => refreshInternal(),
    refreshCanvas: () => {
      if (activeTab === "trace") {
        renderTraceOverlay();
      }
    },
    resetCorners: () => { 
      Engine.recordSnapshot();
      Engine.settings.points = []; 
      Engine.saveSettings();
      refreshInternal(); 
    },
    fitToScreen: () => {
      fitPatternToScreen();
      refreshInternal();
    },
    export: (format: "pdf" | "svg", fileName: string, loadAfterExport?: boolean) => {
      let x = 0, y = 0, w = svgContainer.clientWidth || 1000, h = svgContainer.clientHeight || 1000;
      try {
        const bbox = (traceSvg as SVGGraphicsElement).getBBox();
        if (bbox.width > 0 && bbox.height > 0) {
          x = bbox.x - 20;
          y = bbox.y - 20;
          w = bbox.width + 40;
          h = bbox.height + 40;
        }
      } catch (e) {}
      
      const vW = workspace.clientWidth || window.innerWidth || 1000;
      const vH = workspace.clientHeight || window.innerHeight || 800;
      const ppi = Engine.settings ? getPpi(Engine.settings, vW, vH) : 72;
      const physicalWidthInches = w / ppi;
      const physicalHeightInches = h / ppi;
      
      const tempSvg = traceSvg.cloneNode(true) as HTMLElement;
      tempSvg.querySelectorAll(".handle, .trace-line-hit-target, .trace-text-hit-target, .trace-stamp-hit-target").forEach((el) => el.remove());
      const calRect = tempSvg.querySelector("rect[stroke-dasharray='4 4']");
      if (calRect) calRect.remove();

      let cleanHtml = tempSvg.innerHTML
        .replace(/var\(--highlight\)/g, "#000000")
        .replace(/var\(--primary\)/g, "#000000")
        .replace(/var\(--text\)/g, "#000000")
        .replace(/fill="var\(--primary\)"/g, 'fill="#000000"')
        .replace(/fill="var\(--highlight\)"/g, 'fill="#000000"')
        .replace(/stroke="var\(--primary\)"/g, 'stroke="#000000"')
        .replace(/stroke="var\(--highlight\)"/g, 'stroke="#000000"')
        .replace(/currentColor/g, "#000000");

      const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="${physicalWidthInches}in" height="${physicalHeightInches}in" viewBox="${x} ${y} ${w} ${h}">${cleanHtml}</svg>`;
      exportSvgContent(svgData, format, fileName, loadAfterExport);
    },
    rotate: () => {
      Engine.recordSnapshot();
      Engine.settings.rotation = ((Engine.settings.rotation || 0) + 90) % 360;
      Engine.saveSettings();
      refreshInternal();
    },
    undo: () => {
      if (Engine.undo()) {
        refreshInternal();
      }
    },
    redo: () => {
      if (Engine.redo()) {
        refreshInternal();
      }
    }
  };

  let piecesPanel = renderPiecesPanel({ refresh: () => refreshInternal() });
  const traceWorkspaceContainer = el("div", { style: "flex: 1; display: flex; flex-direction: row; overflow: hidden; width: 100%; height: 100%;" }, [
    piecesPanel,
    workspace
  ]);

  const toggleMode = () => {
    activeTab = activeTab === "setup" ? "trace" : "setup";
    if (activeTab === "trace") {
      if (setupLayer && setupLayer.clientWidth > 50) {
        Engine.settings.setupWidth = setupLayer.clientWidth;
        Engine.settings.setupHeight = setupLayer.clientHeight;
        Engine.saveSettings();
      }
      mainContainer.replaceChildren(traceWorkspaceContainer);
      fitPatternToScreen();
    } else {
      mainContainer.replaceChildren(getSetupLayer());
    }
    refreshInternal();
  };

  let toolbar = renderTraceToolbar(
    activeTab,
    isImage,
    Engine.settings,
    actions,
    toggleMode
  );

  const fitPatternToScreen = () => {
    const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
    const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
    const u = Engine.settings.unit || "in";
    const widthInInches = u === "cm" ? w / 2.54 : w;
    const heightInInches = u === "cm" ? h / 2.54 : h;
    const targetW = widthInInches * 96;
    const targetH = heightInInches * 96;

    const currentUrl = Engine.getImageUrl();
    const img = getLoadedImage(currentUrl, () => {});
    const setupW = (Engine.settings.setupWidth && Engine.settings.setupWidth > 50) ? Engine.settings.setupWidth : 1000;
    const setupH = (Engine.settings.setupHeight && Engine.settings.setupHeight > 50) ? Engine.settings.setupHeight : 800;

    let b = { minX: 0, minY: 0, maxX: targetW, maxY: targetH, width: targetW, height: targetH };
    if (img && Engine.settings.points.length >= 4) {
      const imgPts = getImageQuadCoords(Engine.settings.points, setupW, setupH, img.naturalWidth, img.naturalHeight, Engine.settings.rotation || 0);
      b = getWarpBounds(img.naturalWidth, img.naturalHeight, imgPts, targetW, targetH);
    }
    currentImageBounds = b;

    const vW = workspace.clientWidth || window.innerWidth || 1000;
    const vH = workspace.clientHeight || window.innerHeight || 800;
    const maxW = Math.max(100, vW - 80);
    const maxH = Math.max(100, vH - 80);
    const fitScale = Math.min(maxW / b.width, maxH / b.height);
    if (fitScale > 0) {
      Engine.settings.zoomScale = fitScale;
      Engine.settings.panX = (vW - b.width * fitScale) / 2 - b.minX * fitScale;
      Engine.settings.panY = (vH - b.height * fitScale) / 2 - b.minY * fitScale;
    }
  };

  let refreshInternal = () => {
    const rot = Engine.settings.rotation || 0;
    const vW = workspace.clientWidth || window.innerWidth || 1000;
    const vH = workspace.clientHeight || window.innerHeight || 800;
    const cx = vW / 2;
    const cy = vH / 2;
    const rotMat = getRotationMatrix(rot, cx, cy);

    const currentUrl = Engine.getImageUrl();
    if (currentUrl) {
      setupBackgroundLayer.style.backgroundImage = `url("${currentUrl}")`;
    }

    if (activeTab === "trace") {
      if (mainContainer.firstElementChild !== traceWorkspaceContainer) {
        mainContainer.replaceChildren(traceWorkspaceContainer);
      }

      const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
      const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
      const u = Engine.settings.unit || "in";
      const widthInInches = u === "cm" ? w / 2.54 : w;
      const heightInInches = u === "cm" ? h / 2.54 : h;
      const targetW = Math.round(widthInInches * 96);
      const targetH = Math.round(heightInInches * 96);

      const setupW = (Engine.settings.setupWidth && Engine.settings.setupWidth > 50) ? Engine.settings.setupWidth : (setupLayer && setupLayer.clientWidth > 50 ? setupLayer.clientWidth : (vW > 50 ? vW : 1000));
      const setupH = (Engine.settings.setupHeight && Engine.settings.setupHeight > 50) ? Engine.settings.setupHeight : (setupLayer && setupLayer.clientHeight > 50 ? setupLayer.clientHeight : (vH > 50 ? vH : 800));

      const img = getLoadedImage(currentUrl, () => refreshInternal());
      let b = { minX: 0, minY: 0, maxX: targetW, maxY: targetH, width: targetW, height: targetH };
      if (img && Engine.settings.points.length >= 4) {
        const imgPts = getImageQuadCoords(Engine.settings.points, setupW, setupH, img.naturalWidth, img.naturalHeight, rot);
        b = getWarpBounds(img.naturalWidth, img.naturalHeight, imgPts, targetW, targetH);
        warpImageToCanvas(img, imgPts, targetW, targetH, backgroundCanvas, b);
        magBackgroundCanvas.width = backgroundCanvas.width;
        magBackgroundCanvas.height = backgroundCanvas.height;
        const magCtx = magBackgroundCanvas.getContext("2d");
        if (magCtx) magCtx.drawImage(backgroundCanvas, 0, 0);
      } else if (img) {
        backgroundCanvas.width = targetW;
        backgroundCanvas.height = targetH;
        const ctx = backgroundCanvas.getContext("2d");
        if (ctx) ctx.drawImage(img, 0, 0, targetW, targetH);
        magBackgroundCanvas.width = targetW;
        magBackgroundCanvas.height = targetH;
        const magCtx = magBackgroundCanvas.getContext("2d");
        if (magCtx) magCtx.drawImage(backgroundCanvas, 0, 0);
      }
      currentImageBounds = b;

      backgroundCanvas.style.position = "absolute";
      backgroundCanvas.style.left = `${b.minX}px`;
      backgroundCanvas.style.top = `${b.minY}px`;
      backgroundCanvas.style.width = `${b.width}px`;
      backgroundCanvas.style.height = `${b.height}px`;

      magBackgroundCanvas.style.position = "absolute";
      magBackgroundCanvas.style.left = `${b.minX}px`;
      magBackgroundCanvas.style.top = `${b.minY}px`;
      magBackgroundCanvas.style.width = `${b.width}px`;
      magBackgroundCanvas.style.height = `${b.height}px`;

      traceSvg.style.position = "absolute";
      traceSvg.style.top = "0px";
      traceSvg.style.left = "0px";
      traceSvg.style.width = `${targetW}px`;
      traceSvg.style.height = `${targetH}px`;
      traceSvg.style.overflow = "visible";
      traceSvg.style.transform = "";
      magTraceSvg.style.position = "absolute";
      magTraceSvg.style.top = "0px";
      magTraceSvg.style.left = "0px";
      magTraceSvg.style.width = `${targetW}px`;
      magTraceSvg.style.height = `${targetH}px`;
      magTraceSvg.style.overflow = "visible";
      magTraceSvg.style.transform = "";

      svgContainer.style.position = "absolute";
      svgContainer.style.top = "0px";
      svgContainer.style.left = "0px";
      svgContainer.style.width = `${targetW}px`;
      svgContainer.style.height = `${targetH}px`;
      svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
      renderTraceOverlay();
    } else {
      const setupEl = getSetupLayer();
      if (mainContainer.firstElementChild !== setupEl) {
        mainContainer.replaceChildren(setupEl);
      }
      const bgTransform = rot ? toMatrix3dString(rotMat) : "";
      setupBackgroundLayer.style.transformOrigin = "0 0";
      setupBackgroundLayer.style.transform = bgTransform;
      traceSvg.style.transform = "";
      magTraceSvg.style.transform = "";
    }

    const newPiecesPanel = renderPiecesPanel({ refresh: () => refreshInternal() });
    if (piecesPanel.parentNode) {
      piecesPanel.replaceWith(newPiecesPanel);
    }
    piecesPanel = newPiecesPanel;

    const newToolbar = renderTraceToolbar(
      activeTab,
      isImage,
      Engine.settings,
      actions,
      toggleMode
    );
    if (toolbar.parentNode) {
      toolbar.replaceWith(newToolbar);
    }
    toolbar = newToolbar;

    // Update magnifier visibility immediately
    if (activeTab === "trace" && (Engine.settings.activeTool === "trace" || Engine.settings.activeTool === "grainline")) {
      magnifier.style.display = "block";
      if (!magnifier.style.left) {
        // Fallback to center if pointer hasn't moved yet
        magnifier.style.left = "calc(50% - 125px)";
        magnifier.style.top = "calc(50% - 125px)";
      }
    } else if (activeTab === "trace") {
      magnifier.style.display = "none";
    }

    // Update the app header if it exists
    const oldHeader = document.querySelector(".app-header");
    if (oldHeader) {
      oldHeader.replaceWith(renderHeader());
    }
  };

  let cleanupGestures = setupTraceGestures({
    workspace,
    svgContainer: svgContainer as any,
    magnifier,
    magContent,
    refreshView: () => refreshInternal(),
    updateTransform: () => {
      svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
    }
  });

  const mainContainer = el("div", { style: "flex: 1; display: flex; flex-direction: column; position: relative; overflow: hidden;" }, [
    activeTab === "setup" ? getSetupLayer() : traceWorkspaceContainer
  ]);
  document.body.appendChild(magnifier);

  const element = el("div", { class: "view-trace", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    toolbar,
    mainContainer
  ]) as HTMLElement;

  actions.refresh = refreshInternal;

  // Initial mount of the header
  const oldHeader = document.querySelector(".app-header");
  const handleKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable)) return;

    if (e.metaKey || e.ctrlKey) {
      if (e.key === "z" || e.key === "Z") {
        e.preventDefault();
        if (e.shiftKey) {
          actions.redo();
        } else {
          actions.undo();
        }
        return;
      }
      if (e.key === "y" || e.key === "Y") {
        e.preventDefault();
        actions.redo();
        return;
      }
      return;
    }

    const key = e.key.toLowerCase();

    if (key === "r") {
      actions.rotate();
      return;
    }
    if (key === "c") {
      actions.fitToScreen();
      return;
    }

    if (activeTab === "trace") {
      if (key === "v" || key === "s" || key === "1") {
        Engine.settings.activeTool = "select";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "p" || key === "2") {
        Engine.settings.activeTool = "trace";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "n" || key === "3") {
        Engine.settings.activeTool = "notch";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "g" || key === "4") {
        Engine.settings.activeTool = "grainline";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "t" || key === "5") {
        Engine.settings.activeTool = "text";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "m" || key === "6") {
        Engine.settings.activeTool = "stamp";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }
      if (key === "a" || key === "7") {
        Engine.settings.activeTool = "seam_allowance";
        Engine.settings.isAddingPoint = false;
        Engine.settings.currentTracePoints = [];
        refreshInternal();
        return;
      }

      if (key === "+" || key === "=") {
        if (Engine.settings.activeTool === "trace" && Engine.settings.lines.length > 0) {
          Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
          Engine.saveSettings();
          refreshInternal();
          return;
        } else if (Engine.settings.activeTool === "select" && Engine.settings.selectedLineIndex >= 0) {
          Engine.settings.isAddingPoint = !Engine.settings.isAddingPoint;
          Engine.saveSettings();
          refreshInternal();
          return;
        }
      }
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      let changed = false;
      if (Engine.settings.selectedLineIndex >= 0 || Engine.settings.selectedPathId) {
        Engine.recordSnapshot();
        const pathId = Engine.settings.selectedPathId || (Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex]?.pathId : null);
        if (pathId) {
          Engine.settings.lines = Engine.settings.lines.filter(l => l.pathId !== pathId);
        } else if (Engine.settings.selectedLineIndex >= 0) {
          Engine.settings.lines.splice(Engine.settings.selectedLineIndex, 1);
        }
        Engine.settings.selectedLineIndex = -1;
        Engine.settings.selectedPathId = null;
        changed = true;
      } else if (Engine.settings.selectedTextIndex >= 0) {
        Engine.recordSnapshot();
        Engine.settings.texts.splice(Engine.settings.selectedTextIndex, 1);
        Engine.settings.selectedTextIndex = -1;
        changed = true;
      } else if (Engine.settings.selectedStampIndex >= 0) {
        Engine.recordSnapshot();
        Engine.settings.stamps.splice(Engine.settings.selectedStampIndex, 1);
        Engine.settings.selectedStampIndex = -1;
        changed = true;
      }
      if (changed) {
        Engine.saveSettings();
        refreshInternal();
      }
    }
  };

  window.addEventListener("keydown", handleKeyDown);

  if (oldHeader) {
    oldHeader.replaceWith(renderHeader());
  }

  if ((activeTab as TraceTab) === "trace" && Engine.settings.zoomScale === 1 && Engine.settings.panX === 0 && Engine.settings.panY === 0) {
    fitPatternToScreen();
  }

  refreshInternal();

  return {
    element,
    destroy: () => {
      cleanupGestures();
      window.removeEventListener("keydown", handleKeyDown);
      if (document.body.contains(magnifier)) {
        document.body.removeChild(magnifier);
      }
    },
  };
}