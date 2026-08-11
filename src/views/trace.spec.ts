import { test, expect } from '@playwright/test';

test.describe('Trace View', () => {
  test('should render trace view setup tab with calibration grid', async ({ page }) => {
    await page.goto('/');

    const minimalPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
      'base64'
    );

    await page.setInputFiles('#header-file-input', {
      name: 'test-image.png',
      mimeType: 'image/png',
      buffer: minimalPng,
    });
    await page.waitForSelector('.recent-card:has-text("test-image.png") img');

    // Navigate to Trace view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Trace")');

    await page.waitForSelector('.view-trace');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('trace-view-setup.png', {
      fullPage: true,
    });
  });

  test('should switch to trace tab with drawing canvas', async ({ page }) => {
    await page.goto('/');

    const minimalPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
      'base64'
    );

    await page.setInputFiles('#header-file-input', {
      name: 'test-image.png',
      mimeType: 'image/png',
      buffer: minimalPng,
    });
    await page.waitForSelector('.recent-card:has-text("test-image.png") img');

    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Trace")');

    await page.waitForSelector('.view-trace');

    // Switch to Trace mode
    await page.getByRole('button', { name: 'Trace Pattern' }).click();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('trace-view-trace-tab.png', {
      fullPage: true,
    });
  });

  test('should render trace view trace tab by default for PDF', async ({ page }) => {
    await page.goto('/');

    await page.setInputFiles('#header-file-input', 'tests/fixtures/1inch-grid-pattern.pdf');
    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") img');

    // Navigate to Trace view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Trace")');

    await page.waitForSelector('.view-trace');
    // Check for a tool in the toolbar since we don't use tabs anymore
    await expect(page.getByTitle("Trace Loupe Tool")).toBeVisible();
    await page.waitForTimeout(500);

    // Verify it takes a snapshot of the trace view in drawing mode without the setup mode available
    await expect(page).toHaveScreenshot('trace-view-pdf-default.png', {
      fullPage: true,
    });
  });
});
