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

    await page.setInputFiles("#header-file-input", {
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
    // We mask the 'recently viewed' section because it's dynamic (dates/order)
    // which prevents the 3% pixel mismatch you are seeing.
    await expect(page).toHaveScreenshot("after-upload-actions.png", {
      mask: [page.locator(".recent-projects")],
    });
  });

  test("should toggle the drag overlay when a file is dragged over", async ({
    page,
  }) => {
    await page.goto("/");

    const overlay = page.locator(".drop-overlay");
    await expect(overlay).toHaveCSS("opacity", "0");

    // Simulate drag enter
    await page.dispatchEvent(".view-load", "dragenter");
    await expect(overlay).toHaveCSS("opacity", "1");

    // Simulate drag leave
    await page.dispatchEvent(".drop-overlay", "dragleave");
    await expect(overlay).toHaveCSS("opacity", "0");
  });

  test("should navigate to prep view and return via back button", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Upload a minimal PDF to make the Prep button appear
    const minimalPdf = Buffer.from(
      "%PDF-1.1\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >> endobj\n4 0 obj << /Length 1 >> stream\n endstream\nendobj\nxref\n0 5\n0000000000 65535 f\ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n190\n%%EOF",
    );
    await page.setInputFiles("#header-file-input", {
      name: "test.pdf",
      mimeType: "application/pdf",
      buffer: minimalPdf,
    });

    // 2. Click the UI button to transition to 'prep' view
    const prepButton = page.locator("#go-prep");
    await expect(prepButton).toBeVisible();
    await prepButton.click();

    // 3. Verify navigation worked
    await expect(page.locator("h1")).toContainText("Prep View");

    // 4. Test the browser's back button
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Recently Viewed" }),
    ).toBeVisible();
  });
});
