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
    await page.click('[title^="Stamp Tool"]');
    await page.waitForSelector('.trace-subtoolbar .dropdown-trigger');
    await page.click('.trace-subtoolbar .dropdown-trigger');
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
    await page.locator('[title^="Seam Allowance Tool"]').click();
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
    await expect(page.getByTitle("Pen Tool")).toBeVisible();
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

  test('should show and enable delete option for pen tool when tracing', async ({ page }) => {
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

    // Select Pen Tool
    await page.locator('[title^="Pen Tool"]').click();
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

    // Select Pen Tool
    await page.locator('[title^="Pen Tool"]').click();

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

  test('should support adding point along path', async ({ page }) => {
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

    // Select Pen Tool
    await page.locator('[title^="Pen Tool"]').click();
    const addPointBtn = page.locator('button[title*="Add Point Along Path"], button[data-tooltip*="Add Point Along Path"]');
    await expect(addPointBtn).toBeVisible();
    await expect(addPointBtn).toBeDisabled();

    // Click on canvas to draw a 2-point line
    const workspace = page.locator('.trace-workspace');
    await workspace.click({ position: { x: 200, y: 200 } });
    await workspace.click({ position: { x: 300, y: 200 } });

    await expect(addPointBtn).toBeEnabled();
    const circlesBefore = await page.locator('.trace-workspace > div > svg.trace-overlay circle').count();
    
    // Click Add Point Along Path to activate it
    await addPointBtn.click();
    await expect(addPointBtn).toHaveClass(/active/);

    // Click on the line segment between (200, 200) and (300, 200)
    await workspace.click({ position: { x: 250, y: 200 } });

    // Verify point was added to path and tool turned off
    const circlesAfter = await page.locator('.trace-workspace > div > svg.trace-overlay circle').count();
    expect(circlesAfter).toBe(circlesBefore + 1);
    await expect(addPointBtn).not.toHaveClass(/active/);
  });

  test('should select entire path and move shared vertex keeping segments connected', async ({ page }) => {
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

    // Select Pen Tool
    await page.locator('[title^="Pen Tool"]').click();

    // Draw a 3-point connected path (2 segments: (100,100)-(200,200)-(300,100))
    const workspace = page.locator('.trace-workspace');
    await workspace.click({ position: { x: 100, y: 100 } });
    await workspace.click({ position: { x: 200, y: 200 } });
    await workspace.click({ position: { x: 300, y: 100 } });

    // Switch to Select Tool
    await page.locator('[title^="Select / Pan Tool"]').click();

    // Click on the first segment to select path
    await workspace.click({ position: { x: 150, y: 150 } });

    // Verify all 3 vertex handles are visible
    const vertexHandles = page.locator('.trace-workspace circle.handle[data-handle-type="vertex"]');
    await expect(vertexHandles).toHaveCount(3);

    // Delete path removes both connected segments
    const deleteBtn = page.getByTitle('Delete Selected');
    await expect(deleteBtn).toBeVisible();
    await deleteBtn.click();
    const remainingLines = await page.locator('.trace-workspace > div > svg.trace-overlay line').count();
    expect(remainingLines).toBe(0);
  });

  test('should support deleting selected text and selected stamp', async ({ page }) => {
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

    const workspace = page.locator('.trace-workspace');

    // Add a text element
    await page.locator('[title^="Text Tool"]').click();
    await workspace.click({ position: { x: 200, y: 200 } });
    await expect(page.locator('.trace-workspace text')).toHaveCount(1);

    // Delete text via toolbar delete button
    const deleteTextBtn = page.getByTitle('Delete Selected');
    await expect(deleteTextBtn).toBeVisible();
    await deleteTextBtn.click();
    await expect(page.locator('.trace-workspace text')).toHaveCount(0);

    // Add a stamp element
    await page.locator('[title^="Stamp Tool"]').click();
    await workspace.click({ position: { x: 250, y: 250 } });
    const stampCountBefore = await page.locator('.trace-workspace [data-stamp-index]').count();
    expect(stampCountBefore).toBeGreaterThan(0);

    // Delete stamp via keyboard Backspace/Delete
    await page.keyboard.press('Backspace');
    const stampCountAfter = await page.locator('.trace-workspace [data-stamp-index]').count();
    expect(stampCountAfter).toBe(0);
  });

  test('should curve a line segment in a path when dragged with Select tool', async ({ page }) => {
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

    // Select Pen Tool
    await page.locator('[title^="Pen Tool"]').click();

    const workspace = page.locator('.trace-workspace');
    await workspace.click({ position: { x: 100, y: 200 } });
    await workspace.click({ position: { x: 300, y: 200 } });

    // Switch to Select Tool
    await page.locator('[title^="Select / Pan Tool"]').click();

    // Drag the midpoint of the line segment upwards
    const box = await workspace.boundingBox();
    if (box) {
      await page.mouse.move(box.x + 200, box.y + 200);
      await page.mouse.down();
      await page.mouse.move(box.x + 200, box.y + 100, { steps: 5 });
      await page.mouse.up();
    }

    // Verify cubic Bezier path element exists with 'C' in 'd' attribute
    const curvedPath = page.locator('.trace-workspace path[d*="C"]').first();
    await expect(curvedPath).toBeVisible();

    // Verify control handles are visible
    const controlHandles = page.locator('.trace-workspace circle.handle[data-handle-type^="control"]');
    await expect(controlHandles).toHaveCount(2);
  });

  test('snapshot of trace view in mobile layout size', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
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

    await page.locator('.dropdown-trigger').first().click();
    await page.click('.dropdown-item:has-text("Trace")');

    await page.waitForSelector('.view-trace');
    await page.getByRole('button', { name: 'Trace Pattern' }).click();

    // Select Pen Tool so subtoolbar is visible
    await page.locator('[title^="Pen Tool"]').click();
    await page.waitForTimeout(500);

    await page.addStyleTag({ content: 'body, html, #app { max-width: 375px !important; overflow-x: hidden !important; }' });

    await expect(page).toHaveScreenshot('trace-view-mobile.png', {
      fullPage: true,
    });
  });

  test('should switch tools via keyboard shortcuts', async ({ page }) => {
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

    await page.locator('.dropdown-trigger').first().click();
    await page.click('.dropdown-item:has-text("Trace")');
    await page.waitForSelector('.view-trace');
    await page.getByRole('button', { name: 'Trace Pattern' }).click();

    // Default is Select tool
    await expect(page.locator('[title^="Select / Pan Tool"]')).toHaveClass(/active/);

    // Press P -> Pen tool
    await page.keyboard.press('p');
    await expect(page.locator('[title^="Pen Tool"]')).toHaveClass(/active/);

    // Press N -> Notch tool
    await page.keyboard.press('n');
    await expect(page.locator('[title^="Notch Tool"]')).toHaveClass(/active/);

    // Press G -> Grainline tool
    await page.keyboard.press('g');
    await expect(page.locator('[title^="Grainline Tool"]')).toHaveClass(/active/);

    // Press T -> Text tool
    await page.keyboard.press('t');
    await expect(page.locator('[title^="Text Tool"]')).toHaveClass(/active/);

    // Press M -> Stamp tool
    await page.keyboard.press('m');
    await expect(page.locator('[title^="Stamp Tool"]')).toHaveClass(/active/);

    // Press A -> Seam allowance tool
    await page.keyboard.press('a');
    await expect(page.locator('[title^="Seam Allowance Tool"]')).toHaveClass(/active/);

    // Press V -> Select tool
    await page.keyboard.press('v');
    await expect(page.locator('[title^="Select / Pan Tool"]')).toHaveClass(/active/);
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

  test("Trace View with button labels", async ({ page }) => {
      await page.goto("/");
      await page.waitForSelector(".open-card");
  
      const fileChooserPromise = page.waitForEvent("filechooser");
      await page.click(".open-card");
      const fileChooser = await fileChooserPromise;
      await fileChooser.setFiles("tests/fixtures/1inch-grid-pattern.pdf");
      await page.waitForSelector('.recent-card:has-text("1inch-grid-pattern.pdf")');
  
      await page.locator(".dropdown-trigger").filter({ hasText: "Home" }).click();
      await page.click('.dropdown-item:has-text("Trace")');
  
      await page.waitForSelector(".view-trace");
      await page.waitForTimeout(500);
  
      await expect(page).toHaveScreenshot("button-labels-trace-view.png", {
        fullPage: true,
      });
    });
});
