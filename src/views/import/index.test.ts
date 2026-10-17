import { describe, it, expect, vi, beforeEach } from "vitest";
import { getWizardSteps } from "./wizard-steps";
import { createPathList } from "./toolbar";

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
});
