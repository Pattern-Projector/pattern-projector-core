import { test, expect } from '@playwright/test';
test('screenshot project view', async ({ page }) => {
  await page.goto('/');
  await page.click('text=Proceed with Unsaved Document');
  await page.click('button[title="Project"]');
  await page.waitForSelector('.project-workspace');
  await page.click('button[title="Line Settings"]');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'screenshot.png' });
});
