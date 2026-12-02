import { defineConfig, devices } from "@playwright/test";

const E2E_PORT = process.env.E2E_PORT || "3100";
const BASE_URL = process.env.E2E_BASE_URL || `http://localhost:${E2E_PORT}`;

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
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: `npx next start -p ${E2E_PORT}`,
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 35000,
      env: {
        APP_URL: BASE_URL,
        DATABASE_URL:
          process.env.DATABASE_URL ||
          "postgres://postgres:postgres@localhost:51214/template1?sslmode=disable",
        SESSION_SECRET: "e2e-test-session-secret-travelmate-ai-32chars-12345",
        EMAIL_PROVIDER: "console",
        E2E_OUTBOX_PATH: ".tmp/e2e-email-outbox.json",
        DISABLE_EXTERNAL_AI: "1",
        GEMINI_API_KEY: "",
        GROQ_API_KEY: "",
        OPENROUTER_API_KEY: "",
        CLOUDFLARE_ACCOUNT_ID: "",
        CLOUDFLARE_API_TOKEN: "",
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
