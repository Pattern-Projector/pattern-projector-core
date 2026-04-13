import { describe, it, expect, beforeEach } from "vitest";
import { saveFileToIDB, getAllRecentFiles } from "./storage";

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
});
