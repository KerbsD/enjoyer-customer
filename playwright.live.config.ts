import { defineConfig, devices } from "@playwright/test";

// This suite makes real writes. A loopback URL alone cannot establish that the
// API is connected to a disposable database.
if (
  process.env.LIVE_DISPOSABLE !== "1" ||
  !process.env.LIVE_API_URL ||
  !process.env.LIVE_CUSTOMER_URL ||
  !process.env.LIVE_API_OWNER_EMAIL ||
  !process.env.LIVE_API_OWNER_PASSWORD
) {
  throw new Error(
    "Set LIVE_DISPOSABLE=1, LIVE_API_URL, LIVE_CUSTOMER_URL and disposable LIVE_API_OWNER_EMAIL/PASSWORD before running the live customer suite.",
  );
}

export default defineConfig({
  testDir: "./tests/live",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  outputDir: "playwright-report/live-results",
  preserveOutput: "never",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.LIVE_CUSTOMER_URL,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
