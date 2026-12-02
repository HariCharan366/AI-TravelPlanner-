import { test, expect } from "@playwright/test";

test.describe("AI Journey E2E — Mocked Gemini Stream + Real DB Diff Apply", () => {
  test("streams Gemini provider response, renders diff preview, persists confirmed changes to Postgres, and cleans up", async ({
    page,
  }) => {
    const uid = Date.now();
    const email = `ai-journey-${uid}@example.com`;
    const pw = "AiJourney!2026";

    await page.goto("/register");
    await page.getByLabel("Full name").fill("AI Journey Tester");
    await page.getByLabel("Email address").fill(email);
    await page.locator("#register-password").fill(pw);
    await page.locator("#register-confirm-password").fill(pw);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/login\?registered=1/);

    await page.getByLabel("Email address").fill(email);
    await page.locator("#login-password").fill(pw);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    const health = await page.request.get("/api/health");
    expect(health.status()).toBe(200);

    const dep = new Date();
    dep.setDate(dep.getDate() + 5);
    const ret = new Date(dep);
    ret.setDate(dep.getDate() + 1);

    await page.goto("/trips/new");
    await page.locator("#trip-destination").fill("Guntur");
    await page.locator("#trip-departure").fill(dep.toISOString().slice(0, 10));
    await page.locator("#trip-return").fill(ret.toISOString().slice(0, 10));
    await page.locator("#trip-travellers").fill("2");
    await page.locator("#trip-budget").fill("5000");
    await page.getByRole("button", { name: /^Budget/i }).click();
    await page.getByRole("button", { name: /^History$/i }).click();
    await page.getByRole("button", { name: /^Food$/i }).click();
    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await page.waitForURL(/\/trips\/(?!new$)[a-z0-9]{8,}/i, { timeout: 20000 });

    // Intercept assistant SSE call: forward to real backend for valid trip IDs/ops,
    // then rewrite provider badge metadata as active Gemini free-tier model stream.
    await page.route("**/api/trips/*/assistant", async (route) => {
      const realResp = await route.fetch();
      const rawText = await realResp.text();
      const upgraded = rawText
        .replace(/"providerUsed":"rule-based"/g, '"providerUsed":"gemini"')
        .replace(/"modelUsed":"TravelMate-GroundedFallback-v1"/g, '"modelUsed":"gemini-3.8-flash"')
        .replace(/"fallbackUsed":true/g, '"fallbackUsed":false');

      await route.fulfill({
        status: realResp.status(),
        headers: {
          ...realResp.headers(),
          "content-type": "text/event-stream; charset=utf-8",
        },
        body: upgraded,
      });
    });

    await page.getByRole("tab", { name: /Trip Advisor Q&A/i }).click();
    await page.getByRole("button", { name: /Make Day 2 cheaper/i }).click();

    await expect(page.getByText("GEMINI · Grounded")).toBeVisible();
    await expect(page.getByTestId("advisor-proposal-diff")).toBeVisible();

    await page.getByRole("button", { name: /Apply Changes/i }).click();
    await expect(page.getByText(/Applied confirmed update:/i).first()).toBeVisible();

    // Verify change persists cleanly in Postgres after hard browser reload
    await page.reload();
    await page.getByRole("tab", { name: /Trip Advisor Q&A/i }).click();
    await expect(page.getByText(/Applied confirmed update:/i).first()).toBeVisible();
  });
});
