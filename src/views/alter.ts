import "./alter.css";
import { state } from "@/state";
import { el } from "@/lib/dom";
import { renderAlterToolbar, AlterState, AlterActions, SpreadUnit, SpreadDirection, AlterationMode, SlashSpreadStep, JoinStep } from "@/views/alter-toolbar";

// Shared view state
const alterState: AlterState = {
  mode: "none",
  slashSpreadStep: "select",
  joinStep: "select",
  spreadAmount: parseFloat(localStorage.getItem("spreadAmount") || "1"),
  spreadUnit: (localStorage.getItem("spreadUnit") as SpreadUnit) || "in",
  spreadDirection: (localStorage.getItem("spreadDirection") as SpreadDirection) || "add",
};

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
    
    let visibleBounds: paper.Rectangle | null = null;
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

  let joinLine1: paper.Path.Line | null = null;
  let joinLine2: paper.Path.Line | null = null;
  let piece1Items: paper.Item[] = [];
  let piece2Items: paper.Item[] = [];

  const actions: AlterActions = {
    setMode: (mode) => {
      alterState.mode = mode;
      alterState.slashSpreadStep = "select";
      alterState.joinStep = "select1";
      loupeCanvas.style.display = "none";
      refreshToolbar();
      activateTool();
    },
    cancel: () => {
      if (slashLine) { slashLine.remove(); slashLine = null; }
      if (pivotPoint) { pivotPoint.remove(); pivotPoint = null; }
      if (spreadPoint) { spreadPoint.remove(); spreadPoint = null; }
      if (joinLine1) { joinLine1.remove(); joinLine1 = null; }
      if (joinLine2) { joinLine2.remove(); joinLine2 = null; }
      // restore colors if canceled during join
      for (const item of [...piece1Items, ...piece2Items]) {
        if (item.data.originalStrokeColor) {
           item.strokeColor = item.data.originalStrokeColor;
        } else {
           item.strokeColor = new paper.Color("black");
        }
      }
      piece1Items = [];
      piece2Items = [];
      alterState.mode = "none";
      loupeCanvas.style.display = "none";
      refreshToolbar();
      activateTool();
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
          piece1Items = [];
          const gatherSelected = (item: paper.Item) => {
            if (item.children && item.className !== 'CompoundPath') {
               item.children.forEach(gatherSelected);
            } else if (item.selected) {
               piece1Items.push(item);
               item.selected = false;
               if (!item.data.originalStrokeColor) item.data.originalStrokeColor = item.strokeColor;
               item.strokeColor = new paper.Color("magenta");
            }
          };
          paperProject.activeLayer.children.forEach(gatherSelected);
          alterState.joinStep = "select2";
        } else if (alterState.joinStep === "select2") {
          piece2Items = [];
          const gatherSelected = (item: paper.Item) => {
            if (item.children && item.className !== 'CompoundPath') {
               item.children.forEach(gatherSelected);
            } else if (item.selected) {
               piece2Items.push(item);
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
             } else if (!piece1Items.includes(item) && !piece2Items.includes(item)) {
               item.visible = false;
             }
          };
          paperProject.activeLayer.children.forEach(hideUnselected);
          
          alterState.joinStep = "line1";
        }
      }
      
      refreshToolbar();
      activateTool();
    },
    done: () => {
      state.view = "load";
    },
    applyJoin: () => {
      if (!joinLine1 || !joinLine2 || !paperProject) return;

      const p1Start = joinLine1.firstSegment.point;
      const p1End = joinLine1.lastSegment.point;
      const p2Start = joinLine2.firstSegment.point;
      const p2End = joinLine2.lastSegment.point;

      const v1 = p1End.subtract(p1Start);
      const v2 = p2End.subtract(p2Start);

      const angle1 = v1.angle;
      const angle2 = v2.angle;
      const rotationAngle = angle1 - angle2;
      const translation = p1Start.subtract(p2Start);

      piece2Items.forEach(item => {
        item.translate(translation);
        item.rotate(rotationAngle, p1Start);
      });

      joinLine1.remove(); joinLine1 = null;
      joinLine2.remove(); joinLine2 = null;
      alterState.joinStep = "apply";
      
      recenterView();
      refreshToolbar();
      activateTool();
    },
    applySpread: (amount: number, unit: SpreadUnit, direction: SpreadDirection) => {
      if (!pivotPoint || !spreadPoint || splitSideB.length === 0) return;
      alterState.spreadAmount = amount;
      alterState.spreadUnit = unit;
      alterState.spreadDirection = direction;
      localStorage.setItem("spreadAmount", String(amount));
      localStorage.setItem("spreadUnit", unit);
      localStorage.setItem("spreadDirection", direction);

      // Convert amount to SVG units (mm)
      const amountMm = unit === "cm" ? amount * 10 : amount * 25.4;
      // Negate for add (since they were swapped)
      const signedMm = direction === "add" ? -amountMm : amountMm;

      const armLength = spreadPoint.position.subtract(pivotPoint.position).length;
      if (armLength < 1) return;

      const angleRad = signedMm / armLength;
      const angleDeg = (angleRad * 180) / Math.PI;

      for (const item of splitSideB) {
        item.rotate(angleDeg, pivotPoint.position);
      }
      spreadPoint.rotate(angleDeg, pivotPoint.position);

      recenterView();
      refreshToolbar();
    },
    exportSvg: () => {
      if (!paperProject) return;
      for (const item of [...splitSideA, ...splitSideB, ...piece1Items, ...piece2Items]) {
        if (item.data.originalStrokeColor) {
          item.strokeColor = item.data.originalStrokeColor;
        } else {
          item.strokeColor = new paper.Color("black");
        }
      }
      if (slashLine) { slashLine.remove(); slashLine = null; }
      if (pivotPoint) { pivotPoint.remove(); pivotPoint = null; }
      if (spreadPoint) { spreadPoint.remove(); spreadPoint = null; }
      if (joinLine1) { joinLine1.remove(); joinLine1 = null; }
      if (joinLine2) { joinLine2.remove(); joinLine2 = null; }
      
      // Remove any Raster images (like logos) which we explicitly don't want exported
      paperProject.activeLayer.getItems({ class: paper.Raster }).forEach(r => r.remove());
      // Completely purge all invisible items (even deep inside groups) so they aren't exported as display="none"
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
        } else if (item.children) {
          // Iterate backwards because we are modifying the array
          for (let i = item.children.length - 1; i >= 0; i--) {
            purgeInvisible(item.children[i]);
          }
          visibleItems.push(item);
        } else {
          visibleItems.push(item);
        }
      };
      
      // We must operate on a clone of the children array since we are removing items
      const topLevelChildren = [...paperProject.activeLayer.children];
      topLevelChildren.forEach(purgeInvisible);
      
      // Calculate perfect bounds of the remaining (visible) items
      const bounds = paperProject.activeLayer.bounds;
      const offset = new paper.Point(-bounds.x, -bounds.y);
      
      // Physically shift the visible items to the 0,0 origin to fix Inkscape offset bugs and browser viewBox bugs
      visibleItems.forEach(item => item.translate(offset));
      
      // We no longer force strokeWidth or strokeColor, allowing the exported SVG 
      // to retain its exact original appearance and line thickness from the PDF.
      
      // Export using built-in Paper.js bounds fitting which perfectly calculates viewBox from 0,0
      let finalSvg = paperProject.exportSVG({ asString: true, bounds: 'content' }) as string;
      
      // Shift items back to their original position
      visibleItems.forEach(item => item.translate(new paper.Point(-offset.x, -offset.y)));
      
      // Restore invisible items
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
      
      // Add XML namespace if missing
      if (!finalSvg.includes('xmlns=')) {
        finalSvg = finalSvg.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
      }
      
      // Set explicit real-world dimensions (use pt to match the internal PDF.js/Paper.js coordinate system)
      // This ensures Inkscape natively applies the correct 1:1 scale, while the browser correctly parses the physical dimensions.
      finalSvg = finalSvg.replace(/width="([^"p]+)"/, (_, w) => `width="${w}pt"`);
      finalSvg = finalSvg.replace(/height="([^"p]+)"/, (_, h) => `height="${h}pt"`);

      const blob = new Blob([finalSvg], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = (state.currentFileName.replace(/\.[^.]+$/, "") || "pattern") + "-altered.svg";
      a.click();
      URL.revokeObjectURL(url);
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
        
        // Convert to <g> and pass the coordinates in the ID so we can translate via Paper.js API.
        // This avoids Paper.js bugs with parsing SVG transform attributes on groups containing text.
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
          const pages = item.getItems({ name: (name: string) => name && name.startsWith("pattern-page-translate_") });
          pages.forEach(page => {
            if (page.name) {
              const parts = page.name.split("_");
              if (parts.length === 3) {
                const tx = parseFloat(parts[1]);
                const ty = parseFloat(parts[2]);
                page.translate(new paper.Point(tx, ty));
              }
            }
          });

          // Adjust view to fit the imported SVG
          paper.view.center = item.bounds.center;
          // Scale to fit (roughly)
          const ratio = Math.min(
            paper.view.bounds.width / item.bounds.width,
            paper.view.bounds.height / item.bounds.height
          ) * 0.9; // 90% of screen
          paper.view.zoom = ratio;
          
          item.strokeColor = new paper.Color("black");
          item.strokeWidth = 1 / paper.view.zoom; // Keep lines thin regardless of zoom

          // Remove all clipping masks to prevent pieces from disappearing when moved
          const clipItems = item.getItems({ match: (i: paper.Item) => i.clipMask });
          clipItems.forEach(c => {
            if (c.parent && c.parent.className === 'Group') {
              (c.parent as paper.Group).clipped = false;
            }
            c.remove();
          });
        }
      });
    }

    // Initialize default tool
    activateTool();
  }, 0);

  let currentPaperTool: paper.Tool | null = null;

  function activateTool() {
    if (currentPaperTool) {
      currentPaperTool.remove();
    }
    
    currentPaperTool = new paper.Tool();
    
    if (alterState.mode === "slash_spread") {
      canvas.style.cursor = 'crosshair';
      if (alterState.slashSpreadStep === "select") setupSelectTool(currentPaperTool);
      else if (alterState.slashSpreadStep === "slash") setupSlashTool(currentPaperTool);
      else if (alterState.slashSpreadStep === "pivot" || alterState.slashSpreadStep === "spread") setupSpreadTool(currentPaperTool);
    } else if (alterState.mode === "join") {
      canvas.style.cursor = 'crosshair';
      if (alterState.joinStep === "select1" || alterState.joinStep === "select2") setupSelectTool(currentPaperTool);
      else if (alterState.joinStep === "line1" || alterState.joinStep === "line2") setupJoinTool(currentPaperTool);
    } else {
      setupPanTool(currentPaperTool);
    }
  }

  // ---- Tool Implementations ----

  function setupPanTool(tool: paper.Tool) {
    let panStart: paper.Point | null = null;
    tool.onMouseDown = (event: paper.ToolEvent) => {
      panStart = event.point;
      canvas.style.cursor = 'grabbing';
    };
    tool.onMouseDrag = (event: paper.ToolEvent) => {
      if (panStart && paper.view) {
        const e = event.event as MouseEvent;
        const delta = new paper.Point(e.movementX, e.movementY);
        const projectDelta = delta.divide(paper.view.zoom);
        paper.view.center = paper.view.center.subtract(projectDelta);
      }
    };
    tool.onMouseUp = () => {
      panStart = null;
      canvas.style.cursor = 'grab';
    };
    canvas.style.cursor = 'grab';
  }

  let selectionBox: paper.Path | null = null;
  let startPoint: paper.Point | null = null;

  function setupSelectTool(tool: paper.Tool) {
    tool.onMouseDown = (event: paper.ToolEvent) => {
      startPoint = event.point;
      if (selectionBox) selectionBox.remove();
      selectionBox = new paper.Path({
        segments: [event.point],
        strokeColor: new paper.Color("#0099ff"),
        dashArray: [4, 4],
        fillColor: new paper.Color(0, 0.6, 1, 0.1),
        closed: false
      });
    };

    tool.onMouseDrag = (event: paper.ToolEvent) => {
      if (selectionBox) {
        selectionBox.add(event.point);
      }
    };

    tool.onMouseUp = (event: paper.ToolEvent) => {
      if (selectionBox && paperProject) {
        selectionBox.closed = true;
        selectionBox.simplify(2);
        
        const selectedItems: paper.Item[] = [];
        
        const checkItem = (item: paper.Item) => {
          if (item instanceof paper.Path || item instanceof paper.CompoundPath || item instanceof paper.Shape || item instanceof paper.PointText) {
            if (item !== selectionBox) {
              let isInside = false;
              let doesIntersect = false;
              
              if (item instanceof paper.Path || item instanceof paper.CompoundPath) {
                const paths = item instanceof paper.CompoundPath ? item.children as paper.Path[] : [item];
                for (const p of paths) {
                  // Check containment
                  if (p.segments) {
                    for (const segment of p.segments) {
                      const projectPoint = p.localToGlobal(segment.point);
                      if (selectionBox!.contains(projectPoint)) {
                        isInside = true;
                        break;
                      }
                    }
                  }
                  // Check intersection to avoid CompoundPath intersection bugs in Paper.js
                  if (p.intersects(selectionBox!)) {
                    doesIntersect = true;
                  }
                  if (isInside || doesIntersect) break;
                }
              } else {
                isInside = selectionBox!.contains(item.bounds.center);
                doesIntersect = item.intersects(selectionBox!);
              }
              
              if (isInside || doesIntersect) {
                selectedItems.push(item);
              }
            }
          } else if (item.children) {
            item.children.forEach(checkItem);
          }
        };

        paperProject.activeLayer.children.forEach(checkItem);

        paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
           if (item instanceof paper.Path || item instanceof paper.CompoundPath || item instanceof paper.Shape || item instanceof paper.PointText) {
             item.selected = false;
           }
        });
        
        selectedItems.forEach(item => {
          item.selected = true;
        });

        selectionBox.remove();
        selectionBox = null;
        
        // Force view update to ensure selection highlights render
        paper.view.update();
      }
    };
  }

  let slashLine: paper.Path.Line | null = null;
  let splitSideA: paper.Item[] = [];
  let splitSideB: paper.Item[] = [];
  let selectedPieceGroup: paper.Group | null = null;

  function getSelectedItems(): paper.Item[] {
    return paperProject ? paperProject.activeLayer.getItems({ match: (item: paper.Item) => item.selected && !(item instanceof paper.Layer) }) : [];
  }

  function setupSlashTool(tool: paper.Tool) {
    tool.onMouseDown = (event: paper.ToolEvent) => {
      if (slashLine) slashLine.remove();
      slashLine = new paper.Path.Line(event.point, event.point);
      slashLine.strokeColor = new paper.Color("red");
      slashLine.strokeWidth = 2 / paper.view.zoom;
      slashLine.selected = false; // Don't count as part of the pattern
    };
    
    tool.onMouseDrag = (event: paper.ToolEvent) => {
      if (slashLine) {
        slashLine.lastSegment.point = event.point;
      }
    };

    tool.onMouseUp = (event: paper.ToolEvent) => {
      if (!slashLine || !paperProject) return;
      
      let targetItems = getSelectedItems();
      if (targetItems.length === 0) {
        targetItems = paperProject.activeLayer.getItems({ 
          match: (item: paper.Item) => item.visible && item !== slashLine && !(item instanceof paper.Layer) && (item instanceof paper.Path || item instanceof paper.Shape || item instanceof paper.PointText || item instanceof paper.Raster) 
        });
      }
      
      if (targetItems.length === 0) {
        slashLine.remove();
        slashLine = null;
        return;
      }

      // Convert any Shape items to Path items so getIntersections works
      targetItems = targetItems.map(item => {
        if (item instanceof paper.Shape) {
          return item.toPath(true);
        }
        return item;
      });

      // Create an extended slash line in global (view) coordinate space
      const p1 = slashLine.firstSegment.point;
      const p2 = slashLine.lastSegment.point;
      const lineVector = p2.subtract(p1);
      const extendedSlash = new paper.Path.Line(
        p1.subtract(lineVector.normalize(10000)),
        p2.add(lineVector.normalize(10000))
      );

      // Helper: classify a point in GLOBAL space against the slash line
      const getSide = (globalPoint: paper.Point): number => {
        const v1 = p2.subtract(p1);
        const v2 = globalPoint.subtract(p1);
        return v1.x * v2.y - v1.y * v2.x;
      };

      const sideAItems: paper.Item[] = [];
      const sideBItems: paper.Item[] = [];
      const newPaths: paper.Path[] = [];

      // Process each path in-place (no re-parenting, no matrix manipulation)
      const processPath = (path: paper.Path) => {
        // Paper.js getIntersections accounts for parent transforms internally —
        // pass extendedSlash directly in project space
        const intersections = path.getIntersections(extendedSlash);

        if (intersections.length === 0) {
          // bounds.center is already in project space in Paper.js
          if (getSide(path.bounds.center) >= 0) {
            sideAItems.push(path);
          } else {
            sideBItems.push(path);
          }
          return;
        }

        // Sort intersections from end to start so offsets don't shift when splitting
        intersections.sort((a, b) => b.offset - a.offset);

        let remaining: paper.Path = path;
        const pieces: paper.Path[] = [];

        for (const ix of intersections) {
          const split = remaining.splitAt(ix.offset);
          if (split) {
            pieces.push(split);
          }
        }
        pieces.push(remaining);

        for (const piece of pieces) {
          newPaths.push(piece);
          if (getSide(piece.bounds.center) >= 0) {
            sideAItems.push(piece);
          } else {
            sideBItems.push(piece);
          }
        }
      };


      // Split all target paths
      for (const item of targetItems) {
        if (item instanceof paper.Path) {
          processPath(item);
        } else {
          // Non-path items (text, raster): bounds.center is already in project space
          if (getSide(item.bounds.center) >= 0) {
            sideAItems.push(item);
          } else {
            sideBItems.push(item);
          }
        }
      }

      extendedSlash.remove();

      // Clear previous sides
      splitSideA = [];
      splitSideB = [];

      for (const item of sideAItems) {
        item.data.originalStrokeColor = item.strokeColor;
        if (item instanceof paper.Path || item instanceof paper.Shape) {
          item.strokeColor = new paper.Color("blue");
        }
        splitSideA.push(item);
      }
      for (const item of sideBItems) {
        item.data.originalStrokeColor = item.strokeColor;
        if (item instanceof paper.Path || item instanceof paper.Shape) {
          item.strokeColor = new paper.Color("green");
        }
        splitSideB.push(item);
      }

      // Switch to spread tool
      alterState.slashSpreadStep = "pivot";
      refreshToolbar();
      activateTool();
    };
  }


  let pivotPoint: paper.Path.Circle | null = null;
  let spreadPoint: paper.Path.Circle | null = null;

  function setupSpreadTool(tool: paper.Tool) {
    tool.onMouseDown = (event: paper.ToolEvent) => {
      if (splitSideB.length === 0 || !slashLine) return;

      const nearestPoint = slashLine.getNearestPoint(event.point);
      if (!nearestPoint) return;

      if (alterState.slashSpreadStep === "pivot") {
        if (pivotPoint) pivotPoint.remove();
        if (spreadPoint) { spreadPoint.remove(); spreadPoint = null; }
        pivotPoint = new paper.Path.Circle({
          center: nearestPoint,
          radius: 6 / paper.view.zoom,
          fillColor: new paper.Color("orange"),
          strokeColor: new paper.Color("white"),
          strokeWidth: 1.5 / paper.view.zoom,
        });
        alterState.slashSpreadStep = "spread";
        refreshToolbar();
      } else if (alterState.slashSpreadStep === "spread") {
        if (spreadPoint) spreadPoint.remove();
        spreadPoint = new paper.Path.Circle({
          center: nearestPoint,
          radius: 6 / paper.view.zoom,
          fillColor: new paper.Color("dodgerblue"),
          strokeColor: new paper.Color("white"),
          strokeWidth: 1.5 / paper.view.zoom,
        });
        alterState.slashSpreadStep = "apply";
        refreshToolbar();
        activateTool();
      }
    };
  }

  let currentJoinLine: paper.Path.Line | null = null;

  function setupJoinTool(tool: paper.Tool) {
    loupeCanvas.style.display = "block";

    tool.onMouseMove = (event: paper.ToolEvent) => {
      const e = event.event as MouseEvent;
      loupeCanvas.style.left = `${e.offsetX - 100}px`;
      loupeCanvas.style.top = `${e.offsetY - 100}px`;
      drawLoupe(e.offsetX, e.offsetY);
    };

    tool.onMouseDown = (event: paper.ToolEvent) => {
      if (currentJoinLine) currentJoinLine.remove();
      currentJoinLine = new paper.Path.Line(event.point, event.point);
      currentJoinLine.strokeColor = new paper.Color(alterState.joinStep === "line1" ? "magenta" : "cyan");
      currentJoinLine.strokeWidth = 2 / paper.view.zoom;
      
      const e = event.event as MouseEvent;
      drawLoupe(e.offsetX, e.offsetY);
    };
    
    tool.onMouseDrag = (event: paper.ToolEvent) => {
      if (currentJoinLine) {
        currentJoinLine.lastSegment.point = event.point;
      }
      const e = event.event as MouseEvent;
      loupeCanvas.style.left = `${e.offsetX - 100}px`;
      loupeCanvas.style.top = `${e.offsetY - 100}px`;
      drawLoupe(e.offsetX, e.offsetY);
    };

    tool.onMouseUp = (event: paper.ToolEvent) => {
      if (!currentJoinLine) return;
      
      if (currentJoinLine.length < 5 / paper.view.zoom) {
        currentJoinLine.remove();
        currentJoinLine = null;
        return;
      }

      if (alterState.joinStep === "line1") {
        joinLine1 = currentJoinLine;
        alterState.joinStep = "line2";
      } else if (alterState.joinStep === "line2") {
        joinLine2 = currentJoinLine;
        alterState.joinStep = "apply";
        loupeCanvas.style.display = "none";
      }
      currentJoinLine = null;
      
      refreshToolbar();
      activateTool();
    };
  }

  return container;
}
