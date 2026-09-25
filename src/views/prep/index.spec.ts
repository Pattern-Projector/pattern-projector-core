import { test, expect } from '@playwright/test';

test.describe('Prep View', () => {
  test('should successfully render obfuscated complex pattern on initial load and when styles are open', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');

    // Wait for the page items to mount in the DOM first
    await page.waitForSelector('.page-item');

    // Wait for the Loading... placeholders to disappear, indicating render completed
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot of the fully rendered state on initial Pages tab load
    await expect(page).toHaveScreenshot('prep-view-complex-initial-pages.png', {
      fullPage: true
    });

    // Test: Styles Tab
    await page.click('.tab-btn:has-text("Styles")');
    await expect(page.locator('.tab-btn:has-text("Styles")')).toHaveClass(/active/);
    await page.waitForTimeout(500); // Allow render to settle
    
    // Capture snapshot of the fully rendered state on Styles tab
    await expect(page).toHaveScreenshot('prep-view-complex-styles-open.png', {
      fullPage: true
    });
  });

  test('snapshot test for rotating pages in prep view', async ({ page }) => {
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
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Open advanced tools
    await page.click('button.toggle-advanced');
    
    // Click Rotate button
    await page.click('button:has(.material-symbols-rounded:has-text("rotate_right"))');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot of rotated pages
    await expect(page).toHaveScreenshot('prep-view-1inch-grid-rotated.png', {
      fullPage: true
    });
  });

  test('snapshot test for open dropdown in prep toolbar', async ({ page }) => {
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
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Open advanced tools
    await page.click('button.toggle-advanced');
    
    // Click Order dropdown to open the menu
    await page.click('.advanced-controls .control-group:has-text("Order") .dropdown-trigger');
    await page.waitForSelector('.dropdown-menu');
    await page.waitForTimeout(500); // Give it time to animate and position

    // Capture snapshot of the open dropdown to ensure no clipping
    await expect(page).toHaveScreenshot('prep-view-dropdown-open.png', {
      fullPage: true
    });
  });

  test('should render complex pdf in prep when opened after another pattern', async ({ page }) => {
    await page.goto('/');
    
    // Load first pattern
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    // Open first pattern in Prep view
    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    
    // Wait for it to fully load
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Now open a complex PDF while already in the Prep view (using header input)
    await page.locator('#header-file-input').setInputFiles('tests/fixtures/obfuscated-complex-pattern.pdf');
    
    // Wait for the new complex pattern to load
    await page.waitForSelector('.page-item');
    // Ensure "Loading..." placeholders disappear meaning render completed
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);
    
    // Verify it actually loaded the obfuscated complex pattern by checking filename
    const currentFileName = await page.evaluate(() => (window as any).state?.currentFileName);
    expect(currentFileName).toBe('obfuscated-complex-pattern.pdf');
    
    // Check if the prep view is still active and rendered
    await expect(page.locator('.view-prep')).toBeVisible();
    await expect(page).toHaveScreenshot('prep-view-complex-after-another-pattern.png', {
      fullPage: true
    });
  });


  test('should render complex pdf in prep when navigating from home after another pattern', async ({ page }) => {
    await page.goto('/');
    
    // Load first pattern
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/1inch-grid-pattern.pdf');

    // Open first pattern in Prep view
    await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });

    // Go back to Home
    await page.locator('.view-selector-dropdown .dropdown-trigger').click();
    await page.locator('.dropdown-item', { hasText: 'Home' }).click({ force: true });

    
    // Load complex pattern into recents
    const fileChooserPromise2 = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser2 = await fileChooserPromise2;
    await fileChooser2.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');

    // Click Prep on complex pattern
    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    
    // Wait for it to fully load
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
  });

  test('snapshot SVG export scale bug with 1-inch grid and load after export', async ({ page }) => {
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
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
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
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Verify state.currentFileName is updated to the exported SVG filename ending in -prepped.svg
    const currentFileName = await page.evaluate(() => (window as any).state?.currentFileName);
    expect(currentFileName).toBe('1inch-grid-pattern-prepped.svg');

    // Verify active card on Home view
    await page.locator('.view-selector-dropdown .dropdown-trigger').click();
    await page.locator('.dropdown-item', { hasText: 'Home' }).click();
    await page.waitForSelector('.recent-card.active-card');
    await expect(page.locator('.recent-card.active-card .name')).toHaveText('1inch-grid-pattern-prepped.svg');

    // Return to Prep view
    await page.locator('.view-selector-dropdown .dropdown-trigger').click();
    await page.locator('.dropdown-item', { hasText: 'Prep' }).click();
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Take snapshot of broken scale export in prep view
    await expect(page).toHaveScreenshot('prep-view-exported-svg-1inch-grid-broken.png', {
      fullPage: true
    });
  });

  test('snapshot of prep view in mobile layout size', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/obfuscated-complex-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("obfuscated-complex-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');

    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('prep-view-complex-mobile.png', {
      fullPage: true
    });
  });

  test('snapshot test for fill row with blank pages in prep view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/multipage-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Update column count to 2
    const columnStepper = page.locator('div.control-group').filter({ hasText: 'Columns' }).locator('input.stepper-input');
    await columnStepper.fill('2');
    await columnStepper.press('Enter');
    await page.waitForTimeout(500);

    // Update the page range to "1,>,2-3"
    const input = page.locator('.technical-input[placeholder="e.g. 1-5,>,6"]');
    await input.fill('1,>,2-3');
    
    // Wait for the new blank pages to render
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot
    await expect(page).toHaveScreenshot('prep-view-multipage-grid-fill-row.png', {
      fullPage: true
    });
  });

  test('snapshot test for overlap adjustment in prep view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/multipage-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Update column count to 2 to show adjacent pages
    const columnStepper = page.locator('div.control-group').filter({ hasText: 'Columns' }).locator('input.stepper-input');
    await columnStepper.fill('2');
    await columnStepper.press('Enter');
    await page.waitForTimeout(500);

    // Set overlap to 36 (points by default)
    const overlapStepper = page.locator('.overlap-group input.stepper-input');
    await overlapStepper.fill('36');
    await overlapStepper.press('Enter');
    
    // Wait for overlap updates to render
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot of the overlap
    await expect(page).toHaveScreenshot('prep-view-multipage-grid-overlap.png', {
      fullPage: true
    });
  });

  test('snapshot test for embedded image visibility in prep view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/embedded-image-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("embedded-image-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("embedded-image-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Verify "Images" chip is visible and active
    await page.click('.tab-btn:has-text("Styles")');
    await expect(page.locator('.tab-btn:has-text("Styles")')).toHaveClass(/active/);
    await page.waitForSelector('.layer-chip:has-text("Images")');
    await expect(page.locator('.layer-chip:has-text("Images")')).toHaveClass(/active/);
    
    // Capture snapshot of the pattern with the image properly composited
    await expect(page).toHaveScreenshot('prep-view-embedded-image-pattern-visible.png', {
      fullPage: true
    });

    // Toggle the Images chip OFF
    await page.click('.layer-chip:has-text("Images")');
    await expect(page.locator('.layer-chip:has-text("Images")')).not.toHaveClass(/active/);
    
    // Wait for the re-render (Loading... appears and disappears)
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Capture snapshot without the image
    await expect(page).toHaveScreenshot('prep-view-embedded-image-pattern-hidden.png', {
      fullPage: true
    });
  });

  test('snapshot test for row shifting in prep view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.open-card');
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.click('.open-card');
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles('tests/fixtures/multipage-grid-pattern.pdf');

    await page.waitForSelector('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.click('.recent-card:has-text("multipage-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
    await page.waitForSelector('.view-prep');
    await page.waitForSelector('.page-item');
    await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);

    // Click the more menu on the second page (index 1) to open the context menu
    await page.locator('.page-item').nth(1).locator('.page-more-btn').click();
    
    // Fill the stepper for shifting
    const shiftRowStepper = page.locator('.menu-item-static:has-text("Shift Row (pt)") input.stepper-input');
    await shiftRowStepper.evaluate((el: HTMLInputElement) => {
      el.value = '100';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Wait for the transform to apply
    await page.waitForTimeout(500);

    // Capture snapshot of the row shifted
    await expect(page).toHaveScreenshot('prep-view-multipage-grid-shift-row.png', {
      fullPage: true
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

  test("Prep View with button labels", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector(".open-card");
  
      const fileChooserPromise = page.waitForEvent("filechooser");
      await page.click(".open-card");
      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles("tests/fixtures/1inch-grid-pattern.pdf");
  
      await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
      await page.click('.recent-card:has-text("1inch-grid-pattern.pdf") .btn-ghost:has-text("Prep")');
      await page.waitForSelector(".view-prep");
      await page.waitForSelector(".page-item");
      await expect(page.locator('.page-item svg text:has-text("Loading...")')).toHaveCount(0, { timeout: 15000 });
      await page.waitForTimeout(500);
  
      await expect(page).toHaveScreenshot("button-labels-prep-view.png", {
        fullPage: true,
      });
  
      // Also test with advanced options open
      await page.click("button.toggle-advanced");
      await page.waitForTimeout(500);
  
      await expect(page).toHaveScreenshot("button-labels-prep-view-advanced.png", {
        fullPage: true,
      });
    });
});
