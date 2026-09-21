import { test, expect } from "@playwright/test";

test.describe("Show Button Labels Mode", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("show-button-labels", "true");
      window.localStorage.setItem("project-settings", JSON.stringify({
        calibrationMode: "custom_grid",
        width: 12,
        height: 6,
        unit: "in",
        points: [
          { x: 200, y: 200 },
          { x: 1100, y: 100 },
          { x: 1100, y: 600 },
          { x: 100, y: 600 }
        ]
      }));
    });
  });

  test("Load View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/1inch-grid-pattern.pdf");

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf")');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-load-view.png", {
      fullPage: true,
    });
  });

  test("Prep View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/1inch-grid-pattern.pdf");

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector(".view-prep");
    await page.waitForSelector(".page-item");
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-prep-view.png", {
      fullPage: true,
    });

    // Also test with advanced options open
    await page.click("button.toggle-advanced");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-prep-view-advanced.png", {
      fullPage: true,
    });
  });

  test("Arrange View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/layered-pattern.svg");
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
    await page.click('.dropdown-item:has-text("Arrange")');

    await page.waitForSelector(".view-arrange");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-arrange-view.png", {
      fullPage: true,
    });
  });

  test("Alter View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/layered-pattern.svg");
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
    await page.click('.dropdown-item:has-text("Alter")');

    await page.waitForSelector(".alter-container");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-alter-view.png", {
      fullPage: true,
    });
  });

  test("Trace View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/1inch-grid-pattern.pdf");
    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf")');

    await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
    await page.click('.dropdown-item:has-text("Trace")');

    await page.waitForSelector(".view-trace");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-trace-view.png", {
      fullPage: true,
    });
  });

  test("Project Calibration View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/layered-pattern.svg");
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector(".view-project");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-project-calibration.png", {
      fullPage: true,
    });
  });

  test("Project Projection View with button labels", async ({ page }) => {
    await page.goto("/");
    await page.waitForSelector(".open-card");

    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.click(".open-card");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles("tests/fixtures/layered-pattern.svg");
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector(".view-project");
    await page.waitForSelector(".pattern-layer svg.pattern-page", { state: "attached" });
    await page.click('button:has-text("Project")');
    await expect(page.locator(".pattern-layer").first()).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForSelector(".pattern-layer svg");
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot("button-labels-project-view.png", {
      fullPage: true,
    });
  });
});
