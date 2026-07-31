import { test, expect } from '@playwright/test';

test.describe('Calibration Grid', () => {
  test('should render calibration grid with default state', async ({ page }) => {
    // handled by playwright config
    await page.goto('/');
    await page.waitForSelector('.open-card');

    // Load an SVG file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go to Project/Calibrate view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector('.view-project');
    await page.waitForTimeout(500);

    // Should show calibration grid by default
    await expect(page.locator('.calibrate-workspace')).toBeVisible();

    await expect(page).toHaveScreenshot('calibrate-grid-default.png', {
      fullPage: true,
    });
  });

  test('should render calibration grid with custom calibration points', async ({ page }) => {
    // Set up custom calibration points before page loads
    await page.addInitScript(() => {
      window.localStorage.setItem('project-settings', JSON.stringify({
        calibrationMode: 'custom_grid',
        width: 12,
        height: 6,
        unit: 'in',
        points: [
          { x: 100, y: 100 },
          { x: 900, y: 150 },
          { x: 950, y: 550 },
          { x: 50, y: 500 }
        ]
      }));
      // hasSeenAutoFullScreenModal is handled by playwright config
    });

    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector('.view-project');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('calibrate-grid-custom-points.png', {
      fullPage: true,
    });
  });

  test('should toggle auto full screen on and off', async ({ page }) => {
    // handled by playwright config
    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector('.view-project');
    
    // Auto full screen is on by default, so it should be active
    const autoFullscreenBtn = page.locator('button[title="Auto Full Screen"]');
    await expect(autoFullscreenBtn).toHaveClass(/active/);

    // Toggle off
    await autoFullscreenBtn.click();
    await expect(autoFullscreenBtn).not.toHaveClass(/active/);

    // Toggle back on
    await autoFullscreenBtn.click();
    await expect(autoFullscreenBtn).toHaveClass(/active/);
  });
});

test.describe('Auto Full Screen Modal', () => {
  // Clear the global storageState so the modal is NOT suppressed
  test.use({ storageState: { cookies: [], origins: [] } });

  test('should show auto full screen modal', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');

    // Go to Project view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector('.modal-content');
    await expect(page.locator('.modal-content h2')).toHaveText('Calibrate in Full Screen');

    await expect(page).toHaveScreenshot('auto-full-screen-modal.png', {
      fullPage: true,
    });

    await page.click('.modal-actions button:has-text("Keep On")');
    await expect(page.locator('.modal-content')).toBeHidden();
  });
});
