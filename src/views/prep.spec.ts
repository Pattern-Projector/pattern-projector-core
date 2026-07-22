import { test, expect } from '@playwright/test';

test.describe('Prep View', () => {
  test('should successfully render obfuscated complex pattern on initial load and when styles are open', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');

    // Wait for the page items to mount in the DOM first
    await page.waitForSelector('.page-item');

    // Wait for the Loading... placeholders to disappear, indicating render completed
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot of the fully rendered state on initial Pages tab load
    await expect(page).toHaveScreenshot('prep-view-complex-initial-pages.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Styles Tab
    await page.click('.tab-btn:has-text("Styles")');
    await expect(page.locator('.tab-btn:has-text("Styles")')).toHaveClass(/active/);
    await page.waitForTimeout(500); // Allow render to settle
    
    // Capture snapshot of the fully rendered state on Styles tab
    await expect(page).toHaveScreenshot('prep-view-complex-styles-open.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});
