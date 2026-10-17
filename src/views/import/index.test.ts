import { describe, it, expect, vi, beforeEach } from "vitest";
import { getWizardSteps } from "./wizard-steps";
import { createPathList } from "./toolbar";
import { computeConnectedPathGroups } from "./path-connectivity";

describe("Import Wizard Steps & Path Deletion", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  describe("getWizardSteps", () => {
    it("should include Paths step after Styles for SVG and PDF modes", () => {
      expect(getWizardSteps("svg", false)).toEqual(["Output", "Layout", "Styles", "Paths"]);
      expect(getWizardSteps("svg", true)).toEqual(["Output", "Layout", "Layers", "Styles", "Paths"]);
      expect(getWizardSteps("pdf", false)).toEqual(["Output", "Styles", "Paths"]);
      expect(getWizardSteps("pdf", true)).toEqual(["Output", "Layers", "Styles", "Paths"]);
      expect(getWizardSteps("svg", false, true)).toEqual(["Output", "Calibrate"]);
    });
  });

  describe("createPathList", () => {
    it("should render controls and trigger single/batch delete, clear selection, undo, and restore all", () => {
      let selectedCount = 0;
      let deletedCount = 0;
      let undoAvailable = false;
      let mergeConnected = true;

      const onDeleteSelected = vi.fn(() => {
        deletedCount += selectedCount;
        selectedCount = 0;
        undoAvailable = true;
      });
      const onClearSelection = vi.fn(() => {
        selectedCount = 0;
      });
      const onUndo = vi.fn(() => {
        deletedCount = 0;
        undoAvailable = false;
      });
      const onRestoreAll = vi.fn(() => {
        deletedCount = 0;
        undoAvailable = false;
      });

      const pathList = createPathList({
        getSelectedCount: () => selectedCount,
        getDeletedCount: () => deletedCount,
        canUndo: () => undoAvailable,
        getMergeConnected: () => mergeConnected,
        onToggleMergeConnected: () => {
          mergeConnected = !mergeConnected;
          pathList.update();
        },
        onDeleteSelected,
        onClearSelection,
        onUndo,
        onRestoreAll,
      });

      const deleteBtn = () => pathList.container.querySelector('button[title="Delete Selected"]') as HTMLButtonElement;
      const undoBtn = () => pathList.container.querySelector('button[title="Undo"]') as HTMLButtonElement;
      const restoreBtn = () => pathList.container.querySelector('button[title="Restore All"]') as HTMLButtonElement;

      expect(deleteBtn().disabled).toBe(true);
      expect(undoBtn().disabled).toBe(true);
      expect(restoreBtn().disabled).toBe(true);

      // Select 3 paths
      selectedCount = 3;
      pathList.update();
      expect(deleteBtn().disabled).toBe(false);
      expect(deleteBtn().textContent).toBe("Delete Selected (3)");
      expect(pathList.container.querySelector('button[title="Clear Selection"]')).toBeTruthy();

      // Batch delete
      deleteBtn().click();
      pathList.update();
      expect(onDeleteSelected).toHaveBeenCalledTimes(1);
      expect(deleteBtn().disabled).toBe(true);
      expect(undoBtn().disabled).toBe(false);
      expect(restoreBtn().disabled).toBe(false);
      expect(pathList.list.textContent).toContain("(3 deleted)");

      // Undo
      undoBtn().click();
      pathList.update();
      expect(onUndo).toHaveBeenCalledTimes(1);
      expect(undoBtn().disabled).toBe(true);
      expect(restoreBtn().disabled).toBe(true);
    });
  });

  describe("computeConnectedPathGroups", () => {
    it("should connect paths that meet across stitched page boundaries or overlap margins", () => {
      const pageGrid = document.createElement("div");
      pageGrid.innerHTML = `
        <div class="page-item">
          <svg viewBox="0 0 612 792">
            <path data-style-group-id="size_s" data-element-id="p0_e0" d="M 100 300 L 600 300" />
            <path data-style-group-id="size_m" data-element-id="p0_e1" d="M 100 500 L 400 500" />
          </svg>
        </div>
        <div class="page-item">
          <svg viewBox="0 0 612 792">
            <path data-style-group-id="size_s" data-element-id="p1_e0" d="M 12 300 L 450 300" />
            <path data-style-group-id="size_l" data-element-id="p1_e1" d="M 12 300 L 450 300" />
          </svg>
        </div>
      `;

      // With 36pt horizontal overlap: page 1 is at xOffset = 612 - 36 = 576pt.
      // p0_e0 goes from (100, 300) to (600, 300); p1_e0 goes from (576+12=588, 300) to (576+450=1026, 300).
      const groups = computeConnectedPathGroups(pageGrid, {
        pageWidth: 816, // 612pt
        pageHeight: 1056, // 792pt
        currentHorizontalMargin: 36,
        currentVerticalMargin: 0,
        currentLineDirection: "column",
        currentLineCount: 2,
        currentVerticalAlignment: "top",
      });

      expect(groups.get("p0_e0")?.sort()).toEqual(["p0_e0", "p1_e0"]);
      expect(groups.get("p1_e0")?.sort()).toEqual(["p0_e0", "p1_e0"]);
      // Different style or non-connecting paths stay separate
      expect(groups.get("p0_e1")).toEqual(["p0_e1"]);
      expect(groups.get("p1_e1")).toEqual(["p1_e1"]);
    });
  });
});

