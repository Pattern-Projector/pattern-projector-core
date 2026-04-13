import { describe, it, expect, beforeEach } from "vitest";
import { saveFileToIDB, getAllRecentFiles } from "@/lib/storage";

describe("Storage Logic", () => {
  it("should save a file and retrieve it from the recent list", async () => {
    const mockFile = new File(["dummy content"], "test-pattern.pdf", {
      type: "application/pdf",
    });

    // 1. Save it
    const saved = await saveFileToIDB(mockFile);
    expect(saved.name).toBe("test-pattern.pdf");

    // 2. Check if it's in the list
    const recents = await getAllRecentFiles();
    expect(recents.length).toBeGreaterThan(0);
    expect(recents[0].name).toBe("test-pattern.pdf");
  });

  it("should prevent duplicate files in the list by updating existing entries", async () => {
    const fileName = "unique-pattern.pdf";
    const file1 = new File(["content 1"], fileName, {
      type: "application/pdf",
    });
    const file2 = new File(["content 2"], fileName, {
      type: "application/pdf",
    });

    await saveFileToIDB(file1);
    const initialList = await getAllRecentFiles();

    await saveFileToIDB(file2);
    const updatedList = await getAllRecentFiles();

    expect(updatedList.length).toBe(initialList.length);
    expect(updatedList[0].name).toBe(fileName);
  });
});
