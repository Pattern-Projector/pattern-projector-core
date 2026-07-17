import "./alter.css";
import { state } from "@/state";
import { el } from "@/lib/dom";
import { renderAlterToolbar, AlterState, AlterActions } from "@/views/alter-toolbar";

// Shared view state
const alterState: AlterState = {
  activeTool: "select",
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
      refreshToolbar();
      // Setup paper.js tool behavior here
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
      state.view = "load"; // Or maybe "prep"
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
      const regex = /data-style-group-id="([^"]+)"\]\s*\{\s*display:\s*none/gi;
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
        // Optionally simplify the path to reduce segment count for intersection math
        selectionBox.simplify(2);
        
        const selectedItems: paper.Item[] = [];
        
        const checkItem = (item: paper.Item) => {
          if (item instanceof paper.Path || item instanceof paper.Shape || item instanceof paper.PointText) {
            if (item !== selectionBox) {
              let isInside = false;
              
              if (item instanceof paper.Path) {
                // If any segment point is inside the lasso, consider it selected
                for (const segment of item.segments) {
                  if (selectionBox!.contains(segment.point)) {
                    isInside = true;
                    break;
                  }
                }
              } else {
                // For text or shapes, just check if the center is inside
                isInside = selectionBox!.contains(item.bounds.center);
              }
              
              if (isInside || item.intersects(selectionBox!)) {
                selectedItems.push(item);
              }
            }
          } else if (item.children) {
            item.children.forEach(checkItem);
          }
        };

        paperProject.activeLayer.children.forEach(checkItem);

        // Highlight selected items
        paperProject.activeLayer.getItems({ class: paper.Item }).forEach(item => {
           // We only care about leaf nodes for selection highlight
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
  let splitGroupA: paper.Group | null = null;
  let splitGroupB: paper.Group | null = null;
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
      
      const selectedItems = getSelectedItems();
      if (selectedItems.length === 0) {
        slashLine.remove();
        slashLine = null;
        return;
      }

      // Group them temporarily if not already grouped
      if (selectedPieceGroup) selectedPieceGroup.remove();
      selectedPieceGroup = new paper.Group(selectedItems);

      // Create an infinite line for intersection math
      const p1 = slashLine.firstSegment.point;
      const p2 = slashLine.lastSegment.point;
      const lineVector = p2.subtract(p1);
      
      // Extend the slash line far beyond bounds to ensure it cuts everything
      const extendedSlash = new paper.Path.Line(
        p1.subtract(lineVector.normalize(10000)),
        p2.add(lineVector.normalize(10000))
      );

      const sideAItems: paper.Item[] = [];
      const sideBItems: paper.Item[] = [];

      // Recursive function to split paths
      const processItem = (item: paper.Item) => {
        if (item instanceof paper.Path) {
          const intersections = item.getIntersections(extendedSlash);
          
          if (intersections.length > 0) {
            // Sort intersections from start to end of path
            intersections.sort((a, b) => a.offset - b.offset);
            
            let currentPath = item;
            // Iterate backwards to not mess up offsets
            for (let i = intersections.length - 1; i >= 0; i--) {
               const splitResult = currentPath.splitAt(intersections[i].offset);
               if (splitResult) {
                 // splitResult is the newly created path from offset to end
                 currentPath = splitResult.previousSibling as paper.Path; // The original path is now from 0 to offset
               }
            }
          }
        } else if (item.children) {
           // We have to use a copy of children array because splitting modifies it
           const children = [...item.children];
           children.forEach(processItem);
        }
      };

      // 1. Split all paths
      processItem(selectedPieceGroup);

      // 2. Classify all resulting paths into Side A or B
      const classifyItem = (item: paper.Item) => {
        if (item instanceof paper.Path || item instanceof paper.Shape) {
          // Check which side of the line the center of the bounding box is on
          const center = item.bounds.center;
          // Cross product to determine side
          const v1 = p2.subtract(p1);
          const v2 = center.subtract(p1);
          const cross = v1.x * v2.y - v1.y * v2.x;
          
          if (cross > 0) {
            sideAItems.push(item);
          } else {
            sideBItems.push(item);
          }
        } else if (item.children) {
          item.children.forEach(classifyItem);
        }
      };

      classifyItem(selectedPieceGroup);

      // 3. Create groups for each side
      if (splitGroupA) splitGroupA.remove();
      if (splitGroupB) splitGroupB.remove();
      
      splitGroupA = new paper.Group(sideAItems);
      splitGroupB = new paper.Group(sideBItems);
      
      // Color them slightly differently so the user sees the split
      splitGroupA.strokeColor = new paper.Color("blue");
      splitGroupB.strokeColor = new paper.Color("green");

      extendedSlash.remove();
      
      // Automatically switch to spread tool
      actions.setTool("spread");
    };
  }

  function setupSpreadTool(tool: paper.Tool) {
     let pivotPoint: paper.Path.Circle | null = null;
     let isDragging = false;
     let startVector: paper.Point | null = null;
     let startRotation = 0;

     tool.onMouseDown = (event: paper.ToolEvent) => {
        // If we don't have a split yet, or no slash line, do nothing
        if (!splitGroupB || !slashLine) return;

        // Check if user clicked near the slash line to set/move the pivot
        const hitResult = slashLine.hitTest(event.point, { tolerance: 10 / paper.view.zoom, segments: true, stroke: true });
        
        if (hitResult) {
           // User clicked on the line, set pivot
           if (pivotPoint) pivotPoint.remove();
           pivotPoint = new paper.Path.Circle({
             center: hitResult.point,
             radius: 5 / paper.view.zoom,
             fillColor: "red"
           });
           return;
        }

        // If we have a pivot, and user clicked elsewhere, start spreading (rotating) Side B
        if (pivotPoint) {
           isDragging = true;
           startVector = event.point.subtract(pivotPoint.position);
           startRotation = splitGroupB.rotation;
        }
     };

     tool.onMouseDrag = (event: paper.ToolEvent) => {
        if (isDragging && pivotPoint && startVector && splitGroupB) {
           const currentVector = event.point.subtract(pivotPoint.position);
           const angleDiff = currentVector.angle - startVector.angle;
           
           // Rotate Side B around the pivot point
           // Paper.js rotation is absolute, so we reset to 0, then apply new rotation
           splitGroupB.rotation = 0;
           splitGroupB.rotate(startRotation + angleDiff, pivotPoint.position);
        }
     };

     tool.onMouseUp = (event: paper.ToolEvent) => {
        if (isDragging && splitGroupB) {
           isDragging = false;
           startRotation = splitGroupB.rotation;
        }
     };
  }

  return container;
}
