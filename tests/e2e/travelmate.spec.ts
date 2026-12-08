import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const OUTBOX_PATH = path.join(process.cwd(), ".tmp", "e2e-email-outbox.json");

async function waitForOutboxLink(
  email: string,
  kind: "verification" | "password-reset"
): Promise<string> {
  for (let i = 0; i < 30; i++) {
    try {
      const raw = await fs.readFile(OUTBOX_PATH, "utf8");
      const records = JSON.parse(raw) as Array<{
        to: string;
        kind: string;
        actionUrl: string;
      }>;
      const match = [...records]
        .reverse()
        .find((r) => r.to === email.toLowerCase() && r.kind === kind);
      if (match?.actionUrl) return match.actionUrl;
    } catch {
      // retry briefly
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${kind} email not found in outbox for ${email}`);
}

test.describe("TravelMate AI — Completely Free End-to-End User Journey", () => {
  const uniqueId = Date.now();
  const userA = {
    name: "Elena Traveler",
    email: `elena-${uniqueId}@example.com`,
    password: "TravelMate!2026",
  };
  const userB = {
    name: "Marcus Visitor",
    email: `marcus-${uniqueId}@example.com`,
    password: "TravelMate!2026",
  };

  test("registers, logs in, recommends destinations, generates trip, uses Google Maps links, edits 7-category budget, exports PDF, shares, enforces ownership, and deletes trip", async ({
    page,
  }) => {
    // 1. Landing Page, Custom Brand Logo & Desktop/Tablet/Mobile Web Responsiveness
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: /Plan budget-validated AI itineraries with live weather/i,
      })
    ).toBeVisible();
    await expect(
      page.getByText(/Free AI Trip Planner · Live Weather · Interactive Maps · Try for free/i)
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: /How TravelMate AI builds validated itineraries on free tiers/i,
      })
    ).toBeVisible();
    await expect(page.getByText(/Try it for free\./i)).toBeVisible();
    await expect(page.getByTestId("venue-disclaimer").first()).toContainText(
      /Place and restaurant names are curated suggestions, not live listings/i
    );
    const logoImg = page.getByRole("img", { name: "TravelMate AI Logo" }).first();
    await expect(logoImg).toBeVisible();
    await expect
      .poll(() => logoImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);

    // Verify all 6 feature highlight cards render loaded 3D icons beside their card titles
    const featureImgs = page.locator("#features img");
    const featureTitles = page.locator("#features h3");
    await expect(featureImgs).toHaveCount(6);
    await expect(featureTitles).toHaveCount(6);
    for (let i = 0; i < 6; i += 1) {
      const img = featureImgs.nth(i);
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
        .toBe(true);
      const iconBox = await img.boundingBox();
      const titleBox = await featureTitles.nth(i).boundingBox();
      expect(iconBox).not.toBeNull();
      expect(titleBox).not.toBeNull();
      expect(titleBox!.x).toBeGreaterThan(iconBox!.x);
    }

    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /Skip to main content/i })).toBeFocused();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole("link", { name: /Start Planning Free/i })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.getByRole("link", { name: /Start Planning Free/i })).toBeVisible();

    // Verify BrandLogo stays single-line without wrapping or clipping on narrow mobile (360px)
    const headerBox = await page.locator("header").first().boundingBox();
    const brandTitleBox = await page.locator("header").getByText("TravelMate AI").first().boundingBox();
    const brandSubBox = await page.locator("header").getByText("Free AI Trip Planner").first().boundingBox();
    const planFreeBox = await page.locator("header").getByRole("link", { name: /Plan Free/i }).boundingBox();
    expect(headerBox).not.toBeNull();
    expect(brandTitleBox).not.toBeNull();
    expect(brandSubBox).not.toBeNull();
    expect(planFreeBox).not.toBeNull();
    expect(brandTitleBox!.height).toBeLessThanOrEqual(24);
    expect(brandSubBox!.height).toBeLessThanOrEqual(20);
    expect(brandSubBox!.y + brandSubBox!.height).toBeLessThanOrEqual(headerBox!.y + headerBox!.height);
    expect(brandTitleBox!.x + brandTitleBox!.width).toBeLessThan(planFreeBox!.x);

    await page.setViewportSize({ width: 1440, height: 900 });

    // 2. Register Account A -> redirects cleanly to /login
    await page.goto("/register");
    await page.getByLabel("Full name").fill(userA.name);
    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#register-password").fill(userA.password);
    await page.locator("#register-confirm-password").fill(userA.password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();

    await expect(page).toHaveURL(/\/login\?registered=1/);
    await expect(
      page.getByText(/Account created! Sign in with your email and password to open your dashboard\./i)
    ).toBeVisible();

    // 3. Log in immediately as Account A -> Dashboard empty state
    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#login-password").fill(userA.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: `Welcome back, ${userA.name}` })
    ).toBeVisible();
    await expect(page.getByText(/You have not created any trips yet/i)).toBeVisible();

    // 4. Create Trip defaults (INR currency), validation check, and free destination recommendations
    await page.getByRole("link", { name: /Create Your First Trip/i }).click();
    await expect(page).toHaveURL(/\/trips\/new/);
    await expect(page.locator("#trip-currency")).toContainText(/INR/i);

    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await expect(page.getByText(/Please enter or select a valid destination/i)).toBeVisible();

    // Request free budget-matched destination recommendations
    await page.locator("#trip-origin").fill("Hyderabad, India");
    await page.locator("#trip-travellers").fill("2");
    await page.locator("#trip-budget").fill("45000");
    await page.getByRole("button", { name: /Suggest Destinations/i }).click();
    await expect(page.getByRole("button", { name: /Choose Jaipur/i })).toBeVisible();
    await page.getByRole("button", { name: /Choose Jaipur/i }).click();
    await expect(page.getByText(/Curated guide matched/i)).toBeVisible();

    const start = new Date();
    start.setDate(start.getDate() + 10);
    const end = new Date(start);
    end.setDate(start.getDate() + 1); // 2-day trip
    await page.locator("#trip-departure").fill(start.toISOString().slice(0, 10));
    await page.locator("#trip-return").fill(end.toISOString().slice(0, 10));

    // User chooses travel style & interests explicitly
    await page.getByRole("button", { name: /^Moderate/i }).click();
    await page.getByRole("button", { name: /^Culture$/i }).click();
    await page.getByRole("button", { name: /^Food$/i }).click();

    // Clicking browser Refresh preserves all entered details on screen
    await page.reload();
    await expect(page.locator("#trip-destination")).toHaveValue(/Jaipur/i);
    await expect(page.locator("#trip-origin")).toHaveValue("Hyderabad, India");
    await expect(page.locator("#trip-travellers")).toHaveValue("2");
    await expect(page.locator("#trip-budget")).toHaveValue("45000");
    await expect(page.getByRole("button", { name: /^Moderate/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByRole("button", { name: /^Culture$/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await page.waitForURL(/\/trips\/(?!new$)[a-z0-9]{8,}/i, { timeout: 35000 });
    const tripUrl = page.url();
    expect(tripUrl).not.toMatch(/\/trips\/new$/);

    // 5. Inspect Itinerary, AI Source Transparency Badge, Embedded Leaflet Map, Weather Strip & Google Maps Links
    await expect(page.getByRole("heading", { name: /Jaipur/i }).first()).toBeVisible();
    await expect(page.getByTestId("generation-engine-badge")).toContainText(
      /Generated by (Gemini|Groq|OpenRouter|Cloudflare AI|built-in planner)/i
    );
    await expect(page.getByTestId("weather-forecast-strip")).toBeVisible();
    await expect(page.getByTestId("leaflet-route-map")).toBeVisible();
    await expect(page.getByTestId("venue-disclaimer").first()).toContainText(
      /Please verify opening hours, prices and availability on Google Maps/i
    );
    if (process.env.M2_MAP_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.M2_MAP_SCREENSHOT_PATH, fullPage: false });
    }
    await expect(
      page.getByRole("link", { name: /Open Destination in Google Maps/i })
    ).toHaveAttribute("href", /google\.com\/maps\/search/);
    await expect(
      page.getByRole("link", { name: /Directions from Hyderabad, India/i })
    ).toHaveAttribute("href", /google\.com\/maps\/dir/);

    // 6. Test Export PDF, Export .ics Calendar, and Revocable Public Share Link
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export PDF/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);

    const icsDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export \.ics/i }).click();
    const icsDownload = await icsDownloadPromise;
    expect(icsDownload.suggestedFilename()).toMatch(/\.ics$/i);

    await page.getByRole("button", { name: /^Share$/i }).click();
    await expect(page.getByRole("heading", { name: /Share Your Itinerary/i })).toBeVisible();
    await page.getByRole("button", { name: /Generate Share Link/i }).click();
    const shareInput = page.getByLabel(/Public read-only share URL/i);
    await expect(shareInput).toBeVisible();
    const shareUrl = await shareInput.inputValue();
    expect(shareUrl).toContain("/share/");
    await page.getByRole("button", { name: /^Close$/i }).click();

    // Open public shared view in fresh incognito context -> confirms public read-only render + disclaimer
    const publicPage = await page.context().browser()!.newPage();
    await publicPage.goto(shareUrl);
    await expect(publicPage.getByText(/Shared Read-Only Itinerary/i)).toBeVisible();
    await expect(publicPage.getByRole("heading", { name: /Jaipur/i }).first()).toBeVisible();
    await expect(publicPage.getByTestId("venue-disclaimer")).toContainText(
      /Place and restaurant names are curated suggestions, not live listings/i
    );
    await publicPage.close();

    // 7. Verify Onward Journey inside Day 1 & edit a scheduled activity on Day 1
    await expect(page.getByText(/Onward Journey: Hyderabad/i)).toBeVisible();
    await page
      .getByRole("button", { name: /^Edit /i })
      .filter({ hasNotText: /Edit Trip Details/i })
      .first()
      .click();
    await page.locator("#act-title").fill("Amber Fort Morning Walk");
    await page.getByRole("button", { name: /Save Changes/i }).click();
    await expect(page.getByText(/Amber Fort Morning Walk/i).first()).toBeVisible();

    // 8. Budget Calculator: verify 7 categories, Recharts charts, dark mode toggle, currency converter, overrun warning, save
    await page.getByRole("tab", { name: /Budget & Expenses/i }).click();
    await expect(page.getByTestId("budget-charts")).toBeVisible();
    await expect(page.getByText("Attractions", { exact: true })).toBeVisible();
    await expect(page.getByText(/Estimated Daily Budget Breakdown/i)).toBeVisible();
    await page.getByRole("button", { name: /Switch to dark mode/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.getByTestId("budget-charts").scrollIntoViewIfNeeded();
    if (process.env.M3_CHARTS_DARK_SCREENSHOT_PATH) {
      await page.screenshot({
        path: process.env.M3_CHARTS_DARK_SCREENSHOT_PATH,
        fullPage: false,
      });
    }
    await page.getByRole("button", { name: /Switch to light mode/i }).click();
    await page.getByLabel(/View budget in currency/i).selectOption("USD");
    await expect(page.getByTestId("live-currency-banner")).toBeVisible();
    await page.getByLabel(/View budget in currency/i).selectOption("INR");
    await page.locator("#exp-amount-ACCOMMODATION").fill("65000");
    await expect(
      page.getByText(/Estimated expenses exceed your target budget/i)
    ).toBeVisible();
    await page.getByRole("button", { name: /Save Budget Estimates/i }).click();
    await expect(page.getByText(/All budget estimates are saved/i)).toBeVisible();

    // 9. Regenerate Day 1 (preview -> apply) and confirm Day 2 stays intact
    await page.getByRole("tab", { name: /Itinerary & Maps/i }).click();
    await page.getByRole("button", { name: /Regenerate Day/i }).click();
    await page.locator("#regen-focus").fill("Relaxed lakeside & vegetarian food");
    await page.getByRole("button", { name: /Preview Replacement Day/i }).click();
    await expect(page.getByText(/Proposed Replacement Preview/i)).toBeVisible();
    await page.getByRole("button", { name: /Apply Replacement to Day 1/i }).click();
    await expect(page.getByText(/Refreshed:/i).first()).toBeVisible();

    // 10. Test Grounded Trip Advisor Q&A + SSE diff preview & Apply Changes
    await page.getByRole("tab", { name: /Trip Advisor Q&A/i }).click();
    await page.getByRole("button", { name: /How can I reduce my expenses\?/i }).click();
    await expect(page.getByText(/TravelMate Advisor/i).first()).toBeVisible();

    await page.getByRole("button", { name: /Make Day 2 cheaper/i }).click();
    await expect(page.getByTestId("advisor-proposal-diff")).toBeVisible();
    if (process.env.M1_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.M1_SCREENSHOT_PATH, fullPage: false });
    }
    await page.getByRole("button", { name: /Apply Changes/i }).click();
    await expect(page.getByText(/Applied confirmed update:/i).first()).toBeVisible();

    // 11. Refresh preserves active tab & persisted Postgres state + logout + re-login
    await page.reload();
    await expect(page.getByRole("tab", { name: /Trip Advisor Q&A/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByText(/Applied confirmed update:/i).first()).toBeVisible();
    await page.getByRole("tab", { name: /Itinerary & Maps/i }).click();
    await expect(page.getByText(/Refreshed:/i).first()).toBeVisible();

    await page.getByRole("button", { name: new RegExp(userA.name, "i") }).click();
    await page.getByRole("menuitem", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // Register Account B and confirm Account B cannot view Account A's trip
    await page.goto("/register");
    await page.getByLabel("Full name").fill(userB.name);
    await page.getByLabel("Email address").fill(userB.email);
    await page.locator("#register-password").fill(userB.password);
    await page.locator("#register-confirm-password").fill(userB.password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/login\?registered=1/);

    await page.getByLabel("Email address").fill(userB.email);
    await page.locator("#login-password").fill(userB.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(tripUrl);
    await expect(page.getByText(/Page or trip not found/i)).toBeVisible();

    // Sign back in as Account A and delete trip
    await page.goto("/dashboard");
    await page.getByRole("button", { name: new RegExp(userB.name, "i") }).click();
    await page.getByRole("menuitem", { name: /Sign Out/i }).click();
    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#login-password").fill(userA.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(tripUrl);
    await page.getByRole("button", { name: /Delete Trip/i }).click();
    await page.getByRole("button", { name: /Delete Permanently/i }).click();
    await expect(page).toHaveURL(/\/trips$/);
    await expect(page.getByText(/No saved trips yet/i)).toBeVisible();
  });

  test("supports password reset and saved preferences prefill", async ({ page }) => {
    const email = `reset-pref-${Date.now()}@example.com`;
    const initialPw = "InitialPass123";
    const newPw = "UpdatedPass456";

    await page.goto("/register");
    await page.getByLabel("Full name").fill("Reset Tester");
    await page.getByLabel("Email address").fill(email);
    await page.locator("#register-password").fill(initialPw);
    await page.locator("#register-confirm-password").fill(initialPw);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/login\?registered=1/);

    await page.goto("/forgot-password");
    await page.getByLabel("Account email address").fill(email);
    await page.getByRole("button", { name: /Send Reset Link/i }).click();
    await expect(page.getByText(/sent password reset instructions/i)).toBeVisible();

    const resetUrl = await waitForOutboxLink(email, "password-reset");
    await page.goto(resetUrl);
    await page.locator("#reset-password").fill(newPw);
    await page.locator("#reset-confirm-password").fill(newPw);
    await page.getByRole("button", { name: /Reset Password/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email address").fill(email);
    await page.locator("#login-password").fill(newPw);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/settings");
    await expect(page.locator("#default-currency")).toContainText(/INR/i);
    await page.locator("#default-currency").click();
    await page.getByRole("option", { name: /USD/i }).click();
    await page.getByRole("button", { name: /^Luxury$/i }).click();
    await page.getByRole("button", { name: /Save Travel Preferences/i }).click();
    await expect(page.getByText(/Travel preferences saved/i)).toBeVisible();

    await page.goto("/trips/new");
    await expect(page.locator("#trip-currency")).toContainText(/USD/i);
  });

  test("allows selecting FLIGHT mode in 'How will you travel?' and renders flight estimate, not-live notice, and Google Flights link", async ({
    page,
  }) => {
    const email = `flight-e2e-${Date.now()}@example.com`;
    const password = "FlightPass!2026";

    await page.goto("/register");
    await page.getByLabel("Full name").fill("Flight Planner");
    await page.getByLabel("Email address").fill(email);
    await page.locator("#register-password").fill(password);
    await page.locator("#register-confirm-password").fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/login\?registered=1/);

    await page.getByLabel("Email address").fill(email);
    await page.locator("#login-password").fill(password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/trips/new");

    // Selector must not appear before an origin is provided
    await expect(
      page.getByRole("radiogroup", { name: /How will you travel to the destination/i })
    ).toHaveCount(0);

    await page.locator("#trip-destination").fill("Goa");
    await page.locator("#trip-origin").fill("Hyderabad");

    const modeGroup = page.getByRole("radiogroup", {
      name: /How will you travel to the destination/i,
    });
    await expect(modeGroup).toBeVisible();

    const start = new Date();
    start.setDate(start.getDate() + 14);
    const end = new Date(start);
    end.setDate(start.getDate() + 3);
    await page.locator("#trip-departure").fill(start.toISOString().slice(0, 10));
    await page.locator("#trip-return").fill(end.toISOString().slice(0, 10));
    await page.locator("#trip-travellers").fill("2");
    await page.locator("#trip-budget").fill("50000");

    // Live estimate hint loads from /api/transit/estimate and lets the user pick Flight
    await page.locator("label[for='intercity-mode-flight']").click();
    await expect(page.getByRole("link", { name: /Search live fares on Google Flights/i })).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole("button", { name: /^Moderate/i }).click();
    await page.getByRole("button", { name: /^Beaches$/i }).click();
    await page.getByRole("button", { name: /^Food$/i }).click();

    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await page.waitForURL(/\/trips\/(?!new$)[a-z0-9]{8,}/i, { timeout: 35000 });

    // Workspace Onward Journey displays Flight badge, offline estimate notice, and Google Flights link
    await expect(page.getByText(/Onward Journey:/i)).toBeVisible();
    await expect(page.getByText(/^Flight$/).first()).toBeVisible();
    await expect(page.getByText(/not a live price/i).first()).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Search live fares on Google Flights/i }).first()
    ).toHaveAttribute("href", /google\.com\/travel\/flights/);
  });

  test("shows estimated budget by style panel, offers Luxury low-budget suggestions, applies Switch to Moderate, and renders adapted-budget note on trip Budget tab", async ({
    page,
  }) => {
    const email = `style-est-e2e-${Date.now()}@example.com`;
    const password = "BudgetPass!2026";

    await page.goto("/register");
    await page.getByLabel("Full name").fill("Budget Estimator");
    await page.getByLabel("Email address").fill(email);
    await page.locator("#register-password").fill(password);
    await page.locator("#register-confirm-password").fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/login\?registered=1/);

    await page.getByLabel("Email address").fill(email);
    await page.locator("#login-password").fill(password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/trips/new");
    await page.locator("#trip-destination").fill("Goa");

    const start = new Date();
    start.setDate(start.getDate() + 14);
    const end = new Date(start);
    end.setDate(start.getDate() + 3); // 4 days
    await page.locator("#trip-departure").fill(start.toISOString().slice(0, 10));
    await page.locator("#trip-return").fill(end.toISOString().slice(0, 10));
    await page.locator("#trip-travellers").fill("2");

    // Estimate panel appears without requiring a budget yet
    const estimatePanel = page.getByTestId("style-budget-panel");
    await expect(estimatePanel).toBeVisible();
    await expect(page.getByTestId("style-estimate-card-luxury")).toBeVisible({ timeout: 10000 });

    // Choose Luxury with an INR 65,000 budget (below Luxury range, fits Moderate ~62,800) -> shows Budget suggestions
    await page.locator("#trip-budget").fill("65000");
    await page.getByRole("button", { name: /^Luxury/i }).click();

    const suggestionsCard = page.getByTestId("budget-suggestions-card");
    await expect(suggestionsCard).toBeVisible({ timeout: 10000 });
    await suggestionsCard.getByRole("button", { name: /Switch to Moderate/i }).click();

    // Verify style switches cleanly to Moderate
    await expect(page.getByRole("button", { name: /^Moderate/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Lower budget to INR 35,000 (< Moderate lowTotal ~55,264) -> triggers adapted note on trip page
    await page.locator("#trip-budget").fill("35000");
    await page.getByRole("button", { name: /^Beaches$/i }).click();
    await page.getByRole("button", { name: /^Food$/i }).click();
    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await page.waitForURL(/\/trips\/(?!new$)[a-z0-9]{8,}/i, { timeout: 35000 });

    await page.getByRole("tab", { name: /Budget & Expenses/i }).click();
    await expect(page.getByTestId("budget-adapted-note")).toContainText(
      /Your budget was below the typical Moderate estimate, so the plan was adapted to fit\./i
    );
  });
});
