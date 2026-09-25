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

  test('should render calibration grid with decimal width and height values', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('project-settings', JSON.stringify({
        calibrationMode: 'custom_grid',
        width: 12.5,
        height: 6.75,
        unit: 'in',
        points: [
          { x: 100, y: 100 },
          { x: 900, y: 150 },
          { x: 950, y: 550 },
          { x: 50, y: 500 }
        ]
      }));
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

    const widthInput = page.locator('.width-stepper input');
    const heightInput = page.locator('.height-stepper input');
    await expect(widthInput).toHaveValue('12.5');
    await expect(heightInput).toHaveValue('6.75');

    await expect(page.locator('.calibrate-workspace svg')).toBeVisible();
  });

  test('should support selecting and moving calibration borders', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('project-settings', JSON.stringify({
        calibrationMode: 'custom_grid',
        width: 10,
        height: 10,
        unit: 'in',
        points: [
          { x: 100, y: 100 },
          { x: 500, y: 100 },
          { x: 500, y: 500 },
          { x: 100, y: 500 }
        ]
      }));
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

    // Toggle movement pad
    await page.click('button:has(.material-symbols-rounded:has-text("open_with"))');
    await expect(page.locator('.movement-pad')).toBeVisible();

    // Click on the top border (between (100, 100) and (500, 100), e.g. at (300, 100))
    const workspace = page.locator('.calibrate-workspace');
    const box = await workspace.boundingBox();
    if (box) {
      // Click near top edge (x: 300, y: 100 relative to workspace)
      await page.mouse.click(box.x + 300, box.y + 100);
      await page.waitForTimeout(100);

      // Verify highlighted border exists
      const edgeLine = page.locator('.calibrate-workspace svg line[stroke="#7e22ce"]');
      await expect(edgeLine).toBeAttached();

      // Click move-up button on movement pad
      await page.click('.movement-pad button.move-up');
      await page.waitForTimeout(200);

      // Verify the edge line moved up (y < 100)
      const y1 = await edgeLine.getAttribute('y1');
      expect(Number(y1)).toBeLessThan(100);
      const y2 = await edgeLine.getAttribute('y2');
      expect(Number(y2)).toBeLessThan(100);
    }
  });
});