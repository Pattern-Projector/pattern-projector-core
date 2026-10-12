import { describe, it, expect, beforeEach } from 'vitest';
import * as Engine from './engine';
import * as AlterEngine from './alter-engine';

describe('Edit Engine (Paper.js version)', () => {
  beforeEach(() => {
    Object.assign(Engine.settings, JSON.parse(JSON.stringify(Engine.defaultSettings)));
  });

  it('should initialize with default settings', () => {
    expect(Engine.settings.activeTool).toBe("select");
  });

  it('rotates and flips items around the center of the workspace', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    Engine.settings.fabricDimensions = { width: 10, length: 20, unit: "in" };
    // Workspace center in px: (10 * 96 / 2, 20 * 96 / 2) = (480, 960)
    const center = Engine.getWorkspaceCenter();
    expect(center.x).toBe(480);
    expect(center.y).toBe(960);

    const path = new scope.Path.Circle(new scope.Point(480, 860), 10);
    expect(path.position.x).toBe(480);
    expect(path.position.y).toBe(860);

    // Rotate 90 deg clockwise around center (480, 960)
    // (480, 860) has delta (0, -100). Rotated 90 deg cw -> (100, 0) -> (580, 960)
    Engine.rotate90();
    expect(Math.round(path.position.x)).toBe(580);
    expect(Math.round(path.position.y)).toBe(960);

    // Flip horizontal around center (480, 960)
    // (580, 960) has delta (+100, 0) from 480. Flipped -> 480 - 100 = 380
    Engine.flipHorizontal();
    expect(Math.round(path.position.x)).toBe(380);
    expect(Math.round(path.position.y)).toBe(960);

    // Flip vertical around center (480, 960)
    // (380, 960) y delta is 0 -> remains 960
    Engine.flipVertical();
    expect(Math.round(path.position.x)).toBe(380);
    expect(Math.round(path.position.y)).toBe(960);
  });

  it('groups seam allowance and notches to the path', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const path = new scope.Path.Rectangle(new scope.Rectangle(100, 100, 200, 200));
    expect(path.parent.className).toBe('Layer');

    const saPath = Engine.applySeamAllowanceToPath(path);
    expect(saPath).toBeDefined();
    expect(path.parent.className).toBe('Group');
    expect(saPath!.parent).toBe(path.parent);

    const group = Engine.getOrCreateGroupForPath(path);
    expect(group).toBe(path.parent);
    expect(group.children).toContain(path);
    expect(group.children).toContain(saPath);
  });

  it('only rotates and flips the active group', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    Engine.settings.fabricDimensions = { width: 10, length: 20, unit: "in" };

    const layer1 = new scope.Layer({ name: "Group 1" });
    const item1 = new scope.Path.Circle(new scope.Point(480, 860), 10);

    const layer2 = new scope.Layer({ name: "Group 2" });
    const item2 = new scope.Path.Circle(new scope.Point(200, 200), 10);

    // Make Group 1 active
    Engine.settings.activeLayerName = "Group 1";
    layer1.activate();

    Engine.rotate90();

    // item1 should rotate around workspace center (480, 960) -> (580, 960)
    expect(Math.round(item1.position.x)).toBe(580);
    expect(Math.round(item1.position.y)).toBe(960);

    // item2 in Group 2 should remain unchanged
    expect(Math.round(item2.position.x)).toBe(200);
    expect(Math.round(item2.position.y)).toBe(200);
  });

  it('rotates and flips all selected groups when multiple are checked', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    Engine.settings.fabricDimensions = { width: 10, length: 20, unit: "in" };

    const layer1 = new scope.Layer({ name: "Group 1" });
    const item1 = new scope.Path.Circle(new scope.Point(480, 860), 10);

    const layer2 = new scope.Layer({ name: "Group 2" });
    const item2 = new scope.Path.Circle(new scope.Point(480, 860), 10);

    const layer3 = new scope.Layer({ name: "Group 3" });
    const item3 = new scope.Path.Circle(new scope.Point(200, 200), 10);

    // Select Group 1 and Group 2, but not Group 3
    Engine.settings.activeLayerName = "Group 1";
    Engine.settings.selectedLayerNames = ["Group 1", "Group 2"];

    Engine.rotate90();

    // item1 and item2 should rotate around workspace center (480, 960) -> (580, 960)
    expect(Math.round(item1.position.x)).toBe(580);
    expect(Math.round(item1.position.y)).toBe(960);
    expect(Math.round(item2.position.x)).toBe(580);
    expect(Math.round(item2.position.y)).toBe(960);

    // item3 in Group 3 should remain untouched
    expect(Math.round(item3.position.x)).toBe(200);
    expect(Math.round(item3.position.y)).toBe(200);
  });

  it('moves selected items to a new group', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer1 = new scope.Layer({ name: "Group 1" });
    const item1 = new scope.Path.Circle(new scope.Point(100, 100), 10);
    item1.selected = true;

    Engine.settings.activeLayerName = "Group 1";
    layer1.activate();

    const newLayer = Engine.moveSelectionToGroup("new");
    expect(newLayer).not.toBeNull();
    expect(item1.layer).toBe(newLayer);
    expect(newLayer!.name).toBe("Group 2");
    expect(Engine.settings.activeLayerName).toBe("Group 2");
  });

  it('mirrors the group along a vertical line', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer1 = new scope.Layer({ name: "Group 1" });
    const circle = new scope.Path.Circle(new scope.Point(100, 100), 10);

    Engine.settings.activeLayerName = "Group 1";
    layer1.activate();

    // Mirror along vertical line x = 200 (from (200, 0) to (200, 400))
    const p1 = new scope.Point(200, 0);
    const p2 = new scope.Point(200, 400);

    const success = Engine.mirrorGroupAlongLine(p1, p2, layer1);
    expect(success).toBe(true);

    // Group should now have: united perimeter + center mirror line (or 2 circles + center mirror line if non-touching)
    const realChildren = layer1.children.filter((c: any) => !c.data?.isHelper);
    expect(realChildren.length).toBe(3);
    const mirrored = realChildren[1];
    expect(Math.round(mirrored.position.x)).toBe(300);
    expect(Math.round(mirrored.position.y)).toBe(100);

    const centerLine = realChildren[2];
    expect(centerLine.data.isMirrorLine).toBe(true);
  });

  it('deletes the active seam allowance path', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const path = new scope.Path.Rectangle(new scope.Point(50, 50), new scope.Size(100, 100));
    const saPath = Engine.applySeamAllowanceToPath(path);
    expect(saPath).toBeDefined();
    expect(Engine.activeSeamAllowancePath).toBe(path);
    expect(path.data.seamAllowancePathId).toBe(saPath!.id);

    const deleted = Engine.deleteActiveSeamAllowance();
    expect(deleted).toBe(true);
    expect(Engine.activeSeamAllowancePath).toBeNull();
    expect(path.data.seamAllowancePathId).toBeUndefined();
    expect(scope.project.getItem({ match: (item: any) => item.id === saPath!.id })).toBeNull();
  });

  it('applies seam allowance to a mirrored piece and ignores center line', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer = new scope.Layer({ name: "Group 1" });
    Engine.settings.activeLayerName = "Group 1";
    layer.activate();

    const p = new scope.Path();
    p.add(new scope.Point(100, 100));
    p.add(new scope.Point(200, 100));
    p.add(new scope.Point(200, 300));
    p.add(new scope.Point(100, 300));
    p.closed = true;
    p.strokeColor = new scope.Color('black');
    p.strokeWidth = 1;

    const p1 = new scope.Point(200, 100);
    const p2 = new scope.Point(200, 300);
    const mirrored = Engine.mirrorGroupAlongLine(p1, p2, layer);
    expect(mirrored).toBe(true);

    // After mirror, the active seam allowance target is the united piece
    expect(Engine.activeSeamAllowancePath).not.toBeNull();
    expect(Engine.activeSeamAllowancePath!.data?.isMirrorLine).toBeUndefined();

    // Center line should not accept seam allowance
    const centerLine = layer.children.find((c: any) => c.data?.isCenterLine) as paper.Path;
    expect(centerLine).toBeDefined();
    expect(Engine.applySeamAllowanceToPath(centerLine)).toBeNull();

    // Applying seam allowance to selection or active piece succeeds
    const sa = Engine.applySeamAllowanceToSelection();
    expect(sa).toBe(true);

    const unitedPiece = Engine.activeSeamAllowancePath!;
    expect(unitedPiece.data.seamAllowancePathId).toBeDefined();

    const saPath = scope.project.getItem({ match: (i: any) => i.id === unitedPiece.data.seamAllowancePathId }) as paper.Path;
    expect(saPath).not.toBeNull();
    expect(saPath.closed).toBe(true);
    // Perimeter expands around the united shape: x from (100-48) to (300+48), y from (100-48) to (300+48)
    expect(Math.round(saPath.bounds.x)).toBe(52);
    expect(Math.round(saPath.bounds.width)).toBe(296);
  });

  it('duplicates selected or active items with an offset', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer = new scope.Layer({ name: "Group 1" });
    Engine.settings.activeLayerName = "Group 1";
    layer.activate();

    const p = new scope.Path.Rectangle(new scope.Rectangle(100, 100, 50, 50));
    p.selected = true;

    const duplicated = Engine.duplicateSelection();
    expect(duplicated.length).toBe(1);
    const nonHelpers = layer.children.filter((c: any) => !c.data?.isHelper);
    expect(nonHelpers.length).toBe(2);

    const dup = nonHelpers[1] as paper.Path;
    expect(dup.selected).toBe(true);
    expect(p.selected).toBe(false);
    expect(dup.position.x).toBe(p.position.x + 20);
    expect(dup.position.y).toBe(p.position.y + 20);
  });

  it('supports copy and paste clipboard operations', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer = new scope.Layer({ name: "Group 1" });
    Engine.settings.activeLayerName = "Group 1";
    layer.activate();

    const p = new scope.Path.Circle(new scope.Point(100, 100), 20);
    p.selected = true;

    expect(Engine.copySelection()).toBe(true);

    const pasted = Engine.pasteClipboard();
    expect(pasted.length).toBe(1);
    const nonHelpers = layer.children.filter((c: any) => !c.data?.isHelper);
    expect(nonHelpers.length).toBe(2);
    const clone = nonHelpers[1] as paper.Path;
    expect(clone.position.x).toBe(120);
    expect(clone.position.y).toBe(120);
  });

  it('creates linked mirror and live-syncs edits bidirectionally', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer = new scope.Layer({ name: "Group 1" });
    Engine.settings.activeLayerName = "Group 1";
    layer.activate();

    const p = new scope.Path();
    p.add(new scope.Point(100, 100));
    p.add(new scope.Point(200, 100));
    p.add(new scope.Point(200, 200));
    p.closed = true;
    p.selected = true;

    const partner = Engine.createLinkedMirror(p);
    expect(partner).not.toBeNull();
    const nonHelpers = layer.children.filter((c: any) => !c.data?.isHelper);
    expect(nonHelpers.length).toBe(2);
    expect(p.data.linkedPartnerId).toBe(partner!.id);
    expect(partner!.data.linkedPartnerId).toBe(p.id);

    // Modify a point on the source path and sync
    p.segments[0].point = new scope.Point(80, 100);
    Engine.syncLinkedPaths(p);

    // Partner path should have synced and scaled/flipped horizontally
    expect(partner!.segments.length).toBe(p.segments.length);

    partner!.segments[1].point = new scope.Point(partner!.segments[1].point.x + 10, partner!.segments[1].point.y);
    Engine.syncLinkedPaths(partner!);
    expect(p.segments.length).toBe(partner!.segments.length);
  });

  it('runs bust adjustment alteration workflow', () => {
    const paper = require('paper');
    const scope = new paper.PaperScope();
    scope.setup(new paper.Size(800, 600));
    Engine.setPaperScope(scope);

    const layer = new scope.Layer();
    layer.name = "Front Bodice";
    const path = new scope.Path.Rectangle(new scope.Rectangle(100, 100, 200, 300));
    layer.addChild(path);
    Engine.settings.activeLayerName = layer.name;

    AlterEngine.startBustAdjustment();
    expect(AlterEngine.alterState.mode).toBe("bust_adjustment");
    expect(AlterEngine.alterState.bustStep).toBe("select_type");

    AlterEngine.proceedToWaistCut();
    expect(AlterEngine.alterState.bustStep).toBe("cut_waist");

    // Perform waist cut at y = 250
    AlterEngine.performWaistCut(new scope.Point(50, 250), new scope.Point(350, 250));
    expect(AlterEngine.alterState.waistCutStart).toBeDefined();
    expect(AlterEngine.alterState.upperSectionItems.length).toBeGreaterThan(0);
    expect(AlterEngine.alterState.lowerSectionItems.length).toBeGreaterThan(0);

    // Proceed to template
    AlterEngine.proceedToBustTemplate();
    expect(AlterEngine.alterState.bustStep).toBe("template");
    expect(AlterEngine.alterState.bustTemplate).toBeDefined();

    // Adjust landmark handle
    AlterEngine.updateBustHandle("apex", new scope.Point(180, 200));
    expect(AlterEngine.alterState.bustTemplate?.apex.x).toBe(180);

    // Proceed to adjust
    AlterEngine.proceedToBustAdjust();
    expect(AlterEngine.alterState.bustStep).toBe("adjust");

    const upperPath = AlterEngine.alterState.upperSectionItems[0] as paper.Path;
    const baseFirstPt = upperPath.firstSegment.point.clone();
    const baseWaistWidth = AlterEngine.alterState.cfWaistPoint && AlterEngine.alterState.sideWaistPoint
      ? AlterEngine.alterState.sideWaistPoint.getDistance(AlterEngine.alterState.cfWaistPoint)
      : 0;

    // SBA (remove): waist seam must shorten
    AlterEngine.applyBustAdjust(0.75, "in", "remove", "auto_smooth");
    expect(AlterEngine.alterState.spreadAmount).toBe(0.75);
    expect(AlterEngine.alterState.spreadDirection).toBe("remove");
    // Front edge segment at CF waist must remain stationary
    expect(upperPath.firstSegment.point.x).toBeCloseTo(baseFirstPt.x);
    expect(upperPath.firstSegment.point.y).toBeCloseTo(baseFirstPt.y);
    const sbaWaistWidth = AlterEngine.alterState.bustTemplate!.waistPoint.getDistance(AlterEngine.alterState.cfWaistPoint!);
    const baseTemplateWaistWidth = AlterEngine.alterState.baseBustTemplate!.waistPoint.getDistance(AlterEngine.alterState.cfWaistPoint!);
    expect(sbaWaistWidth).toBeLessThan(baseTemplateWaistWidth);

    // FBA (add): waist seam must lengthen
    AlterEngine.applyBustAdjust(0.75, "in", "add", "auto_smooth");
    expect(AlterEngine.alterState.spreadDirection).toBe("add");
    // Front edge still stationary
    expect(upperPath.firstSegment.point.x).toBeCloseTo(baseFirstPt.x);
    expect(upperPath.firstSegment.point.y).toBeCloseTo(baseFirstPt.y);
    const fbaWaistWidth = AlterEngine.alterState.bustTemplate!.waistPoint.getDistance(AlterEngine.alterState.cfWaistPoint!);
    expect(fbaWaistWidth).toBeGreaterThan(baseTemplateWaistWidth);

    AlterEngine.commitBustAlteration();
    expect(AlterEngine.alterState.mode).toBe("none");
    expect(layer.children.length).toBe(1);
    expect((layer.children[0] as paper.Path).closed).toBe(true);
  });
});
