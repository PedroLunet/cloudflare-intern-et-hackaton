import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(process.env.CI ? {} : { channel: "chrome" as const }) },
    },
  ],
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 4173",
    env: {
      VITE_MOCK: "false",
      VITE_TURNSTILE_SITE_KEY: "test-site-key",
    },
    reuseExistingServer: !process.env.CI,
    url: "http://127.0.0.1:4173",
  },
});
