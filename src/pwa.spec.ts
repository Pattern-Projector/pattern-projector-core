import { test, expect } from "@playwright/test";

test.describe("PWA Offline Support", () => {
  test("should load the app when offline", async ({ page, context }) => {
    // 1. Ensure a clean state (crucial for Playwright UI)
    await page.goto("/");
    await page.evaluate(async () => {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const registration of registrations) {
        await registration.unregister();
      }
      const cacheKeys = await caches.keys();
      for (const key of cacheKeys) {
        await caches.delete(key);
      }
      window.location.reload();
    });

    // 2. Initial load to register Service Worker and trigger asset fetching
    await page.goto("/");
    await expect(page.locator(".brand-name")).toBeVisible();

    // 3. Wait for Service Worker to be ready and controlling the page
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            resolve,
            {
              once: true,
            },
          );
        });
      }
    });

    // 3. Ensure network is idle so the SW has finished background caching modules
    await page.waitForLoadState("networkidle");
    // Give the Service Worker a moment to finish writing assets to the disk cache
    await page.waitForTimeout(2000);

    // 4. Go offline
    await context.setOffline(true);

    // 5. Reload the page and verify it still works
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator(".brand-name")).toContainText(
      "Pattern Projector",
    );
    await expect(
      page.getByRole("heading", { name: "Recently Viewed" }),
    ).toBeVisible();
  });
});
