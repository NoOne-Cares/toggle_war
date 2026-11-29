import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the real app against the real backend (no mocks).
// Start the API first (predent-backend: `npm run dev`); E2E_API_URL points at it.
const API_URL = process.env.E2E_API_URL ?? "http://localhost:4000/api/v1";
const PORT = Number(process.env.E2E_PORT ?? 5199);

export default defineConfig({
  testDir: "./e2e",
  // Every test registers its own clinic, so files can run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The seeded clinics use the backend's default timezone.
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /responsive\.spec\.ts/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /responsive\.spec\.ts/,
    },
  ],
  webServer: {
    // A dedicated dev server, so a developer's own one is never touched.
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: { VITE_API_BASE_URL: API_URL },
    timeout: 120_000,
  },
});
