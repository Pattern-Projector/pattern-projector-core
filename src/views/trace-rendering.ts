import { state } from "@/state";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderPiecesPanel } from "@/views/trace-pieces";
import { renderHeader } from "@/components/header";
import { getBezierPoint, getBezierNormal, getRotationMatrix, getPathVertices, getMirroredElements, getUnfoldedPieceBounds, warpImageToCanvas, getImageQuadCoords, getWarpBounds } from "./trace-math";
import { toMatrix3dString } from "@/lib/canvas-utils";
import { getMagnifierPosition } from "@/lib/magnifier";
import type { TraceContext } from "./trace-types";

export function getLoadedImage(ctx: TraceContext, url: string, onLoad: () => void): HTMLImageElement | null {
  const { vs } = ctx;
  if (!url) return null;
  if (vs.cachedImg && vs.cachedImgSrc === url && vs.cachedImg.complete && vs.cachedImg.naturalWidth > 0) {
    return vs.cachedImg;
  }
  if (!vs.cachedImg || vs.cachedImgSrc !== url) {
    vs.cachedImgSrc = url;
    vs.cachedImg = new Image();
    if (url.startsWith("http://") || url.startsWith("https://")) {
      vs.cachedImg.crossOrigin = "anonymous";
    }
    vs.cachedImg.onload = () => onLoad();
    vs.cachedImg.src = url;
  }
  return (vs.cachedImg.complete && vs.cachedImg.naturalWidth > 0) ? vs.cachedImg : null;
}

