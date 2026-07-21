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
    await fileChooser.setFiles('tests/fixtures/complex-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("complex-pattern.svg")');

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
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-guideline.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.05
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
});
