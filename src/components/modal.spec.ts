import { test, expect } from "@playwright/test";
import path from "path";

test.describe("App Modals", () => {
  test.beforeEach(async ({ page }) => {
    // Clear the auto fullscreen storage flag so that modal triggers naturally
    await page.addInitScript(() => {
      window.localStorage.removeItem("hasSeenAutoFullScreenModal");
    });
    await page.goto("/");
    await page.waitForSelector("#app", { state: "visible" });
    await page.waitForTimeout(500); // let UI settle
  });

  test("confirm modal snapshot (Delete Recent Pattern)", async ({ page }) => {
    // 1. Upload a file to generate a recent pattern card
    await page.locator('#header-file-input').setInputFiles(path.join(import.meta.dirname, '../../tests/fixtures/1inch-grid-pattern.pdf'));
    
    // Wait for the active card to appear
    await page.waitForSelector('.recent-card.active-card');
    
    // Click the delete button on the recent pattern card
    await page.locator('.btn-delete-card').first().click();
    
    // Take snapshot
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-confirm.png");
  });

  test("auto full screen modal snapshot (Project View Calibration)", async ({ page }) => {
    // 1. Upload a file
    await page.locator('#header-file-input').setInputFiles(path.join(import.meta.dirname, '../../tests/fixtures/1inch-grid-pattern.pdf'));
    
    // Wait for active card
    await page.waitForSelector('.recent-card.active-card');

    // Click "Start Calibrating" to trigger the modal which happens on project view entry
    await page.getByRole('button', { name: 'Start Calibrating' }).click();
    
    // Wait for modal
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-auto-fullscreen.png");
  });

  test("one page modal snapshot (Projecting Multi-Page PDF)", async ({ page }) => {
    // 1. Upload a multi-page file
    await page.locator('#header-file-input').setInputFiles(path.join(import.meta.dirname, '../../tests/fixtures/multipage-grid-pattern.pdf'));
    
    // Wait for active card
    await page.waitForSelector('.recent-card.active-card');

    // Click "Start Calibrating" to go to project view
    await page.getByRole('button', { name: 'Start Calibrating' }).click();
    await page.waitForSelector('.project-workspace');
    
    // Dismiss auto fullscreen modal first
    const autoFullScreenModal = page.locator(".modal-overlay");
    await expect(autoFullScreenModal).toBeVisible();
    await page.getByRole('button', { name: 'Keep On' }).click();
    await expect(autoFullScreenModal).toBeHidden();

    // Click "Project" in the toolbar
    await page.getByRole('button', { name: 'Project', exact: true }).click();
    
    // Wait for modal
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-one-page.png");
  });

  test("export modal snapshot (Prep View)", async ({ page }) => {
    // 1. Upload a file
    await page.locator('#header-file-input').setInputFiles(path.join(import.meta.dirname, '../../tests/fixtures/1inch-grid-pattern.pdf'));
    
    // Wait for active card
    await page.waitForSelector('.recent-card.active-card');

    // Go to Prep view
    await page.getByRole('button', { name: 'Prep Pattern' }).click();
    await page.waitForSelector('button[title="Export"]');
    
    // Click the Export button
    await page.locator('button[title="Export"]').click();
    
    // Take snapshot
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-export.png");
  });

  test("install instructions snapshot (Header)", async ({ page }) => {
    // 1. By default, Playwright is Chrome desktop but we didn't dispatch beforeinstallprompt,
    // so the app thinks it's installable but we have to do it manually.
    // Click "Install App" in header
    await page.getByRole('button', { name: 'Install App' }).click();
    
    // Take snapshot
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-install-instructions.png");
  });

  test("install instructions snapshot - unsupported browser (Header)", async ({ page }) => {
    // Mock user agent to Firefox
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:130.0) Gecko/20100101 Firefox/130.0',
      });
    });
    // Reload to apply init script
    await page.goto("/");
    await page.waitForSelector("#app", { state: "visible" });
    
    await page.getByRole('button', { name: 'Install App' }).click();
    
    const modal = page.locator(".modal-overlay");
    await expect(modal).toBeVisible();
    await expect(page).toHaveScreenshot("modal-app-unsupported-browser.png");
  });
});
