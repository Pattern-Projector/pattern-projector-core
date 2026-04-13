import { test, expect } from "@playwright/test";

test.describe("Load View Integration", () => {
  test("should show action buttons after a PDF is uploaded", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Mock the file upload
    // Playwright handles the heavy lifting of injecting a file into your input
    await page.setInputFiles("#file-input", {
      name: "my-quilt-pattern.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("this is a fake pdf content"),
    });

    // 2. Verify the UI updated to show the "Selected" section
    const actionHeader = page.locator("h3");
    await expect(actionHeader).toContainText("my-quilt-pattern.pdf");

    // 3. Verify the correct buttons for a PDF appear
    const prepButton = page.locator("#go-prep");
    await expect(prepButton).toBeVisible();
    await expect(prepButton).toContainText("Edit/Prep PDF");

    // 4. Visual Snapshot - This locks in your "Active Project" design
    await expect(page).toHaveScreenshot("after-upload-actions.png");
  });
});
