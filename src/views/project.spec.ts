import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Project View', () => {
  test.beforeEach(async ({ page }) => {
    // Set up a 12x9 calibration grid so patterns are 2x larger and easier to see in snapshots
    await page.addInitScript(() => {
      window.localStorage.setItem('project-settings', JSON.stringify({
        calibrationMode: "custom_grid",
        width: 12,
        height: 6,
        unit: "in",
        // The points represent a 1000x750 pixel quad on screen
        points: [
          { x: 200, y: 200 },
          { x: 1100, y: 100 },
          { x: 1100, y: 600 },
          { x: 100, y: 600 }
        ]
      }));
    });
  });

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
    });
    
    // Start projecting to enter the default view
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0); 
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('project-view-default.png', {
      fullPage: true,
    });

    // Test Line Settings
    await page.click('button:has(.material-symbols-rounded:has-text("line_weight"))');
    await page.waitForSelector('.line-settings-toolbar:has-text("Stroke")'); // Wait for popup
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('project-view-line-settings.png', {
      fullPage: true,
    });

    // Close line settings by clicking it again
    await page.click('button:has(.material-symbols-rounded:has-text("line_weight"))');
    await page.waitForTimeout(500);

    // Test Rotate
    await page.click('button:has(.material-symbols-rounded:has-text("rotate_right"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-rotate.png', {
      fullPage: true,
    });

    // Test Flip Horizontal (first flip icon)
    await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(0).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-flip-h.png', {
      fullPage: true,
    });

    // Test Flip Vertical (second flip icon)
    await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(1).click();
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-flip-v.png', {
      fullPage: true,
    });

    // Test Magnify
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_in"))');
    
    const wsBoxMag = await page.locator('.project-workspace').boundingBox();
    if (wsBoxMag) {
      const targetX = wsBoxMag.x + wsBoxMag.width / 3;
      const targetY = wsBoxMag.y + wsBoxMag.height / 2;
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
    await expect(page).toHaveScreenshot('project-view-magnify.png', {
      fullPage: true,
    });
    // Turn off magnify
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_in"))');

    // Test Zoom Out
    await page.click('button:has(.material-symbols-rounded:has-text("zoom_out"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-zoom-out.png', {
      fullPage: true,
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
    });
    // Turn off guideline
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');

    // Test Draft Mode
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-draft.png', {
      fullPage: true,
    });
  });
  
  test('should not show calibration invalidated when loading a new pattern after scale change', async ({ page }) => {
    // 1. Setup - Load pattern
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');

    // 2. Finish Calibration and Change scale
    await page.waitForSelector('button:has-text("Project")');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
    await page.waitForSelector('.sidebar-drawer');
    await page.waitForTimeout(500);
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("aspect_ratio"))');
    await page.waitForSelector('.sidebar-header button:has-text("arrow_back")');
    
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("edit"))');
    await expect(page.locator('.line-settings-toolbar:has-text("Scale")')).toBeVisible();
    await page.click('.line-settings-toolbar:has-text("Scale") .stepper-btn:has(.material-symbols-rounded:has-text("remove"))');
    await page.waitForTimeout(500);

    // 3. Go to Load View
    await page.locator('.dropdown-trigger').filter({ hasText: 'Project' }).click();
    await page.click('.dropdown-item:has-text("Home")');
    await page.waitForSelector('.open-card');

    // 4. Load a new pattern
    const fileChooserPromise2 = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser2 = await fileChooserPromise2;
    await fileChooser2.setFiles('tests/fixtures/layered-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("layered-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    // Wait for project view to render
    await page.waitForSelector('.project-workspace');
    await page.waitForTimeout(500);
    
    // Check if warning banner exists
    await expect(page.locator('.warning-banner-container')).toBeHidden();
    await expect(page).toHaveScreenshot('project-view-new-pattern-no-warning-chromium-darwin.png');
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
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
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
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-new-pattern-loaded.png', {
      fullPage: true,
    });
  });

  test('should render calibrate grid size of 14x10', async ({ page }) => {
    // Override beforeEach specifically for this test
    await page.addInitScript(() => {
      window.localStorage.setItem('project-settings', JSON.stringify({
        calibrationMode: 'custom_grid',
        width: 14,
        height: 10,
        unit: 'in',
        points: [
          { x: 150, y: 150 },
          { x: 1450, y: 50 },
          { x: 1450, y: 1050 },
          { x: 50, y: 1050 }
        ]
      }));
    });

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
    await page.waitForTimeout(500);

    // Take snapshot of just the grid
    await expect(page).toHaveScreenshot('project-view-calibrate-grid-14x10.png', {
      fullPage: true,
    });
  });

  test('should export to svg then load in project page using the 1 in grid pattern', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await page.waitForTimeout(500);

    // Open export modal
    await page.click('button:has(.material-symbols-rounded:has-text("download"))');
    await page.waitForSelector('.modal-content');

    // Enable "Load after export"
    await page.locator('label:has-text("Load after export") input').check();

    // Trigger export
    await page.click('.modal-actions button.btn-primary');

    // Wait for the exported pattern to load back in prep view
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await page.waitForTimeout(500);

    // Navigate to Project view to see the scale
    await page.locator('.view-selector-dropdown .dropdown-trigger').click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-exported-svg-1inch-grid-broken.png', {
      fullPage: true,
    });
  });

  test('should load pdf directly in project page using the 1 in grid pattern', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-pdf-1inch-grid.png', {
      fullPage: true,
    });
  });

  test('should export to pdf then load in project page using the 1 in grid pattern', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await page.waitForTimeout(500);

    // Open export modal
    await page.click('button:has(.material-symbols-rounded:has-text("download"))');
    await page.waitForSelector('.modal-content');

    // Change export format to PDF
    await page.locator('.dropdown-trigger').filter({ hasText: 'SVG' }).click();
    await page.click('.dropdown-item:has-text("PDF")');
    await page.waitForTimeout(100);

    // Enable "Load after export"
    await page.locator('label:has-text("Load after export") input').check();

    // Trigger export
    await page.click('.modal-actions button.btn-primary');

    // Wait for the exported pattern to load back in prep view
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await page.waitForTimeout(500);

    // Navigate to Project view to see the scale
    await page.locator('.view-selector-dropdown .dropdown-trigger').click();
    await page.click('.dropdown-item:has-text("Calibrate")');
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-exported-pdf-1inch-grid.png', {
      fullPage: true,
    });
  });

  test('should pan the pattern when using arrow keys', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Focus the container so it receives keyboard events
    await page.focus('.view-project');

    // Move pattern right by 2 inches (16 * 1/8 inch)
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('ArrowRight');
    }
    
    // Move pattern down by 1 inch (8 * 1/8 inch)
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowDown');
    }

    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-pan-arrow-keys.png', {
      fullPage: true,
    });
  });

  test('should draw guideline accurately when dragging', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on guideline
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const startX = wsBox.x + wsBox.width / 2;
      const startY = wsBox.y + wsBox.height / 2;
      const endX = startX + 150;
      const endY = startY + 150;
      
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 5 });
      
      // Add cursor indicator for screenshot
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
      }, { x: endX, y: endY });
    }
    
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-guideline-drag.png', {
      fullPage: true,
    });
    
    await page.mouse.up();
  });

  test('should draw rectangle accurately when drafting', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on drafting tool
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(100);
    
    // Turn on rectangle mode
    await page.click('button:has(.material-symbols-rounded:has-text("crop_square"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const startX = wsBox.x + wsBox.width / 2 - 50;
      const startY = wsBox.y + wsBox.height / 2 - 50;
      const endX = startX + 200;
      const endY = startY + 150;
      
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 5 });
      
      // Add cursor indicator for screenshot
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
      }, { x: endX, y: endY });
    }
    
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-drafting-rectangle-drag.png', {
      fullPage: true,
    });
  });

  test('should draw guideline accurately when dragging on PDF', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on guideline
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const startX = wsBox.x + wsBox.width / 2;
      const startY = wsBox.y + wsBox.height / 2;
      const endX = startX + 150;
      const endY = startY + 150;
      
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 5 });
      
      // Add cursor indicator for screenshot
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
      }, { x: endX, y: endY });
    }
    
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-guideline-drag-pdf.png', {
      fullPage: true,
    });
    
    await page.mouse.up();
  });

  test('should handle guideline interactions accurately', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on guideline and draw a line
    await page.click('button:has(.material-symbols-rounded:has-text("square_foot"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (!wsBox) return;
    
    const startX = wsBox.x + wsBox.width / 2;
    const startY = wsBox.y + wsBox.height / 2;
    const endX = startX + 150;
    const endY = startY + 150;
    
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();
    
    // Case 1: After drawing, toolbar should stay open and button is active
    await page.waitForSelector('.guideline-toolbar', { state: 'visible' });
    await expect(page.locator('.guideline-toolbar')).toBeVisible();
    await expect(page.locator('button:has(.material-symbols-rounded:has-text("square_foot"))')).toHaveClass(/active/);
    await expect(page).toHaveScreenshot('project-view-guideline-toolbar-open.png', {
      fullPage: true,
    });

    // Case 2: Start panning, toolbar should close, button should not be active
    await page.mouse.move(startX - 100, startY - 100); // Move away from the line
    await page.mouse.down(); // Start pan
    await page.mouse.move(startX - 150, startY - 150, { steps: 2 });
    
    // Check if the button is not active
    await expect(page.locator('button:has(.material-symbols-rounded:has-text("square_foot"))')).not.toHaveClass(/active/);
    
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('project-view-guideline-toolbar-closed.png', {
      fullPage: true,
    });
    await page.mouse.up(); // End pan
    
    // Case 3: Select a guideline to activate it. Toolbar should open, drawing/loupe should not be active on hover.
    await page.locator('.line-hit-target').first().click();
    
    // Toolbar should be visible again
    await page.waitForSelector('.guideline-toolbar', { state: 'visible' });
    
    // Button should be active again
    await expect(page.locator('button:has(.material-symbols-rounded:has-text("square_foot"))')).toHaveClass(/active/);
    
    // Move mouse somewhere else to see if loupe appears
    await page.mouse.move(startX, startY);
    await page.waitForTimeout(100);
    
    // Loupe should not be visible
    await expect(page.locator('.magnifier')).toBeHidden();
    
    await expect(page).toHaveScreenshot('project-view-guideline-selected-no-loupe.png', {
      fullPage: true,
    });

    // Case 4: Change the line length via the toolbar input
    const distanceInput = page.locator('.guideline-toolbar .distance-input');
    await distanceInput.fill('10');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-guideline-length-changed.png', {
      fullPage: true,
    });
  });

  test('should render overlays accurately in project view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load 1 inch grid pattern
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    const overlays = [
      { icon: 'grid_on', name: 'grid' },
      { icon: 'frame_inspect', name: 'border' },
      { icon: 'description', name: 'paper' },
      { icon: 'Center_Focus_Strong', name: 'fliplines' },
      { icon: 'texture', name: 'wrongside' }
    ];

    // First, explicitly turn OFF all overlays so they don't bleed into each other's snapshots
    await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
    await page.waitForSelector('.sidebar-drawer');
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("grid_on"))');
    await page.waitForTimeout(200);
    
    for (const overlay of overlays) {
      const btnSelector = `.sidebar-content button:has(.material-symbols-rounded:has-text("${overlay.icon}"))`;
      const isActive = await page.locator(btnSelector).evaluate((node) => node.classList.contains('active')).catch(() => false);
      if (isActive) {
        await page.click(btnSelector);
      }
    }
    // Close sidebar
    await page.click('.sidebar-overlay', { position: { x: 10, y: 10 } });
    await page.waitForTimeout(500);

    for (const overlay of overlays) {
      // Open sidebar
      await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
      await page.waitForSelector('.sidebar-drawer');
      
      // Go to overlays
      await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("grid_on"))');
      await page.waitForTimeout(200);
      
      // Toggle overlay ON
      const btnSelector = `.sidebar-content button:has(.material-symbols-rounded:has-text("${overlay.icon}"))`;
      await page.click(btnSelector); // We know it's OFF, so this turns it ON
      
      // Close sidebar
      await page.click('.sidebar-overlay', { position: { x: 10, y: 10 } });
      await page.waitForTimeout(500);
      
      await expect(page).toHaveScreenshot(`project-view-overlay-${overlay.name}.png`, {
        fullPage: true,
      });

      if (overlay.name === 'wrongside') {
        // Flip horizontal to see the overlay
        await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(0).click();
        await page.waitForTimeout(500);
        await expect(page).toHaveScreenshot(`project-view-overlay-${overlay.name}-flipped.png`, {
          fullPage: true,
        });
        // Flip back
        await page.locator('button:has(.material-symbols-rounded:has-text("flip"))').nth(0).click();
        await page.waitForTimeout(500);
      }

      // Open sidebar again
      await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
      await page.waitForSelector('.sidebar-drawer');
      
      // Go to overlays
      await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("grid_on"))');
      await page.waitForTimeout(200);
      
      // Toggle overlay OFF
      await page.click(btnSelector);
      
      // Close sidebar
      await page.click('.sidebar-overlay', { position: { x: 10, y: 10 } });
      await page.waitForTimeout(200);
    }
  });

  test('should support changing pattern scale and show warning banner', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');
    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0); 
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Open sidebar
    await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
    await page.waitForSelector('.sidebar-drawer');
    await page.waitForTimeout(500);

    // Toggle grid overlay ON
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("grid_on"))');
    await page.waitForTimeout(200);
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("grid_on"))'); // toggle
    await page.waitForTimeout(200);
    await page.locator('.sidebar-header button:has-text("arrow_back")').click();
    await page.waitForTimeout(200);

    await expect(page).toHaveScreenshot('project-view-sidebar-scale-option.png', { fullPage: true });

    // Click "Scale Pattern" button in sidebar
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("aspect_ratio"))');
    await page.waitForSelector('.sidebar-header button:has-text("arrow_back")');
    
    // Click "Edit Scale"
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("edit"))');
    await page.waitForSelector('.line-settings-toolbar:has-text("Scale")');
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('project-view-scale-menu-before.png', { fullPage: true });

    const menuHeader = page.locator('.line-settings-toolbar:has-text("Scale") .sidebar-header');
    const headerBox = await menuHeader.boundingBox();
    if (headerBox) {
      await page.mouse.move(headerBox.x + 10, headerBox.y + 10);
      await page.mouse.down();
      await page.mouse.move(headerBox.x + 100, headerBox.y + 100, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(500);
    }
    
    await expect(page).toHaveScreenshot('project-view-scale-menu-dragged.png', { fullPage: true });

    await page.fill('.line-settings-toolbar:has-text("Scale") .stepper-input', '200');
    await page.locator('.line-settings-toolbar:has-text("Scale") .stepper-input').dispatchEvent('input');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('project-view-scale-menu-after.png', { fullPage: true });

    await page.click('.line-settings-toolbar:has-text("Scale") .sidebar-header button:has-text("close")');
    await page.waitForTimeout(500);

    await expect(page.locator('.warning-banner-container')).toBeVisible();

    // Re-open and dismiss banner
    await page.click('button:has(.material-symbols-rounded:has-text("menu"))');
    await page.waitForSelector('.sidebar-drawer');
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("aspect_ratio"))');
    await page.waitForSelector('.sidebar-header button:has-text("arrow_back")');
    // Disable Warning Banner (icon is notifications_off)
    await page.click('.sidebar-content button:has(.material-symbols-rounded:has-text("notifications_off"))');
    await page.waitForTimeout(500);
    
    // Banner should be hidden
    await expect(page.locator('.warning-banner-container')).toBeHidden();

    // Exit fullscreen if active, otherwise setViewportSize will throw a Protocol error
    await page.evaluate(() => {
      if (document.fullscreenElement) {
        return document.exitFullscreen();
      }
    });

    // Resize page to invalidate calibration
    await page.setViewportSize({ width: 800, height: 600 });
    await page.waitForTimeout(500);

    // Banner should reappear!
    await expect(page.locator('.warning-banner-container')).toBeVisible();
    const warningText2 = await page.locator('.warning-banner-container .warning-text').first().textContent();
    expect(warningText2).toContain('Scale is off (Calibration invalidated)');

    await expect(page).toHaveScreenshot('project-view-invalid-calibration.png', { fullPage: true });
  });

  test('should show warning banner when an image is loaded', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/test-image.png');
    
    await page.waitForSelector('.recent-card:has-text("test-image.png") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("test-image.png") .btn-ghost:has-text("Start Calibrating")');
    await page.waitForSelector('.view-project');
    
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg, .pattern-layer img, .pattern-layer canvas');
    
    await page.waitForSelector('.warning-banner-container');
    const warningText = await page.locator('.warning-banner-container .warning-text').first().textContent();
    expect(warningText).toContain('Check scale before cutting (Image file)');

    await expect(page).toHaveScreenshot('project-view-image-loaded.png', { fullPage: true });
  });
  test('should draw drafting line accurately', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on drafting tool
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(100);
    
    // Turn on line mode
    await page.click('button:has(.material-symbols-rounded:has-text("horizontal_rule"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const startX = wsBox.x + wsBox.width / 2 - 50;
      const startY = wsBox.y + wsBox.height / 2 - 50;
      const endX = startX + 150;
      const endY = startY + 100;
      
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 5 });
      
      await page.mouse.up();
      await page.waitForTimeout(500);
      
      // Update line thickness to see it clearly
      await page.fill('.line-settings-toolbar input[type="number"]', '5');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);

      await expect(page).toHaveScreenshot('project-view-drafting-line.png', {
        fullPage: true,
      });
    }
  });

  test('should draw drafting curve accurately', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on drafting tool
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(100);
    
    // Turn on line mode
    await page.click('button:has(.material-symbols-rounded:has-text("horizontal_rule"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const startX = wsBox.x + wsBox.width / 2 - 100;
      const startY = wsBox.y + wsBox.height / 2;
      const endX = startX + 200;
      const endY = startY;
      
      // Draw line
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(300);

      // Now drag the center handle to make it a curve
      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2;
      
      // Move to center handle and drag up
      await page.mouse.move(midX, midY);
      await page.mouse.down();
      await page.mouse.move(midX, midY - 100, { steps: 5 });
      await page.mouse.up();
      
      await page.waitForTimeout(500);

      await expect(page).toHaveScreenshot('project-view-drafting-curve.png', {
        fullPage: true,
      });
    }
  });

  test('should draw drafting text accurately', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.svg');

    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.svg") .btn-ghost:has-text("Start Calibrating")');
    
    await page.waitForSelector('.view-project');
    await page.click('button:has-text("Project")');
    try { await page.getByRole("button", { name: "Got it" }).click({ timeout: 1000 }); } catch (e) {}
    await page.mouse.move(0, 0);
    await page.waitForSelector('.pattern-layer svg');
    await page.waitForTimeout(500);

    // Turn on drafting tool
    await page.click('button:has(.material-symbols-rounded:has-text("gesture"))');
    await page.waitForTimeout(100);
    
    // Turn on text mode
    await page.click('button:has(.material-symbols-rounded:has-text("title"))');
    await page.waitForTimeout(100);
    
    const wsBox = await page.locator('.project-workspace').boundingBox();
    if (wsBox) {
      const clickX = wsBox.x + wsBox.width / 2;
      const clickY = wsBox.y + wsBox.height / 2;
      
      // Click to place text
      await page.mouse.click(clickX, clickY);
      await page.waitForTimeout(200);
      
      // Focus input (should be focused automatically, but just to be sure we can type)
      // Actually we will just type. But the input might need focus in playwright if it lost it
      await page.fill('.line-settings-toolbar input[type="text"]', 'Drafting Tools Rule');
      await page.waitForTimeout(500);

      await expect(page).toHaveScreenshot('project-view-drafting-text.png', {
        fullPage: true,
      });
    }
  });
});
