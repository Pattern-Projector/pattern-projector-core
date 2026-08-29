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

  test('should render stamp dropdown grid', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Trace Pattern' }).click();
    
    // Select Stamp Tool
    await page.locator('[title="Stamp Tool"]').click();
    // Open the dropdown
    await page.locator('label:has-text("Stamp Options") + div .dropdown-trigger').click();
    await page.waitForSelector('.dropdown-menu');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('trace-view-stamp-tool.png', {
      fullPage: true,
    });
  });

  test('should render seam allowance tool options', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Trace Pattern' }).click();
    
    // Select Seam Allowance Tool
    await page.locator('[title="Seam Allowance Tool"]').click();
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('trace-view-seam-allowance.png', {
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

  test('should toggle button text between Trace Pattern and Calibrate Pattern', async ({ page }) => {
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
    const traceBtn = page.getByRole('button', { name: 'Trace Pattern' });
    await expect(traceBtn).toBeVisible();

    await traceBtn.click();
    const calibrateBtn = page.getByRole('button', { name: 'Calibrate Pattern' });
    await expect(calibrateBtn).toBeVisible();

    await calibrateBtn.click();
    await expect(page.getByRole('button', { name: 'Trace Pattern' })).toBeVisible();
  });

  test('should show and enable delete option for trace loupe tool when tracing', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Trace Pattern' }).click();

    // Select Trace Loupe Tool
    await page.locator('[title="Trace Loupe Tool"]').click();
    const deleteBtn = page.getByTitle('Delete Last Point');
    await expect(deleteBtn).toBeVisible();
    await expect(deleteBtn).toBeDisabled();

    // Click on canvas to add points
    const workspace = page.locator('.trace-workspace');
    await workspace.click({ position: { x: 200, y: 200 } });
    await expect(deleteBtn).toBeEnabled();

    // Delete point
    await deleteBtn.click();
    await expect(deleteBtn).toBeDisabled();
  });

  test('should pan workspace when dragging while trace tool is active', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Trace Pattern' }).click();

    // Select Trace Loupe Tool
    await page.locator('[title="Trace Loupe Tool"]').click();

    const workspace = page.locator('.trace-workspace');
    const container = page.locator('.trace-workspace > div').first();

    const initialTransform = await container.getAttribute('style');

    // Drag to pan
    const box = await workspace.boundingBox();
    if (box) {
      await page.mouse.move(box.x + 200, box.y + 200);
      await page.mouse.down();
      await page.mouse.move(box.x + 300, box.y + 300, { steps: 5 });
      await page.mouse.up();
    }

    const newTransform = await container.getAttribute('style');
    expect(newTransform).not.toEqual(initialTransform);
    // Trace tool is still active and no point was dropped (Delete Point is disabled)
    const deleteBtn = page.getByTitle('Delete Last Point');
    await expect(deleteBtn).toBeDisabled();
  });
});
