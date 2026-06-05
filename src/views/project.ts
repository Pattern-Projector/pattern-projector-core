import { state } from "@/state";
import { t } from "@/lib/i18n";
import { el } from "@/lib/dom";
import * as Engine from "@/views/project-engine";
import * as PrepEngine from "@/views/prep-engine";
import { renderCalibrateGrid } from "@/components/calibrate-grid";
import { renderProjectToolbar } from "@/views/project-toolbar";
import "@/views/project.css";

let renderingFile = "";

export function renderProjectView() {
  const refreshView = () => state.triggerNotify();

  // Initialize default mat area
  if (Engine.settings.points.length === 0) {
    const availableWidth = window.innerWidth;
    const availableHeight = window.innerHeight - 116;
    Engine.resetPoints(availableWidth, availableHeight);
  }
  
  let isPanning = false;
  let startPan = { x: 0, y: 0 };

  const container = el("div", { class: "view-project" });
  
  const calWrapper = el("div", { class: "calibration-offset", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const patternLayer = el("div", { class: "pattern-layer", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const magContent = el("div", { class: "magnifier-content pattern-layer", style: "position: absolute; top: 0; left: 0; transform-origin: 0 0;" });
  const magnifier = el("div", { class: "magnifier" }, [magContent]);
  const viewportRect = el("div", { class: "viewport-rect" });

  const recenter = () => {
    Engine.settings.rotation = 0;
    Engine.settings.flipH = false;
    Engine.settings.flipV = false;
    Engine.settings.zoom = 1;
    Engine.settings.panX = 0;
    Engine.settings.panY = 0;
    updateTransform();
    refreshView();
  };

  const workspace = el("div", { 
    class: `project-workspace ${Engine.settings.isZoomedOut ? "zoomed-out" : ""}`,
    onpointerdown: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;

      if (s.isZoomedOut) {
        const rect = workspace.getBoundingClientRect();
        const fitScale = getFitScale();
        const unitFactor = s.unit === "in" ? 1 : 2.54;
        const matDPI = 96;
        const mcx_px = s.width * (matDPI / unitFactor) / 2;
        const mcy_px = s.height * (matDPI / unitFactor) / 2;

        const dx = (e.clientX - rect.left - rect.width / 2) / fitScale;
        const dy = (e.clientY - rect.top - rect.height / 2) / fitScale;

        s.panX = (mcx_px - (mcx_px + dx)) * (unitFactor / matDPI) * s.savedZoom;
        s.panY = (mcy_px - (mcy_px + dy)) * (unitFactor / matDPI) * s.savedZoom;
        s.isZoomedOut = false; s.zoom = s.savedZoom;
        refreshView();
        return;
      }

      if (s.isMagnifying) return;
      isPanning = true;
      const ppi = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) / s.width || 1;
      startPan = { x: e.clientX - s.panX * ppi, y: e.clientY - s.panY * ppi };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onpointermove: (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const s = Engine.settings;
      const rect = workspace.getBoundingClientRect();

      if (isPanning) {
        const ppi = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) / s.width || 1;
        s.panX = (e.clientX - startPan.x) / ppi;
        s.panY = (e.clientY - startPan.y) / ppi;
        updateTransform();
      }

      if (s.isMagnifying && !s.isZoomedOut) {
        magnifier.style.display = "block";
        magnifier.style.left = `${e.clientX - 125}px`; magnifier.style.top = `${e.clientY - 125}px`;
        const localX = e.clientX - rect.left, localY = e.clientY - rect.top;
        const unitFactor = s.unit === "in" ? 1 : 2.54, matDPI = 96;
        const isSVG = (state.currentFileName || "").toLowerCase().endsWith(".svg");
        const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
        const pdfW = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
        const pdfH = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
        const matW_px = s.width * (matDPI / unitFactor), matH_px = s.height * (matDPI / unitFactor);
        const mcx_px = matW_px / 2, mcy_px = matH_px / 2;

        const calMatrix = Engine.getMatrix3d(s.points, matW_px, matH_px);
        magContent.style.width = `${pdfW}px`;
        magContent.style.height = `${pdfH}px`;

        const userTransform = [
          `translate(${s.panX * (matDPI / unitFactor)}px, ${s.panY * (matDPI / unitFactor)}px)`,
          `translate(${mcx_px}px, ${mcy_px}px)`,
          `scale(${s.zoom})`,
          `rotate(${s.rotation}deg)`,
          `scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`,
          `scale(${PDF_TO_CSS_UNITS})`,
          `translate(${-pdfW / 2}px, ${-pdfH / 2}px)`
        ].join(" ");

        if (calMatrix !== "none") magContent.style.transform = `translate(125px, 125px) scale(2) translate(${-localX}px, ${-localY}px) ${calMatrix} ${userTransform}`;
      } else { magnifier.style.display = "none"; }
    },
    onpointerup: () => { isPanning = false; },
    onwheel: (e: WheelEvent) => { e.preventDefault(); }
  }, [calWrapper, viewportRect, magnifier]);

  calWrapper.append(patternLayer);

  const getFitScale = () => {
    const rect = workspace.getBoundingClientRect();
    if (!rect.width) return 1;
    const scale = Math.min((rect.width - 100) / Engine.settings.width, (rect.height - 100) / Engine.settings.height);
    return Math.max(0.01, scale);
  };

  const updateTransform = () => {
    const s = Engine.settings;
    const rect = workspace.getBoundingClientRect();
    if (!rect.width || s.points.length < 4) return;

    patternLayer.style.opacity = s.isCalibrating ? "0.4" : "1.0";
    const unitFactor = s.unit === "in" ? 1 : 2.54, matDPI = 96;
    const isSVG = (state.currentFileName || "").toLowerCase().endsWith(".svg");
    const PDF_TO_CSS_UNITS = isSVG ? 1 : 96 / 72;
    const pdfW = PrepEngine.cachedPrepData?.dimensions?.width || 1000;
    const pdfH = PrepEngine.cachedPrepData?.dimensions?.height || 1000;
    const matW_px = s.width * (matDPI / unitFactor), matH_px = s.height * (matDPI / unitFactor);
    const mcx_px = matW_px / 2, mcy_px = matH_px / 2;

    const calMatrix = Engine.getMatrix3d(s.points, matW_px, matH_px);
    calWrapper.style.width = `${matW_px}px`;
    calWrapper.style.height = `${matH_px}px`;

    patternLayer.style.width = `${pdfW}px`;
    patternLayer.style.height = `${pdfH}px`;

    const userTransform = [
      `translate(${s.panX * (matDPI / unitFactor)}px, ${s.panY * (matDPI / unitFactor)}px)`,
      `translate(${mcx_px}px, ${mcy_px}px)`,
      `scale(${s.zoom})`,
      `rotate(${s.rotation}deg)`,
      `scaleX(${s.flipH ? -1 : 1}) scaleY(${s.flipV ? -1 : 1})`,
      `scale(${PDF_TO_CSS_UNITS})`,
      `translate(${-pdfW / 2}px, ${-pdfH / 2}px)`
    ].join(" ");

    if (s.isZoomedOut) {
      const fitScale = getFitScale();
      const ppi = Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) / s.width || 1;
      const uiTransform = `translate(${rect.width / 2}px, ${rect.height / 2}px) scale(${fitScale}) translate(${-mcx_px}px, ${-mcy_px}px)`;
      calWrapper.style.transform = `${uiTransform} ${calMatrix}`;
      viewportRect.style.display = "block";
      const ow = (rect.width * fitScale) / (ppi * s.savedZoom), oh = (rect.height * fitScale) / (ppi * s.savedZoom);
      viewportRect.style.width = `${ow}px`; viewportRect.style.height = `${oh}px`;
      viewportRect.style.left = `${rect.width / 2 - (s.savedPanX * (fitScale / s.savedZoom)) - ow / 2}px`;
      viewportRect.style.top = `${rect.height / 2 - (s.savedPanY * (fitScale / s.savedZoom)) - oh / 2}px`;
    } else {
      calWrapper.style.transform = calMatrix;
      viewportRect.style.display = "none";
    }
    patternLayer.style.transform = userTransform;
  };

  const hasRealContent = () => PrepEngine.currentPageSVGs.length > 0 && PrepEngine.currentPageSVGs.some(s => s.length > 50);

  const initPattern = async () => {
    const mime = state.fileData instanceof File ? state.fileData.type : "application/pdf";
    const getEnabledLayers = () => PrepEngine.cachedPrepData?.layers ? PrepEngine.cachedPrepData.layers.filter((l: any) => l.visible !== false).map((l: any) => l.id) : null;
    const getDisabledStyles = () => PrepEngine.cachedPrepData?.lineStyles ? PrepEngine.cachedPrepData.lineStyles.filter((s: any) => s.visible === false).map((s: any) => s.id) : [];

    PrepEngine.initEngine((data: any) => {
      if (data.type === "RESULT") { PrepEngine.updateCurrentSVGs(data.svgs || [data.svg]); renderingFile = ""; refreshView(); }
      else if (data.type === "ERROR") { renderingFile = ""; refreshView(); }
      else if (data.type === "METADATA") { refreshView(); PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() }); }
    });

    if (hasRealContent() || renderingFile === state.currentFileName) return;
    renderingFile = state.currentFileName;

    if (state.fileData && state.currentFileName.toLowerCase().endsWith(".svg")) {
      const text = await state.fileData.text();
      PrepEngine.resetSession(state.currentFileName);
      PrepEngine.setCachedPrepData({ fileName: state.currentFileName, pdfBuffer: null, layers: null, pageCount: 1, lineStyles: null, dimensions: { width: 1000, height: 1000 }, svgs: [text], viewTransform: null });
      const parser = new DOMParser(), doc = parser.parseFromString(text, "image/svg+xml"), svgEl = doc.querySelector("svg");
      if (svgEl && PrepEngine.cachedPrepData) PrepEngine.cachedPrepData.dimensions = { width: svgEl.viewBox.baseVal.width || 1000, height: svgEl.viewBox.baseVal.height || 1000 };
      PrepEngine.updateCurrentSVGs([text]); patternLayer.innerHTML = text; (magnifier.firstChild as HTMLElement).innerHTML = text;
      renderingFile = ""; updateTransform(); refreshView();
      return;
    }

    if (state.fileData && !PrepEngine.currentPdfBuffer) {
      const buf = await state.fileData.arrayBuffer(); PrepEngine.setPdfBuffer(buf); PrepEngine.resetSession(state.currentFileName); PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: buf, mimeType: mime });
    } else if (PrepEngine.currentPdfBuffer) {
      if (!PrepEngine.cachedPrepData?.pageCount) PrepEngine.postToWorker({ type: "GET_METADATA", pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime });
      else PrepEngine.postToWorker({ type: "RENDER", pageRange: "1-", renderIndividual: true, pdfBuffer: PrepEngine.currentPdfBuffer, mimeType: mime, enabledLayers: getEnabledLayers(), disabledStyleIds: getDisabledStyles() });
    }
  };
  initPattern();

  if (hasRealContent()) {
    const patternContent = PrepEngine.currentPageSVGs.join("");
    patternLayer.innerHTML = patternContent; magContent.innerHTML = patternContent;
  } else if (state.fileData) {
    patternLayer.innerHTML = `<div style="width:100vw;height:100vh;display:grid;place-content:center;color:var(--text-muted);font-size:1.2rem;text-align:center;"><div class="material-symbols-rounded spinning" style="font-size:3rem;margin-bottom:1rem;">progress_activity</div>${t("Core.loading")}</div>`;
    magContent.innerHTML = "";
  } else { patternLayer.textContent = t("PdfViewer.noData"); magContent.innerHTML = ""; }

  const toolbar = renderProjectToolbar(Engine.settings, { updateTransform, refreshView, recenter, resetSession: Engine.resetSession, fitToScreen: () => { Engine.settings.zoom = 1; Engine.settings.panX = 0; Engine.settings.panY = 0; updateTransform(); } });
  container.append(toolbar);
  container.append(el("div", { class: "project-main-area", style: "display:flex;flex-direction:column;flex:1;position:relative;overflow:hidden;" }, [
    workspace,
    renderCalibrateGrid(Engine.settings, { onUpdate: refreshView, isOverlay: !Engine.settings.isCalibrating, theme: document.documentElement.dataset.theme as any || "light" })
  ]));

  const ro = new ResizeObserver(() => updateTransform());
  setTimeout(() => { if (workspace.isConnected) { updateTransform(); ro.observe(workspace); } }, 0);
  return container;
}
