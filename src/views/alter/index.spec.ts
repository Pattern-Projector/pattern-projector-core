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
    });
    
    // Click Join button to show join toolbar state
    await page.click('button:has-text("Join")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('alter-view-join-mode.png', {
      fullPage: true
    });

    // Cancel to go back to main menu
    await page.click('button[title="Cancel"]');
    await page.waitForTimeout(500);

    // Click Slash & Spread button
    await page.click('button:has-text("Slash")');
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot('alter-view-slash-mode.png', {
      fullPage: true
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
    await page.waitForSelector('.pattern-layer svg.pattern-page', { state: 'attached' });
    await page.click('button:has-text("Project")');
    await expect(page.locator('.pattern-layer').first()).toBeVisible();
    await page.waitForTimeout(500); // Allow render to settle

    // Go to Alter view using the dropdown
    await page.locator('.dropdown-trigger').filter({ hasText: 'Project' }).click();
    await page.click('.dropdown-item:has-text("Alter")');

    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500); // Allow render to settle
    
    await expect(page).toHaveScreenshot('alter-view-from-project-complex.png', {
      fullPage: true
    });
  });

  test('should step through Join Pieces tool', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/join-test-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("join-test-pattern.svg")');

    // Go to Alter view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Alter")');
    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500);

    // Enter Join mode
    await page.click('button:has-text("Join Pieces")');
    await page.waitForTimeout(500);
    
    const canvas = page.locator('.alter-canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('Canvas not found');

    // Step 1: Select first piece (Square 1)
    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.25);
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.75);
    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('alter-join-step1-selected.png', {
      fullPage: true
    });

    await page.click('button:has-text("Confirm First Piece")');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step2-waiting.png', {
      fullPage: true
    });

    // Step 2: Select second piece (Square 2)
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.80, box.y + box.height * 0.25);
    await page.mouse.move(box.x + box.width * 0.80, box.y + box.height * 0.75);
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step2-selected.png', {
      fullPage: true
    });

    await page.click('button:has-text("Isolate Pieces")');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step3-points1.png', {
      fullPage: true
    });

    // Step 3: Place two points on first piece (Right edge of Square 1 -> 46.25% width)
    await page.mouse.move(box.x + box.width * 0.4625, box.y + box.height * 0.45);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.mouse.move(box.x + box.width * 0.4625, box.y + box.height * 0.55);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step4-points2.png', {
      fullPage: true
    });

    // Step 4: Place two points on second piece (Left edge of Square 2 -> 53.75% width)
    await page.mouse.move(box.x + box.width * 0.5375, box.y + box.height * 0.45);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.mouse.move(box.x + box.width * 0.5375, box.y + box.height * 0.55);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step5-apply.png', {
      fullPage: true
    });

    // Step 5: Join
    await page.click('button[title="Join Pieces"]');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-join-step6-joined.png', {
      fullPage: true
    });
  });

  test('should step through Slash and Spread tool', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    
    // Load file
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/join-test-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("join-test-pattern.svg")');

    // Go to Alter view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Alter")');
    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500);

    // Enter Slash & Spread mode
    await page.click('button:has-text("Slash & Spread")');
    await page.waitForTimeout(500);
    
    const canvas = page.locator('.alter-canvas');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('Canvas not found');

    // Step 1: Select piece (Square 1)
    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.25);
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.75);
    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('alter-slash-step1-selected.png', {
      fullPage: true
    });

    await page.click('button:has-text("Isolate Piece")');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step2-isolated.png', {
      fullPage: true
    });

    // Step 2: Slash (draw line through center of Square 1 vertically)
    // Square 1 center is exactly 35% width
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step3-slashed.png', {
      fullPage: true
    });

    // Step 3: Pivot point (top of slash line on Square 1)
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.3); // Top edge of square
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step4-pivot.png', {
      fullPage: true
    });

    // Step 4: Spread point (bottom of slash line on Square 1)
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.7); // Bottom edge of square
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step5-spread.png', {
      fullPage: true
    });

    // Step 5: Apply (Pivot spread)
    // Type a value of 2 cm
    const amountInput = page.locator('#spread-amount-input input');
    await amountInput.fill('2');
    
    // Unit select (second dropdown on this view)
    await page.locator('.dropdown-trigger').filter({ hasText: 'in' }).click();
    await page.click('.dropdown-item:has-text("cm")');
    
    await page.click('button[title="Apply Spread"]');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step6-applied-pivot.png', {
      fullPage: true
    });

    // Step 6: Reload to revert and test parallel
    await page.reload();
    await page.waitForLoadState('networkidle');
    
    // Re-upload the SVG using fileChooser
    const fileChooserPromise2 = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser2 = await fileChooserPromise2;
    await fileChooser2.setFiles('tests/fixtures/join-test-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("join-test-pattern.svg")');

    // Go to Alter view
    await page.locator('.dropdown-trigger').filter({ hasText: 'Home' }).click();
    await page.click('.dropdown-item:has-text("Alter")');
    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500);
    await page.click('button:has-text("Slash & Spread")');
    await page.waitForTimeout(200);

    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.25);
    await page.mouse.move(box.x + box.width * 0.50, box.y + box.height * 0.75);
    await page.mouse.move(box.x + box.width * 0.20, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.click('button:has-text("Isolate Piece")');
    await page.waitForTimeout(200);
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.75);
    await page.mouse.up();
    await page.waitForTimeout(500);

    // Switch to parallel spread (first dropdown in toolbar)
    await page.locator('.dropdown-trigger').filter({ hasText: 'Pivot Spread' }).click();
    await page.click('.dropdown-item:has-text("Parallel Spread")');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step7-parallel-mode.png', {
      fullPage: true
    });

    await page.click('button[title="Apply Spread"]');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('alter-slash-step8-applied-parallel.png', {
      fullPage: true
    });
  });

  test('snapshot of alter view in mobile layout size', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await page.waitForSelector('.open-card');

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/layered-pattern.svg');
    await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');

    await page.locator('.dropdown-trigger').first().click();
    await page.click('.dropdown-item:has-text("Alter")');

    await page.waitForSelector('.alter-container');
    await page.waitForTimeout(500);

    await page.addStyleTag({ content: 'body, html, #app { max-width: 375px !important; overflow-x: hidden !important; }' });

    await expect(page).toHaveScreenshot('alter-view-mobile.png', {
      fullPage: true,
    });
  });
});


test.describe("Show Button Labels Mode", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("show-button-labels", "true");
      window.localStorage.setItem("project-settings", JSON.stringify({
        calibrationMode: "custom_grid",
        width: 12,
        height: 6,
        unit: "in",
        points: [
          { x: 200, y: 200 },
          { x: 1100, y: 100 },
          { x: 1100, y: 600 },
          { x: 100, y: 600 }
        ]
      }));
    });
  });

  test("Alter View with button labels", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector(".open-card");
  
      const fileChooserPromise = page.waitForEvent("filechooser");
      await page.click(".open-card");
      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles("tests/fixtures/layered-pattern.svg");
      await page.waitForSelector('.recent-card:has-text("layered-pattern.svg")');
  
      await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
      await page.click('.dropdown-item:has-text("Alter")');
  
      await page.waitForSelector(".alter-container");
      await page.waitForTimeout(500);
  
      await expect(page).toHaveScreenshot("button-labels-alter-view.png", {
        fullPage: true,
      });
    });
});
