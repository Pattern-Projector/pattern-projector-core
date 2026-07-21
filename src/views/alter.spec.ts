import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Alter View', () => {
  test('should render the default alter view and toolbar correctly', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go to Alter view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Alter")');

    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500); // Allow render to settle
    
    await expect(page).toHaveScreenshot('alter-view-default.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
    
    // Click Join button to show join toolbar state
    await page.click('button:has-text("Join")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('alter-view-join-mode.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Cancel to go back to main menu
    await page.click('button:has-text("Cancel")');
    await page.waitForTimeout(500);

    // Click Slash & Spread button
    await page.click('button:has-text("Slash")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('alter-view-slash-mode.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});
