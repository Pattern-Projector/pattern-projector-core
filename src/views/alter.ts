import "./alter.css";
import { state } from "@/state";
import { el } from "@/lib/dom";
import { renderAlterToolbar, AlterState, AlterActions, SpreadStep } from "@/views/alter-toolbar";

// Shared view state
const alterState: AlterState = {
  activeTool: "select",
  spreadStep: "none",
  spreadAmount: 10,
};

export async function renderAlterView(): Promise<HTMLElement> {
  const paper = (await import("paper")).default;
  const container = document.createElement("div");
  container.className = "alter-container";

  // Create canvas for paper.js
  const canvas = el("canvas", { class: "alter-canvas" }) as HTMLCanvasElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  
  const svgContainer = el("div", { class: "alter-svg-container" }, [canvas]);
  
  // Create a wrapper to hold the toolbar and the canvas
  const contentWrapper = el("div", { style: "display: flex; flex-direction: column; height: 100%;" });

  const refreshToolbar = () => {
    const newToolbar = renderAlterToolbar(alterState, actions);
    toolbarContainer.replaceChildren(newToolbar);
  };

  const actions: AlterActions = {
    setTool: (tool) => {
      alterState.activeTool = tool;
      if (tool !== "spread") {
        alterState.spreadStep = "none";
      }
      refreshToolbar();
      activateTool(tool);
    },
    isolateSelection: () => {
      if (!paperProject) return;
      let hasSelection = false;
      
      // Check if anything is selected first
      paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
        if (item.selected) hasSelection = true;
      });
      
      if (!hasSelection) return;

      const hideUnselected = (item: paper.Item) => {
        if (item instanceof paper.Path || item instanceof paper.Shape || item instanceof paper.PointText) {
          if (!item.selected) {
            item.visible = false;
          }
        } else if (item.children) {
          item.children.forEach(hideUnselected);
        }
      };
      
      paperProject.activeLayer.children.forEach(hideUnselected);
      
      // Deselect all
      paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
        item.selected = false;
      });
      
      refreshToolbar();
    },
    done: () => {
      state.view = "load";
    },
    applySpread: (amountMm: number) => {
      if (!pivotPoint || !spreadPoint || splitSideB.length === 0) return;
      alterState.spreadAmount = amountMm;

      // Arm length = distance between pivot and spread point
      const armLength = spreadPoint.position.subtract(pivotPoint.position).length;
      if (armLength < 1) return;

      // Convert mm to angle. SVG units are mm for our patterns.
      // Positive amount = spread (open), negative = overlap (close).
      const angleRad = amountMm / armLength;
      const angleDeg = (angleRad * 180) / Math.PI;

      for (const item of splitSideB) {
        item.rotate(angleDeg, pivotPoint.position);
      }
      // Also rotate the spread point marker itself so it stays on the pattern
      spreadPoint.rotate(angleDeg, pivotPoint.position);

      refreshToolbar();
    },
  };

  const toolbarContainer = el("div", { class: "alter-toolbar-wrapper" }, [
    renderAlterToolbar(alterState, actions)
  ]);

  contentWrapper.append(toolbarContainer, svgContainer);
  container.appendChild(contentWrapper);

  // Setup paper.js
  let paperProject: paper.Project | null = null;
  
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
        }
      });
    }

    // Initialize default tool
    activateTool(alterState.activeTool);
  }, 0);

  let currentPaperTool: paper.Tool | null = null;

  function activateTool(mode: "select" | "slash" | "spread") {
    if (currentPaperTool) {
      currentPaperTool.remove();
    }
    
    currentPaperTool = new paper.Tool();
    
    if (mode === "select") {
      setupSelectTool(currentPaperTool);
    } else if (mode === "slash") {
      setupSlashTool(currentPaperTool);
    } else if (mode === "spread") {
      setupSpreadTool(currentPaperTool);
    }
  }

  // ---- Tool Implementations (Placeholders for now) ----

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
        let checkedCount = 0;
        
        const checkItem = (item: paper.Item) => {
          if (item instanceof paper.Path || item instanceof paper.Shape || item instanceof paper.PointText) {
            if (item !== selectionBox) {
              checkedCount++;
              let isInside = false;
              
              if (item instanceof paper.Path) {
                for (const segment of item.segments) {
                  const projectPoint = item.localToGlobal(segment.point);
                  if (selectionBox!.contains(projectPoint)) {
                    isInside = true;
                    break;
                  }
                }
              } else {
                isInside = selectionBox!.contains(item.bounds.center);
              }
              
              const doesIntersect = item.intersects(selectionBox!);
              if (isInside || doesIntersect) {
                selectedItems.push(item);
              }
            }
          } else if (item.children) {
            item.children.forEach(checkItem);
          }
        };

        paperProject.activeLayer.children.forEach(checkItem);
        console.log("[lasso] checked", checkedCount, "items, selected", selectedItems.length);
        if (checkedCount > 0) {
          const sample = paperProject.activeLayer.getItems({ match: (i: paper.Item) => i instanceof paper.Path })[0] as paper.Path | undefined;
          if (sample) {
            const seg0 = sample.segments[0]?.point;
            console.log("[lasso] sample path seg[0] raw:", seg0, "localToGlobal:", seg0 ? sample.localToGlobal(seg0) : null, "bounds.center:", sample.bounds.center, "globalMatrix:", sample.globalMatrix.toString());
          }
        }

        paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
           if (item instanceof paper.Path || item instanceof paper.Shape || item instanceof paper.PointText) {
             item.selected = false;
           }
        });
        
        selectedItems.forEach(item => {
          item.selected = true;
        });

        selectionBox.remove();
        selectionBox = null;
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

      // Color each item directly in-place — no re-parenting into groups
      for (const item of sideAItems) {
        item.strokeColor = new paper.Color("blue");
        splitSideA.push(item);
      }
      for (const item of sideBItems) {
        item.strokeColor = new paper.Color("green");
        splitSideB.push(item);
      }

      // Debug text
      const debugText = new paper.PointText(p1);
      debugText.content = `A: ${sideAItems.length} | B: ${sideBItems.length}`;
      debugText.fillColor = new paper.Color("red");
      debugText.fontSize = 24 / paper.view.zoom;

      // Switch to spread tool
      actions.setTool("spread");
    };
  }


  let pivotPoint: paper.Path.Circle | null = null;
  let spreadPoint: paper.Path.Circle | null = null;

  function setupSpreadTool(tool: paper.Tool) {
    tool.onMouseDown = (event: paper.ToolEvent) => {
      console.log("[spread] click", { splitSideBLen: splitSideB.length, slashLine: !!slashLine, spreadStep: alterState.spreadStep, point: event.point });
      if (splitSideB.length === 0) { console.log("[spread] bail: no splitSideB"); return; }
      if (!slashLine) { console.log("[spread] bail: no slashLine"); return; }

      const nearestPoint = slashLine.getNearestPoint(event.point);
      console.log("[spread] nearestPoint", nearestPoint);
      if (!nearestPoint) { console.log("[spread] bail: nearestPoint null"); return; }

      if (alterState.spreadStep === "none" || alterState.spreadStep === "spread") {
        console.log("[spread] setting pivot at", nearestPoint);
        if (pivotPoint) pivotPoint.remove();
        if (spreadPoint) { spreadPoint.remove(); spreadPoint = null; }
        pivotPoint = new paper.Path.Circle({
          center: nearestPoint,
          radius: 6 / paper.view.zoom,
          fillColor: new paper.Color("orange"),
          strokeColor: new paper.Color("white"),
          strokeWidth: 1.5 / paper.view.zoom,
        });
        alterState.spreadStep = "pivot";
        refreshToolbar();
      } else if (alterState.spreadStep === "pivot") {
        console.log("[spread] setting spread point at", nearestPoint);
        if (spreadPoint) spreadPoint.remove();
        spreadPoint = new paper.Path.Circle({
          center: nearestPoint,
          radius: 6 / paper.view.zoom,
          fillColor: new paper.Color("dodgerblue"),
          strokeColor: new paper.Color("white"),
          strokeWidth: 1.5 / paper.view.zoom,
        });
        alterState.spreadStep = "spread";
        refreshToolbar();
      }
    };
  }

  return container;
}
