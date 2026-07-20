import type paper from "paper";
import { alterState } from "@/views/alter-engine";

export interface ToolDependencies {
  paperCore: any;
  paperProject: paper.Project;
  canvas: HTMLCanvasElement;
  loupeCanvas: HTMLCanvasElement;
  drawLoupe: (offsetX: number, offsetY: number) => void;
  refreshToolbar: () => void;
}

// Global active tool instance
let currentPaperTool: paper.Tool | null = null;
let selectionBox: paper.Path | null = null;
let currentJoinLine: paper.Path.Line | null = null;

export function activateTool(deps: ToolDependencies) {
  if (currentPaperTool) {
    currentPaperTool.remove();
  }
  
  currentPaperTool = new deps.paperCore.Tool();
  
  if (alterState.mode === "slash_spread") {
    deps.canvas.style.cursor = 'crosshair';
    if (alterState.slashSpreadStep === "select") setupSelectTool(currentPaperTool!, deps);
    else if (alterState.slashSpreadStep === "slash") setupSlashTool(currentPaperTool!, deps);
    else if (alterState.slashSpreadStep === "pivot" || alterState.slashSpreadStep === "spread") setupSpreadTool(currentPaperTool!, deps);
  } else if (alterState.mode === "join") {
    deps.canvas.style.cursor = 'crosshair';
    if (alterState.joinStep === "select1" || alterState.joinStep === "select2") setupSelectTool(currentPaperTool!, deps);
    else if (alterState.joinStep === "line1" || alterState.joinStep === "line2") setupJoinTool(currentPaperTool!, deps);
  } else {
    setupPanTool(currentPaperTool!, deps);
  }
}

function setupPanTool(tool: paper.Tool, deps: ToolDependencies) {
  let panStart: paper.Point | null = null;
  tool.onMouseDown = (event: paper.ToolEvent) => {
    panStart = event.point;
    deps.canvas.style.cursor = 'grabbing';
  };
  tool.onMouseDrag = (event: paper.ToolEvent) => {
    if (panStart && deps.paperCore.view) {
      const e = (event as any).event as MouseEvent;
      const delta = new deps.paperCore.Point(e.movementX, e.movementY);
      const projectDelta = delta.divide(deps.paperCore.view.zoom);
      deps.paperCore.view.center = deps.paperCore.view.center.subtract(projectDelta);
    }
  };
  tool.onMouseUp = () => {
    panStart = null;
    deps.canvas.style.cursor = 'grab';
  };
  deps.canvas.style.cursor = 'grab';
}

