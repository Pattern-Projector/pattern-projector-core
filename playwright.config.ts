import { defineConfig, devices } from "@playwright/test";

const isDocker = process.env.NODE_ENV === "docker" || !!process.env.CI;

export default defineConfig({
  testDir: "./src",
  testMatch: "**/*.spec.ts",
  fullyParallel: false, // Better for 8GB RAM to avoid crashing
  reporter: "html",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on",
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:4173",
          localStorage: [
            {
              name: "hasSeenAutoFullScreenModal",
              value: "true",
            },
          ],
        },
      ],
    },
  },
  // This starts your Vite preview server (production build) before tests run
  webServer: {
    // Only bind to 0.0.0.0 if we are inside a container
    command: isDocker
      ? "npm run build && npm run preview -- --host 0.0.0.0"
      : "npm run build && npm run preview -- --host 127.0.0.1",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI, // Force fresh build/preview for PWA tests on CI, reuse locally
    stdout: "pipe",
    timeout: 120000, // Give it 2 minutes to build and start
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  expect: {
    toHaveScreenshot: { animations: "allow" },
  },
});
