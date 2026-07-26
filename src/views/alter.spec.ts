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

  test('should render pattern when navigating from project view after exporting complex pdf', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load complex PDF file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');
    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');

    // Go to Prep view directly from the recent card
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Export to SVG and load
    await page.click('button:has(.material-symbols-rounded:has-text("download"))');
    await page.waitForSelector('.modal-content');
    await page.locator('label:has-text("Load after export") input').check();
    await page.click('.modal-actions button.btn-primary');

    // Wait for the exported pattern to load back in prep view
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Now go to Project view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Prep' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500); // Allow render to settle

    // Go to Alter view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Project' }).click();
    await page.click('.dropdown-item:has-text("Alter")');

    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500); // Allow render to settle
    
    await expect(page).toHaveScreenshot('alter-view-from-project-complex.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});
