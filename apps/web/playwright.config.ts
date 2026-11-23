import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e-studio",
  timeout: 45000,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:3100",
    channel: process.env.E2E_BROWSER === 'chromium' ? undefined : process.env.E2E_BROWSER || "msedge",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  reporter: [
    ["list"],
    ["json", { outputFile: "../../reports/studio-playwright.json" }],
  ],
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
