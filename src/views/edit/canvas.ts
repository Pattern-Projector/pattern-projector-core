import { el } from "@/lib/dom";
import * as Engine from "@/views/edit/engine";
import { setupEditGestures } from "./gestures";
import { getBezierNormal, getBezierPoint } from "@/lib/math/bezier";
import { findConnectedPath } from "@/lib/math/intersection";
import { getMirroredElements, offsetPath, parseDistanceToPixels, getPieceBounds } from "@/lib/math/geometry";

export interface EditCanvasContext {
  workspace: HTMLElement;
  zoomWrapper: HTMLElement;
  fabricBoundary: HTMLElement;
  groupsContainer: HTMLElement;
  magnifier: HTMLElement;
  magContent: HTMLElement;
  updateTransform: () => void;
  renderDrawings: () => void;
  cleanup: () => void;
}

export function createEditCanvas(opts?: { onUIUpdate?: () => void }): EditCanvasContext {
  const workspace = el("div", {
    class: "edit-workspace",
    style: "flex: 1; position: relative; overflow: hidden; background: transparent; cursor: default; touch-action: none; min-height: 0; min-width: 0;",
  });

  const zoomWrapper = el("div", {
    class: "edit-zoom-wrapper",
    style: "position: absolute; transform-origin: 0 0; top: 0; left: 0;",
  });

  const fabricBoundary = el("div", {
    class: "edit-fabric-boundary",
    style: "position: absolute; top: 0; left: 0; border: 2px dashed var(--primary-contrast); pointer-events: none; display: none;",
  });

  const groupsContainer = el("div", {
    class: "edit-groups-container",
    style: "position: absolute; top: 0; left: 0; width: 10000px; height: 10000px;",
  });

  zoomWrapper.appendChild(fabricBoundary);
  zoomWrapper.appendChild(groupsContainer);
  workspace.appendChild(zoomWrapper);

  const magContent = el("div", { class: "magnifier-content trace-layer", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0; display: block;" });
  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier magnifier-trace", style: "display: none; width: 125px; height: 125px;" }, [magContent, crosshair]);

  const updateTransform = () => {
    zoomWrapper.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoom}) rotate(${Engine.settings.rotation}deg)`;

    fabricBoundary.style.display = "block";
    const ppi = 96;
    const factor = Engine.settings.fabricDimensions.unit === "in" ? 1 : 1 / 2.54;
    const w = Engine.settings.fabricDimensions.width * factor * ppi;
    const h = Engine.settings.fabricDimensions.length * factor * ppi;
    fabricBoundary.style.width = `${w}px`;
    fabricBoundary.style.height = `${h}px`;
  };

  const groupElements = new Map<string, { container: HTMLElement, drawSvg: SVGElement, svgContainer: HTMLElement, lastClipSrc?: string }>();

  const renderDrawings = () => {
    // 1. Remove elements for groups that no longer exist
    const currentIds = new Set(Engine.settings.groups.map(g => g.id));
    for (const id of groupElements.keys()) {
      if (!currentIds.has(id)) {
        groupElements.get(id)?.container.remove();
        groupElements.delete(id);
      }
    }

    // 2. Update or create elements for each group in order
    Engine.settings.groups.forEach((group, index) => {
      let elems = groupElements.get(group.id);
      if (!elems) {
        const svgContainer = el("div", { class: "svg-container", style: "position: absolute; top: 0; left: 0;" });
        const drawSvgWrapper = el("div", { class: "draw-svg-wrapper", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none;" });
        const container = el("div", {
          class: "group-container",
          style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;",
        }, [svgContainer, drawSvgWrapper]);
        groupsContainer.appendChild(container);

        elems = { container, drawSvg: drawSvgWrapper, svgContainer, lastClipSrc: undefined };
        groupElements.set(group.id, elems);
      }
      
      if (group.clipSrc !== elems.lastClipSrc) {
        elems.lastClipSrc = group.clipSrc;
        if (group.clipSrc) {
          elems.svgContainer.innerHTML = group.clipSrc;
          const svgEl = elems.svgContainer.querySelector("svg");
          if (svgEl) {
            svgEl.style.overflow = "visible";
            let w = svgEl.getAttribute("width");
            let h = svgEl.getAttribute("height");
            if (!w || w.includes("%")) w = svgEl.viewBox.baseVal?.width ? svgEl.viewBox.baseVal.width + "px" : "1000px";
            if (!h || h.includes("%")) h = svgEl.viewBox.baseVal?.height ? svgEl.viewBox.baseVal.height + "px" : "1000px";
            svgEl.style.width = w;
            svgEl.style.height = h;
          }
        } else {
          elems.svgContainer.innerHTML = "";
        }
      }

      
      if (group.scaleX === undefined || group.scaleX === null || !isFinite(group.scaleX) || group.scaleX === 0) group.scaleX = 1;
      if (group.scaleY === undefined || group.scaleY === null || !isFinite(group.scaleY) || group.scaleY === 0) group.scaleY = 1;
      if (group.rotation === undefined || group.rotation === null || !isFinite(group.rotation)) group.rotation = 0;
      if (group.x === undefined || group.x === null || !isFinite(group.x)) group.x = 0;
      if (group.y === undefined || group.y === null || !isFinite(group.y)) group.y = 0;
      
      
      let ox = 0;
      let oy = 0;
      if (group.clipSrc) {
        const svgMatch = group.clipSrc.match(/viewBox=["']\s*[\-\d\.]+[,\s]+[\-\d\.]+[,\s]+([\-\d\.]+)[,\s]+([\-\d\.]+)\s*["']/);
        if (svgMatch) {
          ox = parseFloat(svgMatch[1]) / 2;
          oy = parseFloat(svgMatch[2]) / 2;
        } else {
          const wMatch = group.clipSrc.match(/width=["']([\d\.]+)["']/);
          const hMatch = group.clipSrc.match(/height=["']([\d\.]+)["']/);
          if (wMatch && hMatch) {
            ox = parseFloat(wMatch[1]) / 2;
            oy = parseFloat(hMatch[1]) / 2;
          }
        }
      } else {
        const bounds = getPieceBounds(group as any);
        ox = bounds.cx;
        oy = bounds.cy;
      }
      elems.container.style.transformOrigin = `${ox}px ${oy}px`;
      elems.container.style.zIndex = index.toString();
      elems.container.style.display = group.visible ? "block" : "none";
      // Apply the group's transforms
      elems.container.style.transform = `translate(${group.x}px, ${group.y}px) rotate(${group.rotation}deg) scale(${group.scaleX}, ${group.scaleY})`;

      const activeGroupObj = Engine.getActiveGroup();
      const isActiveGroup = activeGroupObj ? group.id === activeGroupObj.id : false;
      const defaultColor = "black";
      const highlightColor = "var(--primary)";


      let html = `
        <defs>
          <marker id="arrowhead" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
            <polygon points="0 0, 6 2, 0 4" fill="${defaultColor}" />
          </marker>
          <marker id="arrowhead-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
            <polygon points="0 0, 6 2, 0 4" fill="${highlightColor}" />
          </marker>
          <marker id="arrowhead-start" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
            <polygon points="6 0, 0 2, 6 4" fill="${defaultColor}" />
          </marker>
          <marker id="arrowhead-start-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
            <polygon points="6 0, 0 2, 6 4" fill="${highlightColor}" />
          </marker>
        </defs>
      `;

      const selectedLine = (isActiveGroup && Engine.settings.selectedLineIndex >= 0) ? group.lines[Engine.settings.selectedLineIndex] : null;
      let selectedPathLines: Engine.EditLine[] = [];
      if (isActiveGroup) {
        if (Engine.settings.selectedPathIds && Engine.settings.selectedPathIds.length > 0) {
          selectedPathLines = group.lines.filter(l => l.pathId && Engine.settings.selectedPathIds!.includes(l.pathId));
        } else if (Engine.settings.selectedPathId) {
          selectedPathLines = group.lines.filter(l => l.pathId === Engine.settings.selectedPathId);
        } else if (Engine.settings.selectedLineIndices && Engine.settings.selectedLineIndices.length > 0) {
          selectedPathLines = group.lines.filter((_, idx) => Engine.settings.selectedLineIndices!.includes(idx));
        } else if (Engine.settings.selectedLineIndex >= 0) {
          selectedPathLines = [group.lines[Engine.settings.selectedLineIndex]];
        }
      }

      const zoom = Engine.settings.zoom || 1;
      const weight = 2 / zoom;
      const hitWeight = 15 / zoom;

      const getVertices = (lines: Engine.EditLine[]) => {
        const vertices: {x:number, y:number}[] = [];
        lines.forEach(l => {
          vertices.push({x: l.x1, y: l.y1});
          vertices.push({x: l.x2, y: l.y2});
        });
        return vertices.filter((v, i, a) => a.findIndex(t => Math.hypot(t.x-v.x, t.y-v.y)<2) === i);
      };
      
      const selectedPathVertices = isActiveGroup ? getVertices(selectedPathLines) : [];

      group.lines.forEach((line, lineIndex) => {
        const isSelected = isActiveGroup && selectedPathLines.includes(line);
        const color = isSelected ? highlightColor : defaultColor;

        if (line.points && line.points.length >= 2) {
          const pointsStr = line.points.map((p: any) => `${p.x},${p.y}`).join(" ");
          html += `<polyline points="${pointsStr}" stroke="${color}" stroke-width="${weight}" fill="none" class="trace-line-hit-target" data-group-id="${group.id}" data-line-index="${lineIndex}" style="cursor: pointer;" pointer-events="stroke" />`;
          return;
        }

        let markerHtml = "";
        if (line.isGrainline) {
          const markerSuffix = isSelected ? "-selected" : "";
          if (line.grainlineArrows === "end" || line.grainlineArrows === "both") {
            markerHtml += `marker-end="url(#arrowhead${markerSuffix})" `;
          }
          if (line.grainlineArrows === "start" || line.grainlineArrows === "both") {
            markerHtml += `marker-start="url(#arrowhead-start${markerSuffix})" `;
          }
        }

        const dashArray = line.isSeamAllowance ? `stroke-dasharray="${4 / zoom} ${4 / zoom}"` : "";
        if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
          html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" ${dashArray} class="trace-line-hit-target" data-group-id="${group.id}" data-line-index="${lineIndex}" style="cursor: pointer;" pointer-events="stroke" />`;
        } else if (line.isGrainline) {
          html += `<path d="M ${line.x1} ${line.y1} L ${line.x2} ${line.y2}" stroke="${color}" stroke-width="${weight}" fill="none" ${markerHtml}/>`;
          html += `<path d="M ${line.x1} ${line.y1} L ${line.x2} ${line.y2}" stroke="transparent" stroke-width="${hitWeight}" fill="none" class="trace-line-hit-target" data-group-id="${group.id}" data-line-index="${lineIndex}" style="cursor: pointer;" pointer-events="stroke" />`;
        } else {
          html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${color}" stroke-width="${weight}" ${dashArray} ${markerHtml}/>`;
          html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="transparent" stroke-width="${hitWeight}" class="trace-line-hit-target" data-group-id="${group.id}" data-line-index="${lineIndex}" style="cursor: pointer;" pointer-events="stroke" />`;
        }

        if (line.isGrainline) {
          const label = line.grainlineLabel || "GRAINLINE";
          const midX = (line.x1 + line.x2) / 2;
          const midY = (line.y1 + line.y2) / 2;
          let angle = (Math.atan2(line.y2 - line.y1, line.x2 - line.x1) * 180) / Math.PI;
          if (angle > 90 || angle < -90) angle = (angle + 180) % 360;
          const normal = getBezierNormal(line as any, 0.5);
          const textOffX = midX - normal.x * (12 / zoom);
          const textOffY = midY - normal.y * (12 / zoom);
          html += `<text x="${textOffX}" y="${textOffY}" font-family="sans-serif" font-size="${11 / zoom}px" font-weight="600" letter-spacing="1.5px" fill="${color}" transform="rotate(${angle} ${textOffX} ${textOffY})" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none; user-select: none;">${label}</text>`;
        }

        if (isSelected && !line.isGrainline && line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
          html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.cx1}" y2="${line.cy1}" stroke="${color}" stroke-width="${1 / zoom}" stroke-dasharray="${2 / zoom} ${2 / zoom}" />`;
          html += `<line x1="${line.x2}" y1="${line.y2}" x2="${line.cx2}" y2="${line.cy2}" stroke="${color}" stroke-width="${1 / zoom}" stroke-dasharray="${2 / zoom} ${2 / zoom}" />`;
          if (Engine.settings.activeTool !== "notch") {
            html += `<circle cx="${line.cx1}" cy="${line.cy1}" r="${6 / zoom}" fill="#fff" stroke="${color}" stroke-width="${2 / zoom}" class="handle" data-group-id="${group.id}" data-line-index="${lineIndex}" data-handle-type="control1" style="cursor: move;" pointer-events="all" />`;
            html += `<circle cx="${line.cx2}" cy="${line.cy2}" r="${6 / zoom}" fill="#fff" stroke="${color}" stroke-width="${2 / zoom}" class="handle" data-group-id="${group.id}" data-line-index="${lineIndex}" data-handle-type="control2" style="cursor: move;" pointer-events="all" />`;
          }
        }

        if (line.notches) {
          line.notches.forEach((notch, notchIndex) => {
            const pt = getBezierPoint(line as any, notch.t);
            const normal = getBezierNormal(line as any, notch.t);
            const length = 24;
            const gap = 4;

            const isSelected = Engine.settings.selectedLineIndex === lineIndex && Engine.settings.selectedNotchIndex === notchIndex;
            const strokeColor = isSelected ? highlightColor : color;

            const drawTick = (offset: number) => {
              const tangent = { x: normal.y, y: -normal.x };
              const ox = pt.x + tangent.x * offset;
              const oy = pt.y + tangent.y * offset;
              const ex = ox + normal.x * length;
              const ey = oy + normal.y * length;
              html += `<line x1="${ox}" y1="${oy}" x2="${ex}" y2="${ey}" stroke="${strokeColor}" stroke-width="${weight}" />`;
            };

            if (notch.type === 1) drawTick(0);
            else if (notch.type === 2) { drawTick(-gap / 2); drawTick(gap / 2); }
            else if (notch.type === 3) { drawTick(-gap); drawTick(0); drawTick(gap); }

            const midX = pt.x + normal.x * (length / 2);
            const midY = pt.y + normal.y * (length / 2);

            if (isSelected) {
              const highlightRadius = Math.max(16 / zoom, 16);
              html += `<circle cx="${midX}" cy="${midY}" r="${highlightRadius}" fill="none" stroke="${highlightColor}" stroke-width="${3 / zoom}" />`;
            }

            if (isActiveGroup && Engine.settings.activeTool === "select") {
              const hitRadius = Math.max(12 / zoom, 12);
              const midY = pt.y + normal.y * (length / 2);
              html += `<circle cx="${midX}" cy="${midY}" r="${hitRadius}" fill="transparent" class="trace-notch-hit-target" data-line-index="${lineIndex}" data-notch-index="${notchIndex}" pointer-events="all" style="cursor: pointer;" />`;
            }
          });
        }
      });

      if (isActiveGroup && Engine.settings.activeTool !== "notch") {
        selectedPathVertices.forEach((v, vIdx) => {
          html += `<circle cx="${v.x}" cy="${v.y}" r="${6 / zoom}" fill="#fff" stroke="${highlightColor}" stroke-width="${2 / zoom}" class="handle" data-group-id="${group.id}" data-handle-type="vertex" data-vertex-index="${vIdx}" data-vertex-x="${v.x}" data-vertex-y="${v.y}" style="cursor: move;" pointer-events="all" />`;
        });
      }

      group.texts.forEach((txt, txtIndex) => {
        const isSelected = isActiveGroup && Engine.settings.selectedTextIndex === txtIndex;
        const color = isSelected ? highlightColor : defaultColor;
        const transform = txt.rotation ? `rotate(${txt.rotation} ${txt.x} ${txt.y})` : "";
        html += `<text x="${txt.x}" y="${txt.y}" font-family="sans-serif" font-size="${txt.fontSize}px" fill="${color}" transform="${transform}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${txt.text}</text>`;
        const w = Math.max(20, txt.text.length * txt.fontSize * 0.6);
        const h = txt.fontSize * 1.2;
        
        if (isSelected) {
          const padding = 8 / zoom;
          html += `<rect x="${txt.x - w / 2 - padding}" y="${txt.y - h / 2 - padding}" width="${w + padding * 2}" height="${h + padding * 2}" fill="none" stroke="${highlightColor}" stroke-width="${2 / zoom}" stroke-dasharray="${4 / zoom} ${4 / zoom}" transform="${transform}" style="pointer-events: none;" />`;
        }
        
        html += `<rect x="${txt.x - w / 2}" y="${txt.y - h / 2}" width="${w}" height="${h}" fill="transparent" transform="${transform}" class="trace-text-hit-target" data-group-id="${group.id}" data-text-index="${txtIndex}" style="cursor: pointer;" pointer-events="all" />`;
      });

      group.stamps.forEach((stamp, stampIndex) => {
        const isSelected = isActiveGroup && Engine.settings.selectedStampIndex === stampIndex;
        const color = isSelected ? highlightColor : defaultColor;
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
          let cleanSvg = stamp.svgData.replace(/<\\?xml.*?\\?>/i, "").replace(/<!DOCTYPE.*?>/i, "").trim();
          innerHtml = `<g style="color: ${color}; fill: currentColor; transform: translate(-12px, -12px); width: 24px; height: 24px;">${cleanSvg}</g>`;
        } else {
          innerHtml = `<text x="0" y="0" class="material-symbols-rounded" font-size="24px" fill="${color}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${stamp.icon}</text>`;
        }

        if (isSelected) {
          const scale = stamp.size / 24;
          const sw = 2 / (zoom * scale);
          const dash = 4 / (zoom * scale);
          innerHtml += `<rect x="-14" y="-14" width="28" height="28" fill="none" stroke="${highlightColor}" stroke-width="${sw}" stroke-dasharray="${dash} ${dash}" style="pointer-events: none;" />`;
        }

        html += `<g transform="${transform}">
          ${innerHtml}
          <rect x="-12" y="-12" width="24" height="24" fill="transparent" class="trace-stamp-hit-target" data-group-id="${group.id}" data-stamp-index="${stampIndex}" style="cursor: pointer;" pointer-events="all" />
        </g>`;
      });

      // Render Fold Line and Mirrored Elements if Unfold is active
      const foldLine = Engine.getGroupFoldLine(group);
      if (foldLine) {
        html += `<line x1="${foldLine.x1}" y1="${foldLine.y1}" x2="${foldLine.x2}" y2="${foldLine.x2}" stroke="${highlightColor}" stroke-width="2" stroke-dasharray="6 3 2 3" opacity="0.8" style="pointer-events: none;" />`;
        const midFX = (foldLine.x1 + foldLine.x2) / 2;
        const midFY = (foldLine.y1 + foldLine.y2) / 2;
        let foldAngle = (Math.atan2(foldLine.y2 - foldLine.y1, foldLine.x2 - foldLine.x1) * 180) / Math.PI;
        if (foldAngle > 90 || foldAngle < -90) foldAngle = (foldAngle + 180) % 360;
        html += `<text x="${midFX}" y="${midFY}" font-family="sans-serif" font-size="10px" font-weight="700" letter-spacing="1.5px" fill="${highlightColor}" transform="rotate(${foldAngle} ${midFX} ${midFY}) translate(0, -6)" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none; user-select: none;">FOLD LINE</text>`;

        const mirrored = getMirroredElements(group as any, foldLine);
        mirrored.lines.forEach((line) => {
          if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
            html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="${defaultColor}" stroke-width="4" fill="none" opacity="0.5" />`;
          } else {
            html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="${defaultColor}" stroke-width="4" opacity="0.5" />`;
          }
        });
      }

      // Draw current trace points (preview) for the active group
      if (isActiveGroup && Engine.settings.activeTool === "trace") {
        const pts = Engine.settings.currentTracePoints;
        for (let i = 0; i < pts.length; i++) {
          html += `<circle cx="${pts[i].x}" cy="${pts[i].y}" r="${4 / zoom}" fill="${highlightColor}" />`;
        }
        if (pts.length > 0) {
          const p1 = pts[pts.length - 1];
          const p2 = Engine.settings.currentTraceHover || p1;
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 2) {
            html += `<line id="dynamic-trace-line" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${highlightColor}" stroke-width="${2 / zoom}" stroke-dasharray="${4 / zoom} ${4 / zoom}" />`;
          }
        }
      }

      // Draw current grainline preview
      if (isActiveGroup && Engine.settings.activeTool === "grainline" && Engine.settings.currentGrainlineStart) {
        const p1 = Engine.settings.currentGrainlineStart;
        const p2 = Engine.settings.currentGrainlineHover || p1;
        html += `<circle cx="${p1.x}" cy="${p1.y}" r="5" fill="${highlightColor}" />`;
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 2) {
          html += `<line id="dynamic-grainline-line" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${highlightColor}" stroke-width="2" stroke-dasharray="4 4" marker-end="url(#arrowhead-selected)" />`;
        }
      }


      // Draw interactive seam allowance preview
      if (isActiveGroup && Engine.settings.activeTool === "seam_allowance" && Engine.settings.previewSeamAllowancePathId) {
        const previewId = Engine.settings.previewSeamAllowancePathId;
        // The previewId might be a pathId or `line-${lineIndex}`
        let pathLines = [];
        if (previewId.startsWith("line-")) {
          const lIdx = parseInt(previewId.replace("line-", ""), 10);
          if (lIdx >= 0 && group.lines[lIdx]) {
            pathLines = findConnectedPath(group.lines, lIdx).path;
          }
        } else {
          pathLines = group.lines.filter(l => l.pathId === previewId);
        }

        if (pathLines.length > 0) {
          const distances = pathLines.map((l, i) => {
            const originalIndex = group.lines.indexOf(l);
            if (Engine.settings.previewSeamAllowanceDistances && Engine.settings.previewSeamAllowanceDistances[originalIndex] !== undefined) {
              return Engine.settings.previewSeamAllowanceDistances[originalIndex];
            }
            let distStr = Engine.settings.seamAllowanceDistance.trim();
            if (!/[a-zA-Z]$/.test(distStr)) {
              distStr += Engine.settings.seamAllowanceUnit;
            }
            return parseDistanceToPixels(distStr, Engine.settings as any);
          });
          
          const isClosed = pathLines.length > 2 &&
            Math.hypot(pathLines[0].x1 - pathLines[pathLines.length - 1].x2,
                       pathLines[0].y1 - pathLines[pathLines.length - 1].y2) < 1e-4;
          
          const offset = offsetPath(pathLines, distances, isClosed);
          
          offset.forEach(l => {
            if (l.cx1 !== undefined && l.cy1 !== undefined && l.cx2 !== undefined && l.cy2 !== undefined) {
              html += `<path d="M ${l.x1} ${l.y1} C ${l.cx1} ${l.cy1} ${l.cx2} ${l.cy2} ${l.x2} ${l.y2}" stroke="var(--primary)" stroke-width="${2 / zoom}" fill="none" stroke-dasharray="${4 / zoom} ${4 / zoom}" pointer-events="none" />`;
            } else {
              html += `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="var(--primary)" stroke-width="${2 / zoom}" stroke-dasharray="${4 / zoom} ${4 / zoom}" pointer-events="none" />`;
            }
          });
        }
      }
      if (isActiveGroup && Engine.settings.selectionPath && Engine.settings.selectionPath.length > 0) {
        if (Engine.settings.selectTool === "lasso") {
          const pointsStr = Engine.settings.selectionPath.map(p => `${p.x},${p.y}`).join(" ");
          html += `<polygon points="${pointsStr}" fill="var(--primary)" fill-opacity="0.1" stroke="var(--primary)" stroke-width="${1 / zoom}" stroke-dasharray="${4 / zoom} ${4 / zoom}" pointer-events="none" />`;
        } else if (Engine.settings.selectTool === "box" && Engine.settings.selectionPath.length >= 2) {
          const p1 = Engine.settings.selectionPath[0];
          const p2 = Engine.settings.selectionPath[Engine.settings.selectionPath.length - 1];
          const minX = Math.min(p1.x, p2.x);
          const minY = Math.min(p1.y, p2.y);
          const width = Math.abs(p2.x - p1.x);
          const height = Math.abs(p2.y - p1.y);
          html += `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="var(--primary)" fill-opacity="0.1" stroke="var(--primary)" stroke-width="${1 / zoom}" stroke-dasharray="${4 / zoom} ${4 / zoom}" pointer-events="none" />`;
        }
      }

      elems.drawSvg.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" style="position: absolute; top: 0; left: 0; overflow: visible;">${html}</svg>`;
    });

    // Update the magnifier's content to match the groupsContainer
    magContent.innerHTML = groupsContainer.innerHTML;
  };

  const cleanupGestures = setupEditGestures({
    workspace,
    magnifier,
    magContent,
    refreshView: renderDrawings,
    refreshUI: opts?.onUIUpdate,
    updateTransform
  });

  return {
    workspace,
    zoomWrapper,
    fabricBoundary,
    groupsContainer,
    magnifier,
    magContent,
    updateTransform,
    renderDrawings,
    cleanup: cleanupGestures,
  };
}
