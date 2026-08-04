import { describe, it, expect, beforeEach } from "vitest";
import paper from "paper";
import { alterState, applyJoinEngine, applySpreadEngine } from "./alter-engine";

describe("alter-engine", () => {
  beforeEach(() => {
    if (!paper.project) {
      paper.setup(new paper.Size(1000, 1000));
    } else {
      paper.project.clear();
    }
  });

  it("applyJoinEngine translates and rotates piece2Items to align joinLine2 with joinLine1", () => {
    // Setup state
    alterState.joinPoints1 = [
      new paper.Path.Circle(new paper.Point(100, 100), 1),
      new paper.Path.Circle(new paper.Point(200, 100), 1)
    ];
    alterState.joinPoints2 = [
      new paper.Path.Circle(new paper.Point(300, 300), 1),
      new paper.Path.Circle(new paper.Point(300, 400), 1)
    ];
    
    const piece2Item = new paper.Path.Circle(new paper.Point(300, 300), 50);
    alterState.piece2Items = [piece2Item];
    
    // Create mock callbacks
    let recenterViewCalled = false;
    let refreshUICalled = false;
    let activateToolCalled = false;
    const recenterView = () => { recenterViewCalled = true; };
    const refreshUI = () => { refreshUICalled = true; };
    const activateTool = () => { activateToolCalled = true; };

    applyJoinEngine(paper.project, recenterView, refreshUI, activateTool);

    // After join, joinLine2 (start: 300, 300, end: 300, 400 - vector (0, 100)) 
    // should be aligned with joinLine1 (start: 100, 100, end: 200, 100 - vector (100, 0))
    // This requires rotating by -90 degrees, and translating from (300, 300) to (100, 100)
    
    // The piece2Item (centered at 300, 300) should now be centered at (100, 100)
    expect(piece2Item.position.x).toBeCloseTo(100);
    expect(piece2Item.position.y).toBeCloseTo(100);
    
    // State should be reset
    expect(alterState.joinPoints1.length).toBe(0);
    expect(alterState.joinPoints2.length).toBe(0);
    expect(alterState.joinStep).toBe("apply");
    
    // Callbacks should be invoked
    expect(recenterViewCalled).toBe(true);
    expect(refreshUICalled).toBe(true);
    expect(activateToolCalled).toBe(true);
  });
});
