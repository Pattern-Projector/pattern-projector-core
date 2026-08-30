import { state, type ViewResult } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import "@/views/trace.css";
import * as Engine from "@/views/trace-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderTraceToolbar, TraceActions } from "@/views/trace-toolbar";
import { renderHeader } from "@/components/header";
import { renderStepper } from "@/components/stepper";
import { getBezierPoint, getBezierNormal, getPpi, getRectifyMatrix, getRotationMatrix, getPathVertices } from "./trace-math";
import { toMatrix3dString, mmul } from "@/lib/canvas-utils";
import { exportSvgContent } from "@/lib/pdf-export";

import { setupTraceGestures } from "@/views/trace-gestures";

type TraceTab = "setup" | "trace";
// activeTab will be determined dynamically in renderTraceView

export async function renderTraceView(): Promise<ViewResult> {
  await Engine.loadPatternSettings(state.currentFileName);
  const imageUrl = Engine.getImageUrl();
  const isImage = /\.(jpg|jpeg|png|webp)$/i.test(state.currentFileName);
  let activeTab: TraceTab = isImage ? "setup" : "trace";

  const workspace = el("div", { class: "trace-workspace", style: "position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none;" }) as HTMLElement;
  const svgContainer = el("div", { style: "transform-origin: 0 0; width: 100%; height: 100%;" }) as HTMLDivElement;
  workspace.appendChild(svgContainer);

  const backgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  svgContainer.appendChild(backgroundLayer);

  const setupBackgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  
  const traceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10;" }) as SVGElement;
  svgContainer.appendChild(traceSvg);

  const magContent = el("div", { class: "magnifier-content trace-layer", style: `position: absolute; top: 0; left: 0; transform-origin: 0 0; display: block;` });
  const magBackgroundLayer = el("div", { 
    class: "trace-background-layer", 
    style: imageUrl ? `background-image: url("${imageUrl}"); position: absolute; inset: 0; background-size: contain; background-repeat: no-repeat; background-position: center; pointer-events: none;` : "position: absolute; inset: 0; pointer-events: none;" 
  });
  magContent.appendChild(magBackgroundLayer);
  
  const magTraceSvg = el("svg", { class: "trace-overlay", style: "position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; z-index: 10; background-color: transparent !important;" }) as SVGElement;
  magContent.appendChild(magTraceSvg);

  const crosshair = el("div", { class: "magnifier-crosshair" });
  const magnifier = el("div", { class: "magnifier" }, [magContent, crosshair]);

  let setupLayer: HTMLElement | null = null;

  if (activeTab === "setup") {
    let cachedRect: DOMRect | null = null;
    setupLayer = renderCalibrateGrid(Engine.settings, { 
      onUpdate: () => {}, 
      content: [setupBackgroundLayer],
      theme: "light", // Document imagery typically requires light-mode calibration lines
      isLoaded: () => true,
      onSave: () => {
        Engine.saveSettings();
      },
      onResetPoints: (width, height, s) => {
        Engine.recordSnapshot();
        Engine.resetCorners(width, height);
      },
      onDragHandle: (x, y, isDragging) => {
        if (isDragging) {
          const rect = setupLayer!.getBoundingClientRect();
          magnifier.style.display = "block";
          magnifier.style.left = `${x - 125}px`;
          magnifier.style.top = `${y - 125 - 185}px`;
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

  const renderTraceOverlay = () => {
    let html = `
      <defs>
        <marker id="arrowhead" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="0 0, 6 2, 0 4" fill="var(--contrast)" />
        </marker>
        <marker id="arrowhead-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="0 0, 6 2, 0 4" fill="var(--primary)" />
        </marker>
        <marker id="arrowhead-start" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="6 0, 0 2, 6 4" fill="var(--contrast)" />
        </marker>
        <marker id="arrowhead-start-selected" markerWidth="6" markerHeight="4" refX="5" refY="2" orient="auto">
          <polygon points="6 0, 0 2, 6 4" fill="var(--primary)" />
        </marker>
      </defs>
    `;
    
    // Find selected path lines if any
    const selectedLine = Engine.settings.selectedLineIndex >= 0 ? Engine.settings.lines[Engine.settings.selectedLineIndex] : null;
    const activePathId = Engine.settings.selectedPathId || selectedLine?.pathId || null;
    const selectedPathLines = activePathId 
      ? Engine.settings.lines.filter(l => l.pathId === activePathId)
      : (Engine.settings.selectedLineIndex >= 0 ? [Engine.settings.lines[Engine.settings.selectedLineIndex]] : []);

    const selectedPathVertices = getPathVertices(selectedPathLines);

    // Draw completed lines
    Engine.settings.lines.forEach((line, index) => {
      const isSelected = selectedPathLines.includes(line);
      const isDirectlySelected = Engine.settings.selectedLineIndex === index;
      const color = isSelected ? "var(--primary)" : "var(--contrast)";
      const weight = 2;
      
      const legacyLine = line as any;
      
      let markerHtml = "";
      if (line.isGrainline) {
        const selectedStr = isSelected ? "-selected" : "";
        if (line.grainlineArrows === "end" || line.grainlineArrows === "both") {
          markerHtml += `marker-end="url(#arrowhead${selectedStr})" `;
        }
        if (line.grainlineArrows === "start" || line.grainlineArrows === "both") {
          markerHtml += `marker-start="url(#arrowhead-start${selectedStr})" `;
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
      
      // Invisible hit target
      if (line.cx1 !== undefined && line.cy1 !== undefined && line.cx2 !== undefined && line.cy2 !== undefined) {
        html += `<path d="M ${line.x1} ${line.y1} C ${line.cx1} ${line.cy1} ${line.cx2} ${line.cy2} ${line.x2} ${line.y2}" stroke="transparent" stroke-width="15" fill="none" class="trace-line-hit-target" data-line-index="${index}" style="cursor: pointer;" />`;
      } else if (legacyLine.cx !== undefined && legacyLine.cy !== undefined) {
        html += `<path d="M ${line.x1} ${line.y1} Q ${legacyLine.cx} ${legacyLine.cy} ${line.x2} ${line.y2}" stroke="transparent" stroke-width="15" fill="none" class="trace-line-hit-target" data-line-index="${index}" style="cursor: pointer;" />`;
      } else {
        html += `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="transparent" stroke-width="15" class="trace-line-hit-target" data-line-index="${index}" style="cursor: pointer;" />`;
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
          html += `<circle cx="${cx1}" cy="${cy1}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-line-index="${index}" data-handle-type="control1" style="cursor: move;" />`;
          html += `<circle cx="${cx2}" cy="${cy2}" r="6" fill="#fff" stroke="${color}" stroke-width="2" class="handle" data-line-index="${index}" data-handle-type="control2" style="cursor: move;" />`;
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
            drawTick(-gap/2);
            drawTick(gap/2);
          } else if (notch.type === 3) {
            drawTick(-gap);
            drawTick(0);
            drawTick(gap);
          }
        });
      }
    });

    // Draw vertex handles for selected path
    selectedPathVertices.forEach((v, vIdx) => {
      html += `<circle cx="${v.x}" cy="${v.y}" r="6" fill="#fff" stroke="var(--primary)" stroke-width="2" class="handle" data-handle-type="vertex" data-vertex-index="${vIdx}" data-vertex-x="${v.x}" data-vertex-y="${v.y}" style="cursor: move;" />`;
    });
    
    // Draw texts
    Engine.settings.texts.forEach((txt, index) => {
      const isSelected = Engine.settings.selectedTextIndex === index;
      const color = isSelected ? "var(--primary)" : "var(--contrast)";
      const transform = txt.rotation ? `rotate(${txt.rotation} ${txt.x} ${txt.y})` : "";
      
      html += `<text x="${txt.x}" y="${txt.y}" font-family="sans-serif" font-size="${txt.fontSize}px" fill="${color}" transform="${transform}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${txt.text}</text>`;
      
      const w = Math.max(20, txt.text.length * txt.fontSize * 0.6);
      const h = txt.fontSize * 1.2;
      html += `<rect x="${txt.x - w/2}" y="${txt.y - h/2}" width="${w}" height="${h}" fill="transparent" transform="${transform}" class="trace-text-hit-target" data-text-index="${index}" style="cursor: pointer;" />`;
    });
    
    // Draw stamps
    Engine.settings.stamps.forEach((stamp, index) => {
      const isSelected = Engine.settings.selectedStampIndex === index;
      const color = isSelected ? "var(--primary)" : "var(--contrast)";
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
        // Try to inline the imported SVG. Strip <?xml> and <!DOCTYPE> if present.
        let cleanSvg = stamp.svgData.replace(/<\?xml.*?\?>/i, "").replace(/<!DOCTYPE.*?>/i, "").trim();
        // Force the color to match selection state and center it roughly if possible
        innerHtml = `<g style="color: ${color}; fill: currentColor; transform: translate(-12px, -12px); width: 24px; height: 24px;">${cleanSvg}</g>`;
      } else {
        innerHtml = `<text x="0" y="0" class="material-symbols-rounded" font-size="24px" fill="${color}" dominant-baseline="middle" text-anchor="middle" style="pointer-events: none;">${stamp.icon}</text>`;
      }

      html += `<g transform="${transform}">
        ${innerHtml}
        <rect x="-12" y="-12" width="24" height="24" fill="transparent" class="trace-stamp-hit-target" data-stamp-index="${index}" style="cursor: pointer;" />
      </g>`;
    });

    // Draw current trace points (preview)
    if (Engine.settings.activeTool === "trace") {
      const pts = Engine.settings.currentTracePoints;
      for (let i = 0; i < pts.length; i++) {
        html += `<circle cx="${pts[i].x}" cy="${pts[i].y}" r="4" fill="var(--contrast)" />`;
      }
    }
    
    traceSvg.innerHTML = html;
    magTraceSvg.innerHTML = html;
  };

  if (activeTab === "trace") {
    renderTraceOverlay();
  }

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
      
      const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="${physicalWidthInches}in" height="${physicalHeightInches}in" viewBox="${x} ${y} ${w} ${h}">${traceSvg.innerHTML}</svg>`;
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

  let toolbar = renderTraceToolbar(
    activeTab,
    isImage,
    Engine.settings,
    actions,
    () => {
      activeTab = activeTab === "setup" ? "trace" : "setup";
      mainContainer.replaceChildren(activeTab === "setup" ? setupLayer! : workspace);
      refreshInternal();
    }
  );

  const fitPatternToScreen = () => {
    const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
    const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
    const u = Engine.settings.unit || "in";
    const widthInInches = u === "cm" ? w / 2.54 : w;
    const heightInInches = u === "cm" ? h / 2.54 : h;
    const targetW = widthInInches * 96;
    const targetH = heightInInches * 96;
    const vW = workspace.clientWidth || window.innerWidth || 1000;
    const vH = workspace.clientHeight || window.innerHeight || 800;
    const maxW = Math.max(100, vW - 120);
    const maxH = Math.max(100, vH - 120);
    const fitScale = Math.min(maxW / targetW, maxH / targetH);
    if (fitScale > 0) {
      Engine.settings.zoomScale = fitScale;
      Engine.settings.panX = (vW - targetW * fitScale) / 2;
      Engine.settings.panY = (vH - targetH * fitScale) / 2;
    }
  };

  let refreshInternal = () => {
    const rot = Engine.settings.rotation || 0;
    const vW = workspace.clientWidth || window.innerWidth || 1000;
    const vH = workspace.clientHeight || window.innerHeight || 800;
    const cx = vW / 2;
    const cy = vH / 2;
    const rotMat = getRotationMatrix(rot, cx, cy);

    if (activeTab === "trace") {
      const w = Engine.settings.width > 0 ? Engine.settings.width : 24;
      const h = Engine.settings.height > 0 ? Engine.settings.height : 16;
      const u = Engine.settings.unit || "in";
      const widthInInches = u === "cm" ? w / 2.54 : w;
      const heightInInches = u === "cm" ? h / 2.54 : h;
      const targetW = widthInInches * 96;
      const targetH = heightInInches * 96;
      const docRotMat = getRotationMatrix(rot, targetW / 2, targetH / 2);
      const rectifyMat = getRectifyMatrix(Engine.settings.points, Engine.settings.width, Engine.settings.height, Engine.settings.unit);
      const finalMat = rectifyMat ? (rot ? mmul(docRotMat, rectifyMat) : rectifyMat) : (rot ? rotMat : null);
      const bgTransform = finalMat ? toMatrix3dString(finalMat) : "";
      backgroundLayer.style.transformOrigin = "0 0";
      backgroundLayer.style.transform = bgTransform;
      magBackgroundLayer.style.transformOrigin = "0 0";
      magBackgroundLayer.style.transform = bgTransform;
      traceSvg.style.transform = "";
      magTraceSvg.style.transform = "";
      svgContainer.style.transform = `translate(${Engine.settings.panX}px, ${Engine.settings.panY}px) scale(${Engine.settings.zoomScale})`;
      renderTraceOverlay();
    } else {
      const bgTransform = rot ? toMatrix3dString(rotMat) : "";
      setupBackgroundLayer.style.transformOrigin = "0 0";
      setupBackgroundLayer.style.transform = bgTransform;
      backgroundLayer.style.transformOrigin = "0 0";
      backgroundLayer.style.transform = bgTransform;
      magBackgroundLayer.style.transformOrigin = "0 0";
      magBackgroundLayer.style.transform = bgTransform;
      traceSvg.style.transform = "";
      magTraceSvg.style.transform = "";
    }
    const newToolbar = renderTraceToolbar(
      activeTab,
      isImage,
      Engine.settings,
      actions,
      () => {
        activeTab = activeTab === "setup" ? "trace" : "setup";
        if (activeTab === "trace") {
          fitPatternToScreen();
        }
        mainContainer.replaceChildren(activeTab === "setup" ? setupLayer! : workspace);
        refreshInternal();
      }
    );
    if (toolbar.parentNode) {
      toolbar.replaceWith(newToolbar);
    }
    toolbar = newToolbar;

    // Update magnifier visibility immediately
    if (Engine.settings.activeTool === "trace" || Engine.settings.activeTool === "grainline") {
      magnifier.style.display = "block";
      if (!magnifier.style.left) {
        // Fallback to center if pointer hasn't moved yet
        magnifier.style.left = "calc(50% - 125px)";
        magnifier.style.top = "calc(50% - 125px)";
      }
    } else {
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
    activeTab === "setup" ? setupLayer! : workspace
  ]);
  document.body.appendChild(magnifier);

  const element = el("div", { class: "view-trace", style: "width: 100%; height: 100%; display: flex; flex-direction: column;" }, [
    mainContainer
  ]) as HTMLElement;

  actions.refresh = refreshInternal;

  // Initial mount of the header
  const oldHeader = document.querySelector(".app-header");
  const handleKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;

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

  if (activeTab === "trace" && Engine.settings.zoomScale === 1 && Engine.settings.panX === 0 && Engine.settings.panY === 0) {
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