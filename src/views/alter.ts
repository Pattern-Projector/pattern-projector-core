import "./alter.css";
import { state } from "@/state";
import { el } from "@/lib/dom";
import { renderAlterToolbar } from "@/views/alter-toolbar";
import { 
  alterState, 
  AlterActions, 
  applyJoinEngine, 
  applySpreadEngine, 
  exportSvgEngine,
  importSvgEngine
} from "@/views/alter-engine";
import { activateTool } from "@/views/alter-tools";

export async function renderAlterView(): Promise<HTMLElement> {
  const paper = (await import("paper")).default;
  const container = document.createElement("div");
  container.className = "alter-container";

  // Create canvas for paper.js
  const canvas = el("canvas", { class: "alter-canvas" }) as HTMLCanvasElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  
  const loupeCanvas = el("canvas", { 
    class: "alter-loupe-canvas", 
    width: "200",
    height: "200",
    style: "position: absolute; width: 200px; height: 200px; border-radius: 50%; border: 2px solid #0099ff; box-shadow: 0 4px 12px rgba(0,0,0,0.3); pointer-events: none; display: none; z-index: 100; image-rendering: pixelated; background: white;" 
  }) as HTMLCanvasElement;
  const loupeCtx = loupeCanvas.getContext("2d")!;
  
  function drawLoupe(offsetX: number, offsetY: number) {
    if (loupeCanvas.style.display === "none") return;
    loupeCtx.clearRect(0, 0, 200, 200);
    const dpr = window.devicePixelRatio || 1;
    const zoom = 3;
    const srcSize = 200 / zoom; 
    const sx = (offsetX * dpr) - (srcSize / 2);
    const sy = (offsetY * dpr) - (srcSize / 2);
    
    loupeCtx.save();
    loupeCtx.beginPath();
    loupeCtx.arc(100, 100, 100, 0, Math.PI * 2);
    loupeCtx.clip();
    
    loupeCtx.fillStyle = "white";
    loupeCtx.fillRect(0, 0, 200, 200);
    
    loupeCtx.drawImage(canvas, sx, sy, srcSize, srcSize, 0, 0, 200, 200);
    
    loupeCtx.strokeStyle = "rgba(255, 0, 0, 0.8)";
    loupeCtx.lineWidth = 1;
    loupeCtx.beginPath();
    loupeCtx.moveTo(100, 85); loupeCtx.lineTo(100, 115);
    loupeCtx.moveTo(85, 100); loupeCtx.lineTo(115, 100);
    loupeCtx.stroke();
    loupeCtx.restore();
  }

  const svgContainer = el("div", { class: "alter-svg-container", style: "position: relative; flex-grow: 1; overflow: hidden;" }, [canvas, loupeCanvas]);
  
  // Create a wrapper to hold the toolbar and the canvas
  const contentWrapper = el("div", { style: "display: flex; flex-direction: column; height: 100%;" });

  const refreshToolbar = () => {
    const newToolbar = renderAlterToolbar(alterState, actions);
    toolbarContainer.replaceChildren(newToolbar);
  };

  const recenterView = () => {
    if (!paperProject) return;
    
    let visibleBounds: any = null;
    const includeBounds = (item: paper.Item) => {
      if (!item.visible) return;
      if (item.children && item.className !== 'CompoundPath') {
        item.children.forEach(includeBounds);
      } else {
        if (!visibleBounds) {
          visibleBounds = item.bounds.clone();
        } else {
          visibleBounds = visibleBounds.unite(item.bounds);
        }
      }
    };
    
    paperProject.activeLayer.children.forEach(includeBounds);
    if (!visibleBounds || visibleBounds.width === 0 || visibleBounds.height === 0) return;
    
    paper.view.center = visibleBounds.center;
    const ratio = Math.min(
      paper.view.bounds.width / visibleBounds.width,
      paper.view.bounds.height / visibleBounds.height
    ) * 0.9;
    paper.view.zoom = ratio;
  };

  const triggerTool = () => {
    if (paperProject) {
      activateTool({
        paperCore: paper,
        paperProject,
        canvas,
        loupeCanvas,
        drawLoupe,
        refreshToolbar
      });
    }
  };

  const actions: AlterActions = {
    setMode: (mode) => {
      alterState.mode = mode;
      alterState.slashSpreadStep = "select";
      alterState.joinStep = "select1";
      loupeCanvas.style.display = "none";
      refreshToolbar();
      triggerTool();
    },
    cancel: () => {
      if (alterState.slashLine) { alterState.slashLine.remove(); alterState.slashLine = null; }
      if (alterState.pivotPoint) { alterState.pivotPoint.remove(); alterState.pivotPoint = null; }
      if (alterState.spreadPoint) { alterState.spreadPoint.remove(); alterState.spreadPoint = null; }
      if (alterState.joinLine1) { alterState.joinLine1.remove(); alterState.joinLine1 = null; }
      if (alterState.joinLine2) { alterState.joinLine2.remove(); alterState.joinLine2 = null; }
      // restore colors if canceled during join
      for (const item of [...alterState.piece1Items, ...alterState.piece2Items]) {
        if (item.data.originalStrokeColor) {
           item.strokeColor = item.data.originalStrokeColor;
        } else {
           item.strokeColor = new paper.Color("black");
        }
      }
      alterState.piece1Items = [];
      alterState.piece2Items = [];
      alterState.mode = "none";
      loupeCanvas.style.display = "none";
      refreshToolbar();
      triggerTool();
    },
    confirmSelection: () => {
      if (!paperProject) return;
      let hasSelection = false;
      
      // Check if anything is selected first
      paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
        if (item.selected) hasSelection = true;
      });
      
      if (!hasSelection) return;

      if (alterState.mode === "slash_spread") {
        const hideUnselected = (item: paper.Item) => {
          if (item.children && item.className !== 'CompoundPath') {
            item.children.forEach(hideUnselected);
          } else {
            if (!item.selected) item.visible = false;
          }
        };
        paperProject.activeLayer.children.forEach(hideUnselected);
        
        // Deselect all
        paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
          item.selected = false;
        });
        
        alterState.slashSpreadStep = "slash";
      } else if (alterState.mode === "join") {
        if (alterState.joinStep === "select1") {
          alterState.piece1Items = [];
          const gatherSelected = (item: paper.Item) => {
            if (item.children && item.className !== 'CompoundPath') {
               item.children.forEach(gatherSelected);
            } else if (item.selected) {
               alterState.piece1Items.push(item);
               item.selected = false;
               if (!item.data.originalStrokeColor) item.data.originalStrokeColor = item.strokeColor;
               item.strokeColor = new paper.Color("magenta");
            }
          };
          paperProject.activeLayer.children.forEach(gatherSelected);
          alterState.joinStep = "select2";
        } else if (alterState.joinStep === "select2") {
          alterState.piece2Items = [];
          const gatherSelected = (item: paper.Item) => {
            if (item.children && item.className !== 'CompoundPath') {
               item.children.forEach(gatherSelected);
            } else if (item.selected) {
               alterState.piece2Items.push(item);
               item.selected = false;
               if (!item.data.originalStrokeColor) item.data.originalStrokeColor = item.strokeColor;
               item.strokeColor = new paper.Color("cyan");
            }
          };
          paperProject.activeLayer.children.forEach(gatherSelected);
          
          // Isolate pieces
          const hideUnselected = (item: paper.Item) => {
             if (item.children && item.className !== 'CompoundPath') {
               item.children.forEach(hideUnselected);
             } else if (!alterState.piece1Items.includes(item) && !alterState.piece2Items.includes(item)) {
               item.visible = false;
             }
          };
          paperProject.activeLayer.children.forEach(hideUnselected);
          
          alterState.joinStep = "line1";
        }
      }
      
      refreshToolbar();
      triggerTool();
    },
    done: () => {
      state.view = "load";
    },
    applyJoin: () => {
      if (!paperProject) return;
      applyJoinEngine(paperProject, recenterView, refreshToolbar, triggerTool);
    },
    applySpread: (amount, unit, direction) => {
      applySpreadEngine(amount, unit, direction, recenterView, refreshToolbar);
    },
    exportSvg: () => {
      if (!paperProject) return;
      exportSvgEngine(paper, paperProject);
    },
  };

  const toolbarContainer = el("div", { class: "alter-toolbar-wrapper" }, [
    renderAlterToolbar(alterState, actions)
  ]);

  contentWrapper.append(toolbarContainer, svgContainer);
  container.appendChild(contentWrapper);

  // Setup paper.js
  let paperProject: paper.Project | null = null;
  
  // View interaction logic
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!paperProject) return;
    
    const oldZoom = paper.view.zoom;
    const zoomDelta = e.deltaY > 0 ? 0.9 : 1.1;
    const newZoom = oldZoom * zoomDelta;
    
    const mousePos = new paper.Point(e.offsetX, e.offsetY);
    const viewPos = paper.view.viewToProject(mousePos);
    
    paper.view.zoom = newZoom;
    
    const newViewPos = paper.view.viewToProject(mousePos);
    const offset = viewPos.subtract(newViewPos);
    paper.view.center = paper.view.center.add(offset);
  });

  let isPanning = false;
  let lastPanPoint: paper.Point | null = null;

  canvas.addEventListener('mousedown', (e) => {
    // Middle click or Space/Shift + Left click
    if (e.button === 1 || (e.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey))) {
      if (!paperProject) return;
      isPanning = true;
      lastPanPoint = new paper.Point(e.clientX, e.clientY);
      canvas.style.cursor = 'grabbing';
      e.stopPropagation(); // Prevent paper tools from firing
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (isPanning && paperProject && lastPanPoint) {
      const currentPoint = new paper.Point(e.clientX, e.clientY);
      const delta = lastPanPoint.subtract(currentPoint);
      lastPanPoint = currentPoint;
      
      const projectDelta = delta.divide(paper.view.zoom);
      paper.view.center = paper.view.center.add(projectDelta);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (isPanning) {
      isPanning = false;
      lastPanPoint = null;
      canvas.style.cursor = 'default';
    }
  });

  // We use setTimeout to ensure canvas is in DOM before setup
  setTimeout(async () => {
    paper.setup(canvas);
    paperProject = paper.project;

    let svgData = state.currentSvg;
    if (!svgData && state.fileData) {
      if (state.currentFileName.toLowerCase().endsWith(".svg")) {
        svgData = await state.fileData.text();
      }
    }

    if (svgData) {
      await importSvgEngine(paper, paperProject, svgData);
    }

    // Initialize default tool
    triggerTool();
  }, 0);

  return container;
}
