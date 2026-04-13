import { test, expect } from "@playwright/test";

test.describe("Load View Integration", () => {
  test("should show action buttons after a PDF is uploaded", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Mock the file upload
    // We use a minimal valid PDF with a visible rectangle (0 0 50 50 re f)
    const minimalPdf = Buffer.from(
      "%PDF-1.1\n" +
        "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
        "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
        "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >> endobj\n" +
        "4 0 obj << /Length 11 >> stream\n" +
        "0 0 50 50 re f\n" +
        "endstream\n" +
        "endobj\n" +
        "xref\n" +
        "0 5\n" +
        "0000000000 65535 f\n" +
        "0000000010 00000 n\n" +
        "0000000059 00000 n\n" +
        "0000000116 00000 n\n" +
        "0000000212 00000 n\n" +
        "trailer << /Size 5 /Root 1 0 R >>\n" +
        "startxref\n" +
        "273\n" +
        "%%EOF",
    );

    await page.setInputFiles("#file-input", {
      name: "my-quilt-pattern.pdf",
      mimeType: "application/pdf",
      buffer: minimalPdf,
    });

    // 2. Verify the UI updated to show the "Selected" section
    const actionHeader = page.locator("h3");
    await expect(actionHeader).toContainText("my-quilt-pattern.pdf");

    // 3. Verify the correct buttons for a PDF appear
    const prepButton = page.locator("#go-prep");
    await expect(prepButton).toBeVisible();
    await expect(prepButton).toContainText("Edit/Prep PDF");

    // 4. Verify thumbnail is generated
    // We specifically wait for an <svg> to be injected by the worker
    const thumbnailSvg = page.locator("#current-thumbnail svg");
    await expect(thumbnailSvg).toBeVisible({ timeout: 10000 });

    // 5. Visual Snapshot - This locks in your "Active Project" design
    await expect(page).toHaveScreenshot("after-upload-actions.png");
  });
});