function setupSelectTool(tool: paper.Tool, deps: ToolDependencies) {
  tool.onMouseDown = (event: paper.ToolEvent) => {
    if (selectionBox) selectionBox.remove();
    selectionBox = new deps.paperCore.Path({
      segments: [event.point],
      strokeColor: new deps.paperCore.Color("#0099ff"),
      dashArray: [4, 4],
      fillColor: new deps.paperCore.Color(0, 0.6, 1, 0.1),
      closed: false
    });
  };

  tool.onMouseDrag = (event: paper.ToolEvent) => {
    if (selectionBox) {
      selectionBox.add(event.point);
    }
  };

  tool.onMouseUp = (event: paper.ToolEvent) => {
    if (selectionBox && deps.paperProject) {
      selectionBox.closed = true;
      selectionBox.simplify(2);
      
      const selectedItems: paper.Item[] = [];
      
      const checkItem = (item: paper.Item) => {
        if (item.className === 'Path' || item.className === 'CompoundPath' || item.className === 'Shape' || item.className === 'PointText') {
          if (item !== selectionBox) {
            let isInside = false;
            let doesIntersect = false;
            
            if (item.className === 'Path' || item.className === 'CompoundPath') {
              const paths = item.className === 'CompoundPath' ? item.children as paper.Path[] : [item as paper.Path];
              for (const p of paths) {
                if (p.segments) {
                  for (const segment of p.segments) {
                    const projectPoint = p.localToGlobal(segment.point);
                    if (selectionBox!.contains(projectPoint)) {
                      isInside = true;
                      break;
                    }
                  }
                }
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

      deps.paperProject.activeLayer.children.forEach(checkItem);

      deps.paperProject.activeLayer.getItems({ class: deps.paperCore.Item }).forEach(item => {
         if (item.className === 'Path' || item.className === 'CompoundPath' || item.className === 'Shape' || item.className === 'PointText') {
           item.selected = false;
         }
      });
      
      selectedItems.forEach(item => {
        item.selected = true;
      });

      selectionBox.remove();
      selectionBox = null;
      
      deps.paperCore.view.update();
    }
  };
}

function getSelectedItems(paperProject: paper.Project): paper.Item[] {
  return paperProject ? paperProject.activeLayer.getItems({ match: (item: paper.Item) => item.selected && item.className !== 'Layer' }) : [];
}

function setupSlashTool(tool: paper.Tool, deps: ToolDependencies) {
  tool.onMouseDown = (event: paper.ToolEvent) => {
    if (alterState.slashLine) alterState.slashLine.remove();
    const line = new deps.paperCore.Path.Line(event.point, event.point);
    line.strokeColor = new deps.paperCore.Color("red");
    line.strokeWidth = 2 / deps.paperCore.view.zoom;
    line.selected = false;
    alterState.slashLine = line;
  };
  
  tool.onMouseDrag = (event: paper.ToolEvent) => {
    if (alterState.slashLine) {
      alterState.slashLine.lastSegment.point = event.point;
    }
  };

  tool.onMouseUp = (event: paper.ToolEvent) => {
    if (!alterState.slashLine || !deps.paperProject) return;
    
    let targetItems = getSelectedItems(deps.paperProject);
    if (targetItems.length === 0) {
      targetItems = deps.paperProject.activeLayer.getItems({ 
        match: (item: paper.Item) => item.visible && item !== alterState.slashLine && item.className !== 'Layer' && (item.className === 'Path' || item.className === 'Shape' || item.className === 'PointText' || item.className === 'Raster') 
      });
    }
    
    if (targetItems.length === 0) {
      alterState.slashLine.remove();
      alterState.slashLine = null;
      return;
    }

    targetItems = targetItems.map(item => {
      if (item.className === 'Shape') {
        return (item as paper.Shape).toPath(true);
      }
      return item;
    });

    const p1 = alterState.slashLine.firstSegment.point;
    const p2 = alterState.slashLine.lastSegment.point;
    const lineVector = p2.subtract(p1);
    const extendedSlash = new deps.paperCore.Path.Line(
      p1.subtract(lineVector.normalize(10000)),
      p2.add(lineVector.normalize(10000))
    );

    const getSide = (globalPoint: paper.Point): number => {
      const v1 = p2.subtract(p1);
      const v2 = globalPoint.subtract(p1);
      return v1.x * v2.y - v1.y * v2.x;
    };

    const sideAItems: paper.Item[] = [];
    const sideBItems: paper.Item[] = [];
    const newPaths: paper.Path[] = [];

    const processPath = (path: paper.Path) => {
      const intersections = path.getIntersections(extendedSlash);

      if (intersections.length === 0) {
        if (getSide(path.bounds.center) >= 0) {
          sideAItems.push(path);
        } else {
          sideBItems.push(path);
        }
        return;
      }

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

    for (const item of targetItems) {
      if (item.className === 'Path') {
        processPath(item as paper.Path);
      } else {
        if (getSide(item.bounds.center) >= 0) {
          sideAItems.push(item);
        } else {
          sideBItems.push(item);
        }
      }
    }

    extendedSlash.remove();

    alterState.splitSideA = [];
    alterState.splitSideB = [];

    for (const item of sideAItems) {
      if (!('originalStrokeColor' in item.data)) item.data.originalStrokeColor = item.strokeColor;
      if (item.className === 'Path' || item.className === 'Shape') {
        item.strokeColor = new deps.paperCore.Color("blue");
      }
      alterState.splitSideA.push(item);
    }
    for (const item of sideBItems) {
      if (!('originalStrokeColor' in item.data)) item.data.originalStrokeColor = item.strokeColor;
      if (item.className === 'Path' || item.className === 'Shape') {
        item.strokeColor = new deps.paperCore.Color("green");
      }
      alterState.splitSideB.push(item);
    }

    alterState.slashSpreadStep = "pivot";
    deps.refreshToolbar();
    activateTool(deps);
  };
}

function setupSpreadTool(tool: paper.Tool, deps: ToolDependencies) {
  tool.onMouseDown = (event: paper.ToolEvent) => {
    if (alterState.splitSideB.length === 0 || !alterState.slashLine) return;

    const nearestPoint = alterState.slashLine.getNearestPoint(event.point);
    if (!nearestPoint) return;

    if (alterState.slashSpreadStep === "pivot") {
      if (alterState.pivotPoint) alterState.pivotPoint.remove();
      if (alterState.spreadPoint) { alterState.spreadPoint.remove(); alterState.spreadPoint = null; }
      alterState.pivotPoint = new deps.paperCore.Path.Circle({
        center: nearestPoint,
        radius: 6 / deps.paperCore.view.zoom,
        fillColor: new deps.paperCore.Color("orange"),
        strokeColor: new deps.paperCore.Color("white"),
        strokeWidth: 1.5 / deps.paperCore.view.zoom,
      });
      alterState.slashSpreadStep = "spread";
      deps.refreshToolbar();
    } else if (alterState.slashSpreadStep === "spread") {
      if (alterState.spreadPoint) alterState.spreadPoint.remove();
      alterState.spreadPoint = new deps.paperCore.Path.Circle({
        center: nearestPoint,
        radius: 6 / deps.paperCore.view.zoom,
        fillColor: new deps.paperCore.Color("dodgerblue"),
        strokeColor: new deps.paperCore.Color("white"),
        strokeWidth: 1.5 / deps.paperCore.view.zoom,
      });
      alterState.slashSpreadStep = "apply";
      deps.refreshToolbar();
      activateTool(deps);
    }
  };
}

function setupJoinTool(tool: paper.Tool, deps: ToolDependencies) {
  deps.loupeCanvas.style.display = "block";

  tool.onMouseMove = (event: paper.ToolEvent) => {
    const e = (event as any).event as MouseEvent;
    deps.loupeCanvas.style.left = `${e.offsetX - 100}px`;
    deps.loupeCanvas.style.top = `${e.offsetY - 220}px`;
    deps.drawLoupe(e.offsetX, e.offsetY);
  };

  tool.onMouseDown = (event: paper.ToolEvent) => {
    if (currentJoinLine) currentJoinLine.remove();
    const line = new deps.paperCore.Path.Line(event.point, event.point);
    line.strokeColor = new deps.paperCore.Color(alterState.joinStep === "line1" ? "magenta" : "cyan");
    line.strokeWidth = 2 / deps.paperCore.view.zoom;
    currentJoinLine = line;
    
    const e = (event as any).event as MouseEvent;
    deps.drawLoupe(e.offsetX, e.offsetY);
  };
  
  tool.onMouseDrag = (event: paper.ToolEvent) => {
    if (currentJoinLine) {
      let snapPoint = event.point;
      if (event.modifiers.shift) {
        const p1 = currentJoinLine.firstSegment.point;
        const dx = Math.abs(event.point.x - p1.x);
        const dy = Math.abs(event.point.y - p1.y);
        if (dx > dy) {
          snapPoint = new deps.paperCore.Point(event.point.x, p1.y);
        } else {
          snapPoint = new deps.paperCore.Point(p1.x, event.point.y);
        }
      }
      currentJoinLine.lastSegment.point = snapPoint;
    }
    const e = (event as any).event as MouseEvent;
    deps.loupeCanvas.style.left = `${e.offsetX - 100}px`;
    deps.loupeCanvas.style.top = `${e.offsetY - 220}px`;
    deps.drawLoupe(e.offsetX, e.offsetY);
  };

  tool.onMouseUp = (event: paper.ToolEvent) => {
    if (!currentJoinLine) return;
    
    if (currentJoinLine.length < 5 / deps.paperCore.view.zoom) {
      currentJoinLine.remove();
      currentJoinLine = null;
      return;
    }

    if (alterState.joinStep === "line1") {
      alterState.joinLine1 = currentJoinLine;
      alterState.joinStep = "line2";
    } else if (alterState.joinStep === "line2") {
      alterState.joinLine2 = currentJoinLine;
      alterState.joinStep = "apply";
      deps.loupeCanvas.style.display = "none";
    }
    currentJoinLine = null;
    
    deps.refreshToolbar();
    activateTool(deps);
  };
}
