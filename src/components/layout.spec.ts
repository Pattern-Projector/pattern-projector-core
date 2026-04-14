import { test, expect } from "@playwright/test";

test.describe("Global Layout", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("header should be visible and contain branding", async ({ page }) => {
    const header = page.locator(".app-header");
    await expect(header).toBeVisible();
    await expect(header).toContainText("Pattern Projector");

    // Ensure the critical file input exists
    await expect(page.locator("#header-file-input")).toBeAttached();
  });

  test("footer should contain AGPL source link and social links", async ({
    page,
  }) => {
    const footer = page.locator(".app-footer");
    await expect(footer).toBeVisible();

    // AGPL Compliance check
    const githubLink = page.locator('a[title*="GitHub"]');
    await expect(githubLink).toHaveAttribute(
      "href",
      "https://github.com/Pattern-Projector/pattern-projector-core",
    );

    // Check for social/contact links
    await expect(page.locator('a[title*="Facebook"]')).toBeVisible();
    await expect(page.locator('a[title*="Instagram"]')).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toBeVisible();
  });

  test("footer should be hidden when navigating away from load view", async ({
    page,
  }) => {
    // Initially on load view
    await expect(page.locator(".app-footer")).toBeVisible();

    // We can't fully navigate yet as prep view is a placeholder,
    // but we can check the logic once the prep view is implemented.
  });
});
