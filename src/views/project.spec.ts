import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Project View', () => {
  test('should render project view and calibration options', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go to Project view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');

    await page.waitForSelector('.view-project');
    await page.waitForTimeout(500); // Allow render to settle
    
    // Default is Calibration mode
    await expect(page).toHaveScreenshot('project-view-calibration.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
    
    // Start projecting to enter the default view
    await page.click('button:has-text("Project")'); 
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('project-view-default.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test Line Settings
    await page.click('button:has(.material-symbols-rounded:has-text("line_weight"))');
    await page.waitForSelector('.line-settings-toolbar'); // Wait for popup
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('project-view-line-settings.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Close line settings by clicking it again
    await page.click('button:has(.material-symbols-rounded:has-text("line_weight"))');
    await page.waitForTimeout(500);

    // Test Rotate
    await page.click('button:has(.material-symbols-rounded:has-text("rotate_right"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-rotate.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test Flip Horizontal (first flip icon)
    await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(0).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-flip-h.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test Flip Vertical (second flip icon)
    await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(1).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-flip-v.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });

    // Test Magnify
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_in"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-magnify.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
    // Turn off magnify
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_in"))');

    // Test Zoom Out
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_out"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-zoom-out.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
    // Turn off zoom out
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_out"))');

    // Test Guideline
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const targetX = wsBox.x + wsBox.width / 2;
      const targetY = wsBox.y + wsBox.height / 2;
      await page.mouse.move(targetX, targetY);
      await page.evaluate(({ x, y }) => {
        let cursor = document.getElementById('test-cursor');
        if (!cursor) {
          cursor = document.createElement('div');
          cursor.id = 'test-cursor';
          cursor.style.cssText = 'position:fixed;width:14px;height:14px;background:#7e22ce;border:2px solid #ffffff;border-radius:50%;z-index:99999;pointer-events:none;transform:translate(-50%,-50%);box-shadow:0 0 6px rgba(0,0,0,0.6);';
          document.body.appendChild(cursor);
        }
        cursor.style.left = `${x}px`;
        cursor.style.top = `${y}px`;
      }, { x: targetX, y: targetY });
    }
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-guideline-loupe.png', {
      fullPage: true,
      maxDiffPixelRatio: 0
    });
    // Turn off guideline
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');

    // Test Draft Mode
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-draft.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });

  test('should load new pattern when navigating back to load and selecting another pattern', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');

    // Load first pattern
    const fileChooserPromise1 = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser1 = await fileChooserPromise1;
    await fileChooser1.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go to Project view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    await page.waitForSelector('.pattern-layer svg');

    // Navigate back to Load (Home)
    await page.locator('.dropdown-trigger').click();
    await page.click('.dropdown-item:has-text("Home")');
    await page.waitForSelector('.open-card');

    // Load second pattern
    const fileChooserPromise2 = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser2 = await fileChooserPromise2;
    await fileChooser2.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Calibrate -> Project
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-new-pattern-loaded.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });

  test('should change calibrate grid size to 12x9', async ({ page }) => {
    await page.goto('/');
    
    await page.waitForSelector('.open-card');
    
    // Load file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    // Go directly to Calibrate view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    
    // First, select Custom Grid mode
    await page.locator('.dropdown-trigger').filter({ hasText: '2 in' }).click();
    await page.click('.dropdown-item:has-text("Custom Grid")');
    await page.waitForTimeout(500);

    // Then fill the width and height
    await page.locator('.width-stepper input').fill('12');
    await page.locator('.width-stepper input').press('Enter');
    await page.locator('.height-stepper input').fill('9');
    await page.locator('.height-stepper input').press('Enter');
    await page.waitForTimeout(500);

    // Take snapshot of just the grid
    await expect(page).toHaveScreenshot('project-view-calibrate-grid-12x9.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
    });
  });
});
