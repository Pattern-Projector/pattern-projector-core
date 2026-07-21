import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Prep View', () => {
  test('should render the default prep view correctly after loading a PDF', async ({ page }) => {
    // Navigate to the app
    await page.goto('/');

    // Wait for the app to be fully loaded (the "open file" button should exist)
    await page.waitForSelector('.open-card');

    // Simulate clicking the open card to trigger the file input
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/multipage-grid-pattern.pdf');

    // Wait for the file to be processed and the file card to appear in the recent list
    // The card should have the name "multipage-grid-pattern.pdf"
    await page.waitForSelector('.recent-card:has-text("multipage-grid-pattern.pdf")');

    // Click the "Prep PDF" button inside the selected card
    await page.click('.btn-ghost:has-text("Prep")');

    // Wait for the prep workspace to render and SVG content to be loaded
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item svg');

    // Wait for any animations to settle
    await page.waitForTimeout(500);

    // Take a full page screenshot and compare it with the baseline
    await expect(page).toHaveScreenshot('prep-view-default.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Advanced Stitch Menu
    await page.click('.toggle-advanced');
    await expect(page.locator('.advanced-controls')).toBeVisible();
    await page.waitForTimeout(500); // Allow render to settle
    await expect(page).toHaveScreenshot('prep-view-stitch-advanced.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Page Range
    const pageRangeInput = page.locator('input[placeholder="e.g. 1-5,>,6"]');
    await pageRangeInput.fill('1-2');
    await page.waitForTimeout(500); // Allow render to settle
    await expect(page).toHaveScreenshot('prep-view-page-range.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Column Count
    const colCountInput = page.locator('.stepper-input').nth(0);
    await colCountInput.fill('2'); // change to 2 columns
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-columns.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Overlap
    const overlapInput = page.locator('.stepper-input').nth(1);
    await overlapInput.fill('20');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-overlap.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Order to Row
    const orderDropdown = page.locator('.advanced-controls .dropdown-trigger').nth(0);
    await orderDropdown.click();
    await page.click('.dropdown-item:has-text("Row")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-order-row.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Alignment to Bottom
    const alignDropdown = page.locator('.advanced-controls .dropdown-trigger').nth(1);
    await alignDropdown.click();
    await page.click('.dropdown-item:has-text("Bottom")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-align-bottom.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Update Independent Margins (Horizontal / Vertical)
    const hMarginInput = page.locator('.h-margin-group .stepper-input');
    await hMarginInput.fill('30');
    const vMarginInput = page.locator('.v-margin-group .stepper-input');
    await vMarginInput.fill('10');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-independent-margins.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Layers Tab
    await page.click('.tab-btn:has-text("Layers")');
    await expect(page.locator('.layer-list')).toBeVisible();
    await page.waitForTimeout(500); // Allow render to settle
    await expect(page).toHaveScreenshot('prep-view-layers.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test: Styles Tab
    await page.click('.tab-btn:has-text("Styles")');
    await expect(page.locator('.tab-btn:has-text("Styles")')).toHaveClass(/active/);
    await page.waitForTimeout(500); // Allow render to settle
    await expect(page).toHaveScreenshot('prep-view-styles.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    const firstStyleSettingsBtn = page.locator('.element-style-chip .style-settings-btn').first();
    await firstStyleSettingsBtn.click();
    await page.waitForSelector('.style-chip-popup');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('prep-view-styles-toggled.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });

  test('should toggle layers correctly after loading an SVG', async ({ page }) => {
    // Navigate and load layered-pattern.svg
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');

    // Wait for the file to be processed
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');
    await page.click('.recent-card:has-text("layered-pattern.svg") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item svg');
    await page.waitForTimeout(500);

    // Test: Layers Tab Toggle
    await page.click('.tab-btn:has-text("Layers")');
    await expect(page.locator('.layer-list')).toBeVisible();
    await page.waitForTimeout(500);

    // Toggle the first layer chip (after the 'Hide All' chip which is index 0)
    const firstLayer = page.locator('.layer-list .layer-chip').nth(1);
    await firstLayer.click();
    await page.waitForTimeout(500); // Allow render to settle
    await expect(page).toHaveScreenshot('prep-view-layers-toggled.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });

  test('should surface initial load rendering bug snapshot when opening complex pattern', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');

    // Capture snapshot of the initial loading state on Pages tab
    await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot('prep-view-complex-loading-state.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});

