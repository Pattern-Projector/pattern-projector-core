import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { state } from "@/state";
import { renderGuidelinesOverlay } from "@/components/guideline-overlay";
import { renderDraftingOverlay } from "@/components/drafting-overlay";
import type { ProjectContext } from "./project-types";

export function getStitchedDimensions() {
  const isSVG = (state.currentFileName || "").toLowerCase().endsWith(".svg");
  const cols = PrepEngine.settings.currentLineCount;
  const totalPages = PrepEngine.currentPageSVGs.length;
  const rows = Math.ceil(totalPages / cols);
  const pageWidth = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
  const pageHeight = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
  const margin = PrepEngine.settings.currentHorizontalMargin;
  
  const totalW = cols * pageWidth + (cols - 1) * margin;
  const totalH = rows * pageHeight + (rows - 1) * margin;
  
  return { totalW, totalH, isSVG };
}

let lastFilterTheme = "";

export function updateFilters(dom: ProjectContext["dom"]) {
  const theme = document.documentElement.dataset.theme || "light";
  if (theme === lastFilterTheme) return;
  lastFilterTheme = theme;
  
  const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);
  if (dom.recolorMatrixEl) {
    const matrixValues = recolourHex ? Engine.getRecolourMatrix(recolourHex) : "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0";
    dom.recolorMatrixEl.setAttribute("values", matrixValues);
  }
}



