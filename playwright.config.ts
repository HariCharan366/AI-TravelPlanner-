import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120000,
  expect: {
    timeout: 12000,
  },
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node tests/e2e/mock-upstream.mjs",
      url: "http://127.0.0.1:4100/google/v1/places/ChIJO_PkYRozGQ0R0DaQ5L3rAAQ",
      reuseExistingServer: false,
      timeout: 15000,
    },
    {
      command: "npm run start",
      url: "http://localhost:3000/api/health",
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        APP_URL: "http://localhost:3000",
        DATABASE_URL:
          process.env.DATABASE_URL ||
          "postgres://postgres:postgres@localhost:51214/template1?sslmode=disable",
        SESSION_SECRET: "e2e-test-session-secret-travelmate-ai-32chars-12345",
        OPENAI_API_KEY: "e2e-mock-openai-key",
        OPENAI_BASE_URL: "http://127.0.0.1:4100/openai/v1",
        OPENAI_MODEL: "gpt-4o-mini",
        GOOGLE_MAPS_SERVER_API_KEY: "e2e-mock-google-server-key",
        GOOGLE_PLACES_BASE_URL: "http://127.0.0.1:4100/google",
        GOOGLE_ROUTES_BASE_URL: "http://127.0.0.1:4100/google",
        EMAIL_PROVIDER: "console",
        E2E_OUTBOX_PATH: ".tmp/e2e-email-outbox.json",
      },
    },
  ],
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
