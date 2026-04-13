import { defineConfig, devices } from "@playwright/test";

const isDocker = process.env.NODE_ENV === "docker" || !!process.env.CI;

export default defineConfig({
  testDir: "./src",
  testMatch: "**/*.spec.ts",
  fullyParallel: false, // Better for 8GB RAM to avoid crashing
  reporter: "html",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },
  // This starts your Vite dev server automatically before tests run
  webServer: {
    // Only bind to 0.0.0.0 if we are inside a container
    command: isDocker ? "npm run dev -- --host 0.0.0.0" : "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    stdout: "pipe",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  expect: {
    // Allow for a 2% difference in pixels to account for OS rendering
    toHaveScreenshot: { maxDiffPixelRatio: 0.02 },
  },
});
