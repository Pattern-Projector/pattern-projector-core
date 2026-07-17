import "./alter.css";
import { state } from "@/state";
import { el } from "@/lib/dom";
import { renderAlterToolbar, AlterState, AlterActions, SpreadStep, SpreadUnit, SpreadDirection } from "@/views/alter-toolbar";

// Shared view state
const alterState: AlterState = {
  activeTool: "select",
  spreadStep: "none",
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
        if (item.children && item.className !== 'CompoundPath') {
          item.children.forEach(hideUnselected);
        } else {
          // It's a leaf node (Path, CompoundPath, Raster, PointText, etc)
          if (!item.selected) {
            item.visible = false;
          }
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

      refreshToolbar();
    },
    exportSvg: () => {
      if (!paperProject) return;
      // Restore original stroke colours and remove slash/pivot/spread markers
      for (const item of splitSideA) {
        if (item.data.originalStrokeColor) {
          item.strokeColor = item.data.originalStrokeColor;
        } else {
          item.strokeColor = new paper.Color("black");
        }
      }
      for (const item of splitSideB) {
        if (item.data.originalStrokeColor) {
          item.strokeColor = item.data.originalStrokeColor;
        } else {
          item.strokeColor = new paper.Color("black");
        }
      }
      if (slashLine) { slashLine.remove(); slashLine = null; }
      if (pivotPoint) { pivotPoint.remove(); pivotPoint = null; }
      if (spreadPoint) { spreadPoint.remove(); spreadPoint = null; }
      
      // Remove any debug PointText and Rasters (which we explicitly don't want exported)
      paperProject.activeLayer.getItems({ class: paper.PointText }).forEach(t => t.remove());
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
      
      // Save original stroke widths and colors, and make lines black/thick for export
      const oldStyles = new Map<paper.Item, { width: number, color: paper.Color | null }>();
      paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
        if (item instanceof paper.Path || item instanceof paper.CompoundPath) {
          oldStyles.set(item, { width: item.strokeWidth, color: item.strokeColor });
          item.strokeWidth = 2; // Make it thick for export
          item.strokeColor = new paper.Color("black"); // Explicitly set black stroke for browsers
        }
      });
      
      // Export using built-in Paper.js bounds fitting which perfectly calculates viewBox from 0,0
      let finalSvg = paperProject.exportSVG({ asString: true, bounds: 'content' }) as string;
      
      // Restore stroke widths and colors in the live project
      oldStyles.forEach((style, item) => {
        item.strokeWidth = style.width;
        item.strokeColor = style.color;
      });
      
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
      actions.setTool("spread");
    };
  }


  let pivotPoint: paper.Path.Circle | null = null;
  let spreadPoint: paper.Path.Circle | null = null;

  function setupSpreadTool(tool: paper.Tool) {
    tool.onMouseDown = (event: paper.ToolEvent) => {
      if (splitSideB.length === 0 || !slashLine) return;

      const nearestPoint = slashLine.getNearestPoint(event.point);
      if (!nearestPoint) return;

      if (alterState.spreadStep === "none" || alterState.spreadStep === "spread") {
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
