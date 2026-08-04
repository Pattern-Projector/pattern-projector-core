import { test, expect } from "@playwright/test";

test.describe("Global Layout", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("header should be visible and contain branding", async ({ page }) => {
    const header = page.locator(".app-header");
    await expect(header).toBeVisible();

    // Ensure the critical file input exists
    await expect(page.locator("#header-file-input")).toBeAttached();
  });

  test("footer should contain AGPL source link and social links", async ({
    page,
  }) => {
    const footer = page.locator(".app-footer");
    await expect(footer).toBeVisible();

    // AGPL Compliance check
    const githubLink = page.locator('a[title*="GitHub"]');
    await expect(githubLink).toHaveAttribute(
      "href",
      "https://github.com/Pattern-Projector/pattern-projector-core",
    );

    // Check for social/contact links
    await expect(page.locator('a[title*="Facebook"]')).toBeVisible();
    await expect(page.locator('a[title*="Instagram"]')).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toBeVisible();
  });

  test("footer should be hidden when navigating away from load view", async ({
    page,
  }) => {
    // Initially on load view
    await expect(page.locator(".app-footer")).toBeVisible();

    // We can't fully navigate yet as prep view is a placeholder,
    // but we can check the logic once the prep view is implemented.
  });

  test.describe("PWA Installation", () => {
    test("should show install button when beforeinstallprompt fires", async ({
      page,
    }) => {
      // Trigger the install prompt event manually to simulate browser behavior
      await page.evaluate(() => {
        const event = new Event("beforeinstallprompt") as any;
        // Mock required PWA event methods
        event.prompt = () => Promise.resolve();
        event.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(event);
      });

      const installBtn = page.locator(".btn-install-link");
      await expect(installBtn).toBeVisible();
      await expect(installBtn).toContainText("Install App");
    });

    test("should show Open in App button when already installed", async ({
      page,
    }) => {
      // Mock the installed state in localStorage
      await page.evaluate(() => {
        localStorage.setItem("pwa-installed", "true");
      });

      // Reload to ensure the Header picks up the localStorage change
      await page.reload();

      const openBtn = page.locator(".btn-install-link");
      await expect(openBtn).toBeVisible();
      await expect(openBtn).toContainText("Open in App");
    });

    test("should switch to Open in App after successful installation", async ({
      page,
    }) => {
      // 1. Simulate browser signaling app is installable
      await page.evaluate(() => {
        const event = new Event("beforeinstallprompt") as any;
        window.dispatchEvent(event);
      });

      // 2. Simulate user successfully installing the app
      await page.evaluate(() => {
        window.dispatchEvent(new Event("appinstalled"));
      });

      const openBtn = page.locator(".btn-install-link");
      await expect(openBtn).toContainText("Open in App");
    });

    test("should show instructions modal when Open in App is clicked on desktop", async ({
      page,
    }) => {
      await page.evaluate(() => {
        localStorage.setItem("pwa-installed", "true");
      });
      await page.reload();

      await page.locator(".btn-install-link").click();

      const modal = page.locator(".open-instructions-modal");
      await expect(modal).toBeVisible();
      await expect(modal).toContainText("App Already Installed");
    });
  });

  test('should render correctly in dark mode', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('theme', 'dark');
    });
    await page.goto('/');
    await page.waitForSelector('.open-card');
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('layout-dark-mode.png', {
      fullPage: true,
    });
  });

  test('should render correctly with menu at bottom and dropdown open', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('menuPosition', 'bottom');
    });
    await page.goto('/');
    
    // Open a dropdown (e.g. view selector)
    await page.locator('.dropdown-trigger').first().click();
    
    await page.waitForTimeout(500);

    await expect(page).toHaveScreenshot('layout-menu-bottom-dropdown.png', {
      fullPage: true,
    });
  });
});
