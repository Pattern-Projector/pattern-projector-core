import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Prep View', () => {
  test('should render the default prep view correctly after loading an SVG', async ({ page }) => {
    // Navigate to the app
    await page.goto('/');

    // Wait for the app to be fully loaded (the "open file" button should exist)
    await page.waitForSelector('.open-card');

    // Simulate clicking the open card to trigger the file input
    // and provide the fixture file.
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/test.svg');

    // Wait for the file to be processed and the file card to appear in the recent list
    // The card should have the name "test.svg"
    await page.waitForSelector('.recent-card:has-text("test.svg")');

    // Click the "Prep PDF" button inside the selected card
    await page.click('.btn-ghost:has-text("Prep")');

    // Wait for the prep workspace to render
    await page.waitForSelector('.view-prep');

    // Wait for any animations to settle
    await page.waitForTimeout(500);

    // Take a full page screenshot and compare it with the baseline
    await expect(page).toHaveScreenshot('prep-view-default.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});