export function getSetupLayer(ctx: TraceContext): HTMLElement {
  const { dom, vs } = ctx;
  if (!vs.setupLayer) {
    vs.setupLayer = renderCalibrateGrid(Engine.settings, { 
      onUpdate: () => {
        if (vs.setupLayer && vs.setupLayer.clientWidth > 50) {
          Engine.settings.setupWidth = vs.setupLayer.clientWidth;
          Engine.settings.setupHeight = vs.setupLayer.clientHeight;
        }
      }, 
      content: [dom.setupBackgroundLayer],
      theme: "light",
      isLoaded: () => true,
      onSave: () => {
        if (vs.setupLayer && vs.setupLayer.clientWidth > 50) {
          Engine.settings.setupWidth = vs.setupLayer.clientWidth;
          Engine.settings.setupHeight = vs.setupLayer.clientHeight;
        }
        Engine.saveSettings();
      },
      onResetPoints: (width, height, s) => {
        Engine.recordSnapshot();
        Engine.resetCorners(width, height);
        Engine.saveSettings();
      },
      onDragHandle: (x, y, isDragging) => {
        if (isDragging && vs.setupLayer) {
          const rect = vs.setupLayer.getBoundingClientRect();
          Engine.settings.setupWidth = rect.width;
          Engine.settings.setupHeight = rect.height;
          dom.magnifier.style.display = "block";
          const magPos = getMagnifierPosition({
            cursorX: x,
            cursorY: y,
            magWidth: 250,
            magHeight: 250,
          });
          dom.magnifier.style.left = `${magPos.left}px`;
          dom.magnifier.style.top = `${magPos.top}px`;
          dom.magContent.style.width = `${rect.width}px`;
          dom.magContent.style.height = `${rect.height}px`;
          const localX = x - rect.left;
          const localY = y - rect.top;
          dom.magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px)`;
        } else {
          dom.magnifier.style.display = "none";
        }
      }
    });
  }
  return vs.setupLayer;
}

export function renderTraceOverlay(ctx: TraceContext) {
  const { vs, dom } = ctx;
  const currentImageBounds = vs.currentImageBounds;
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
        pb.maxX >= vs.currentImageBounds.minX &&
        pb.minX <= vs.currentImageBounds.maxX &&
        pb.maxY >= vs.currentImageBounds.minY &&
        pb.minY <= vs.currentImageBounds.maxY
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

    dom.traceSvg.innerHTML = html;
    dom.magTraceSvg.innerHTML = html;
}

export function fitPatternToScreen(ctx: TraceContext) {
  const { dom, vs } = ctx;
    const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
    const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
    const u = Engine.settings.unit || "in";
    const widthInInches = u === "cm" ? w / 2.54 : w;
    const heightInInches = u === "cm" ? h / 2.54 : h;
    const targetW = widthInInches * 96;
    const targetH = heightInInches * 96;

    const currentUrl = Engine.getImageUrl();
    const img = getLoadedImage(ctx, currentUrl, () => {});
    const setupW = (Engine.settings.setupWidth && Engine.settings.setupWidth > 50) ? Engine.settings.setupWidth : 1000;
    const setupH = (Engine.settings.setupHeight && Engine.settings.setupHeight > 50) ? Engine.settings.setupHeight : 800;

    let b = { minX: 0, minY: 0, maxX: targetW, maxY: targetH, width: targetW, height: targetH };
    if (img && Engine.settings.points.length >= 4) {
      const imgPts = getImageQuadCoords(Engine.settings.points, setupW, setupH, img.naturalWidth, img.naturalHeight, Engine.settings.rotation || 0);
      b = getWarpBounds(img.naturalWidth, img.naturalHeight, imgPts, targetW, targetH);
    }
    vs.currentImageBounds = b;

    const vW = dom.workspace.clientWidth || window.innerWidth || 1000;
    const vH = dom.workspace.clientHeight || window.innerHeight || 800;
    const maxW = Math.max(100, vW - 80);
    const maxH = Math.max(100, vH - 80);
    const fitScale = Math.min(maxW / b.width, maxH / b.height);
    if (fitScale > 0) {
      Engine.settings.zoomScale = fitScale;
      Engine.settings.panX = (vW - b.width * fitScale) / 2 - b.minX * fitScale;
      Engine.settings.panY = (vH - b.height * fitScale) / 2 - b.minY * fitScale;
    }
}

export function refreshInternal(ctx: TraceContext, actions: TraceActions, toggleMode: () => void) {
  const { dom, vs } = ctx;
    const rot = Engine.settings.rotation || 0;
    const vW = dom.workspace.clientWidth || window.innerWidth || 1000;
    const vH = dom.workspace.clientHeight || window.innerHeight || 800;
    const cx = vW / 2;
    const cy = vH / 2;
    const rotMat = getRotationMatrix(rot, cx, cy);

    const currentUrl = Engine.getImageUrl();
    if (currentUrl) {
      dom.setupBackgroundLayer.style.backgroundImage = `url("${currentUrl}")`;
    }

    if (vs.activeTab === "trace") {
      if (dom.mainContainer.firstElementChild !== dom.traceWorkspaceContainer) {
        dom.mainContainer.replaceChildren(dom.traceWorkspaceContainer);
      }

      const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
      const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
      const u = Engine.settings.unit || "in";
      const widthInInches = u === "cm" ? w / 2.54 : w;
      const heightInInches = u === "cm" ? h / 2.54 : h;
      const targetW = Math.round(widthInInches * 96);
      const targetH = Math.round(heightInInches * 96);

      const setupW = (Engine.settings.setupWidth && Engine.settings.setupWidth > 50) ? Engine.settings.setupWidth : (vs.setupLayer && vs.setupLayer.clientWidth > 50 ? vs.setupLayer.clientWidth : (vW > 50 ? vW : 1000));
      const setupH = (Engine.settings.setupHeight && Engine.settings.setupHeight > 50) ? Engine.settings.setupHeight : (vs.setupLayer && vs.setupLayer.clientHeight > 50 ? vs.setupLayer.clientHeight : (vH > 50 ? vH : 800));

      const img = getLoadedImage(ctx, currentUrl, () => refreshInternal(ctx, actions, toggleMode));
      let b = { minX: 0, minY: 0, maxX: targetW, maxY: targetH, width: targetW, height: targetH };
      if (img && Engine.settings.points.length >= 4) {
        const imgPts = getImageQuadCoords(Engine.settings.points, setupW, setupH, img.naturalWidth, img.naturalHeight, rot);
        b = getWarpBounds(img.naturalWidth, img.naturalHeight, imgPts, targetW, targetH);
        warpImageToCanvas(img, imgPts, targetW, targetH, dom.backgroundCanvas, b);
        dom.magBackgroundCanvas.width = dom.backgroundCanvas.width;
        dom.magBackgroundCanvas.height = dom.backgroundCanvas.height;
        const magCtx = dom.magBackgroundCanvas.getContext("2d");
        if (magCtx) magCtx.drawImage(dom.backgroundCanvas, 0, 0);
      } else if (img) {
        dom.backgroundCanvas.width = targetW;
        dom.backgroundCanvas.height = targetH;
        const ctx = dom.backgroundCanvas.getContext("2d");
        if (ctx) ctx.drawImage(img, 0, 0, targetW, targetH);
        dom.magBackgroundCanvas.width = targetW;
        dom.magBackgroundCanvas.height = targetH;
        const magCtx = dom.magBackgroundCanvas.getContext("2d");
        if (magCtx) magCtx.drawImage(dom.backgroundCanvas, 0, 0);
      }
      vs.currentImageBounds = b;

      dom.backgroundCanvas.style.position = "absolute";
      dom.backgroundCanvas.style.left = `${b.minX}px`;
      dom.backgroundCanvas.style.top = `${b.minY}px`;
      dom.backgroundCanvas.style.width = `${b.width}px`;
      dom.backgroundCanvas.style.height = `${b.height}px`;

      dom.magBackgroundCanvas.style.position = "absolute";
      dom.magBackgroundCanvas.style.left = `${b.minX}px`;
      dom.magBackgroundCanvas.style.top = `${b.minY}px`;
      dom.magBackgroundCanvas.style.width = `${b.width}px`;
      dom.magBackgroundCanvas.style.height = `${b.height}px`;

      dom.traceSvg.style.position = "absolute";
      dom.traceSvg.style.top = "0px";
      dom.traceSvg.style.left = "0px";
      dom.traceSvg.style.width = `${targetW}px`;
      dom.traceSvg.style.height = `${targetH}px`;
      dom.traceSvg.style.overflow = "visible";
      dom.traceSvg.style.transform = "";
      dom.magTraceSvg.style.position = "absolute";
      dom.magTraceSvg.style.top = "0px";
      dom.magTraceSvg.style.left = "0px";
      dom.magTraceSvg.style.width = `${targetW}px`;
      dom.magTraceSvg.style.height = `${targetH}px`;
      dom.magTraceSvg.style.overflow = "visible";
      dom.magTraceSvg.style.transform = "";

      dom.svgContainer.style.position = "absolute";
      dom.svgContainer.style.top = "0px";
      dom.svgContainer.style.left = "0px";
      dom.svgContainer.style.width = `${targetW}px`;
      dom.svgContainer.style.height = `${targetH}px`;
      dom.svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
      renderTraceOverlay(ctx);
    } else {
      const setupEl = getSetupLayer(ctx);
      if (dom.mainContainer.firstElementChild !== setupEl) {
        dom.mainContainer.replaceChildren(setupEl);
      }
      const bgTransform = rot ? toMatrix3dString(rotMat) : "";
      dom.setupBackgroundLayer.style.transformOrigin = "0 0";
      dom.setupBackgroundLayer.style.transform = bgTransform;
      dom.traceSvg.style.transform = "";
      dom.magTraceSvg.style.transform = "";
    }

    const newPiecesPanel = renderPiecesPanel({ refresh: () => refreshInternal(ctx, actions, toggleMode) });
    if (dom.piecesPanel.parentNode) {
      dom.piecesPanel.replaceWith(newPiecesPanel);
    }
    dom.piecesPanel = newPiecesPanel;

    const newToolbar = renderTraceToolbar(
      vs.activeTab,
      vs.isImage,
      Engine.settings,
      actions,
      toggleMode
    );
    if (dom.toolbar.parentNode) {
      dom.toolbar.replaceWith(newToolbar);
    }
    dom.toolbar = newToolbar;

    // Update dom.magnifier visibility immediately
    if (vs.activeTab === "trace" && (Engine.settings.activeTool === "trace" || Engine.settings.activeTool === "grainline")) {
      dom.magnifier.style.display = "block";
      if (!dom.magnifier.style.left) {
        // Fallback to center if pointer hasn't moved yet
        dom.magnifier.style.left = "calc(50% - 125px)";
        dom.magnifier.style.top = "calc(50% - 125px)";
      }
    } else if (vs.activeTab === "trace") {
      dom.magnifier.style.display = "none";
    }

    // Update the app header if it exists
    const oldHeader = document.querySelector(".app-header");
    if (oldHeader) {
      oldHeader.replaceWith(renderHeader());
    }
}