export function updateTransform(ctx: ProjectContext) {
  const { vs, dom } = ctx;
  vs.currentUpdateTransform = ctx.updateTransform;
  const s = Engine.settings;
  Engine.broadcastSettings();
  const rect = dom.workspace.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || s.points.length < 4) return;

  if (dom.movementPad) {
    dom.movementPad.style.display = s.showMovement ? "grid" : "none";
    (dom.movementPad as any).updatePadState?.();
  }

  updateFilters(dom);
  if (dom.erodeMorphologyEl) {
    const currentRadius = dom.erodeMorphologyEl.getAttribute("radius");
    const newRadius = String(vs.isPanning ? 0 : Math.max(0, s.lineWeight - 1));
    if (currentRadius !== newRadius) {
      dom.erodeMorphologyEl.setAttribute("radius", newRadius);
    }
  }
  if (dom.patternLayer.style.display !== (s.isCalibrating ? "none" : "block")) {
    dom.patternLayer.style.display = s.isCalibrating ? "none" : "block";
  }
  if (dom.magContent.style.display !== (s.isCalibrating ? "none" : "block")) {
    dom.magContent.style.display = s.isCalibrating ? "none" : "block";
  }
  
  const showGridOverlay = s.isCalibrating || s.showGrid || s.showBorder || s.showPaper || s.showFlipLines || s.showWrongSide;
  const newGridDisplay = showGridOverlay ? "block" : "none";
  if (dom.gridOverlay.style.display !== newGridDisplay) {
    dom.gridOverlay.style.display = newGridDisplay;
  }
  
  if (!s.isCalibrating && s.showWrongSide && (s.flipH !== s.flipV)) {
    dom.gridOverlay.style.backgroundImage = `radial-gradient(rgba(var(--contrast-rgb), 0.4) 20%, transparent 21%), radial-gradient(rgba(var(--contrast-rgb), 0.4) 20%, transparent 21%)`;
    dom.gridOverlay.style.backgroundSize = "30px 30px";
    dom.gridOverlay.style.backgroundPosition = "0 0, 15px 15px";
  } else {
    dom.gridOverlay.style.backgroundImage = "none";
    dom.gridOverlay.style.backgroundSize = "";
    dom.gridOverlay.style.backgroundPosition = "";
  }
  
  const theme = document.documentElement.dataset.theme || "light";
  const recolourHex = theme === "green" ? "#00ff00" : (theme === "dark" ? "#ffffff" : undefined);

  const { totalW, totalH } = getStitchedDimensions();
  
  const patternW_px = totalW * Engine.PDF_TO_CSS_UNITS;
  const patternH_px = totalH * Engine.PDF_TO_CSS_UNITS;
  
  let fitScale = 1;
  if (s.isZoomedOut) {
    fitScale = Math.min((rect.width - 60) / patternW_px, (rect.height - 160) / patternH_px);
  }

  const newLineWeight = `${s.lineWeight}px`;
  if (dom.patternLayer.style.getPropertyValue("--line-weight") !== newLineWeight) {
    dom.patternLayer.style.setProperty("--line-weight", newLineWeight);
    dom.magContent.style.setProperty("--line-weight", newLineWeight);
  }

  const newQualityFilter = vs.isPanning ? "none" : Engine.getQualityFilter(s.lineWeight - 1, s.isMagnifying);
  if (dom.patternLayer.style.getPropertyValue("--quality-filter") !== newQualityFilter) {
    dom.patternLayer.style.setProperty("--quality-filter", newQualityFilter);
  }

  const newThemeFilter = Engine.getThemeFilter(recolourHex);
  if (dom.patternLayer.style.getPropertyValue("--theme-filter") !== newThemeFilter) {
    dom.patternLayer.style.setProperty("--theme-filter", newThemeFilter);
    dom.magContent.style.setProperty("--theme-filter", newThemeFilter);
  }
  
  const guidelineCtx = {
    isPanning: vs.isPanning,
    workspaceRect: dom.workspace.getBoundingClientRect(),
    totalW,
    totalH,
    isSVG: getStitchedDimensions().isSVG,
    themeFilter: newThemeFilter
  };

  if (s.isZoomedOut) {
    const scaledW = patternW_px * fitScale;
    const scaledH = patternH_px * fitScale;
    dom.calWrapper.style.transform = "none";
    dom.patternLayer.style.transform = `translate(${rect.width / 2 - scaledW / 2}px, ${rect.height / 2 + 40 - scaledH / 2}px)`;
    dom.patternLayer.style.width = `${scaledW}px`;
    dom.patternLayer.style.height = `${scaledH}px`;

    const unitFactor = s.unit === "in" ? 1 : 2.54, pxToUnits = unitFactor / 96;
    const matW_screen = (s.width / pxToUnits) * fitScale / s.zoom, matH_screen = (s.height / pxToUnits) * fitScale / s.zoom;
    const rad = (-s.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const ux = -s.panX / s.zoom, uy = -s.panY / s.zoom;
    let rx = ux * cos - uy * sin, ry = ux * sin + uy * cos;
    if (s.flipH) rx = -rx; if (s.flipV) ry = -ry;

    dom.viewportRect.style.display = "block";
    dom.viewportRect.style.width = `${matW_screen}px`; dom.viewportRect.style.height = `${matH_screen}px`;
    const cx = rect.width / 2 + (rx / pxToUnits) * fitScale;
    const cy = rect.height / 2 + 40 + (ry / pxToUnits) * fitScale;
    dom.viewportRect.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${-s.rotation}deg) scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`;
    
    const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
    dom.guidelinesSvg.style.display = overlayResult.display;
    dom.guidelinesSvg.innerHTML = overlayResult.innerHTML;
    
    const draftResult = renderDraftingOverlay(Engine.settings, guidelineCtx);
    dom.draftingSvg.style.display = draftResult.display;
    dom.draftingSvg.innerHTML = draftResult.innerHTML;
    return;
  }

  dom.viewportRect.style.display = "none";
  const finalMatrix = Engine.getProjectorMatrix(s, totalW, totalH, true);
  dom.calWrapper.style.transform = "none";
  dom.patternLayer.style.transform = finalMatrix;
  dom.patternLayer.style.width = `${patternW_px}px`;
  dom.patternLayer.style.height = `${patternH_px}px`;
  
  const overlayResult = renderGuidelinesOverlay(Engine.settings, guidelineCtx);
  if (dom.guidelinesSvg.style.display !== overlayResult.display) dom.guidelinesSvg.style.display = overlayResult.display;
  if (dom.guidelinesSvg.innerHTML !== overlayResult.innerHTML) dom.guidelinesSvg.innerHTML = overlayResult.innerHTML;

  const draftResult = renderDraftingOverlay(Engine.settings, guidelineCtx);
  if (dom.draftingSvg.style.display !== draftResult.display) dom.draftingSvg.style.display = draftResult.display;
  if (dom.draftingSvg.innerHTML !== draftResult.innerHTML) dom.draftingSvg.innerHTML = draftResult.innerHTML;

  if (!vs.isPanning) {
    let pumpFrames = 0;
    const pump = () => {
      if (pumpFrames++ < 4) {
        dom.patternLayer.style.opacity = pumpFrames % 2 === 0 ? "0.99" : "1";
        requestAnimationFrame(pump);
      } else {
        dom.patternLayer.style.opacity = "1";
      }
    };
    requestAnimationFrame(pump);
  }
  ctx.updateWarningBanner();
}
