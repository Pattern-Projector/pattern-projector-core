import { test, expect } from '@playwright/test';

test.describe('Arrange View', () => {
  test('should render the default arrange view and toolbar correctly', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go to Arrange view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Arrange")');

    await page.waitForSelector('.view-arrange');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('arrange-view-default.png', {
      fullPage: true,
    });
  });

  test('snapshot of arrange view in mobile layout size', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator('.dropdown-trigger').first().click();
    await page.click('.dropdown-item:has-text("Arrange")');

    await page.waitForSelector('.view-arrange');
    await page.waitForTimeout(500);

    await page.addStyleTag({ content: 'body, html, #app { max-width: 375px !important; overflow-x: hidden !important; }' });

    await expect(page).toHaveScreenshot('arrange-view-mobile.png', {
      fullPage: true,
    });
  });

  test('should push toolbar down in arrange view on viewports <= 600px without overlapping', async ({ page }) => {
    await page.setViewportSize({ width: 550, height: 700 });
    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator('.dropdown-trigger').first().click();
    await page.click('.dropdown-item:has-text("Arrange")');
    await page.waitForSelector('.view-arrange');

    const leftBox = await page.locator('.header-left').boundingBox();
    const rightBox = await page.locator('.header-right').boundingBox();
    const toolbarBox = await page.locator('.header-toolbar-container').boundingBox();

    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    expect(toolbarBox).not.toBeNull();

    // On 550px, toolbar in arrange view should be pushed down below row 1
    expect(toolbarBox!.y).toBeGreaterThanOrEqual(leftBox!.y + leftBox!.height - 5);
  });
});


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
});
