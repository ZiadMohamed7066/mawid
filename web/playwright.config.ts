import { defineConfig, devices } from "@playwright/test";

// Browser tests for the flows that must never break: booking, the patient's manage page, and the
// dashboard's keyboard move. They run against the real API and database (docker compose up -d first).
// Locally they reuse a running `npm run dev` / API if one is up; in CI both are built and started here.
const CI = !!process.env.CI;
// E2E_BASE_URL=https://localhost:8443 runs the same tests against an already running stack
// (the production images, see deploy/docker-compose.localtest.yml): nothing is started here then.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: external ?? "http://localhost:3000",
    ignoreHTTPSErrors: !!external, // the local stack uses Caddy's own certificate
    trace: "retain-on-failure",
    timezoneId: "Africa/Cairo", // the clinic's clock, like a patient in Egypt
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: external ? [] : [
    {
      // The API reads ../api/.env locally; CI passes the same variables in the environment.
      command: "node dist/main.js",
      cwd: "../api",
      url: "http://localhost:3001/health",
      reuseExistingServer: !CI,
      env: { THROTTLE_SCALE: "100", DEMO_MODE: "true" }, // one test address; demo clinics for demo.spec.ts
      timeout: 60_000,
    },
    {
      // CI runs the standalone server, the same one the Docker image runs (see .github/workflows/ci.yml).
      command: CI ? "node .next/standalone/server.js" : "npm run dev",
      url: "http://localhost:3000/ar",
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
