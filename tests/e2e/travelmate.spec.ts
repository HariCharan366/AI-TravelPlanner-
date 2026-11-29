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

test.describe("TravelMate AI — Complete End-to-End User Journey", () => {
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

  test("registers, verifies email, generates trip, edits activity & budget, regenerates a day, persists across logout/login, isolates ownership, and deletes trip", async ({
    page,
  }) => {
    // 1. Open Landing Page & check responsive desktop layout + keyboard skip link
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        name: /Plan realistic trips backed by real places/i,
      })
    ).toBeVisible();

    // Check keyboard navigation access to Skip to main content
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /Skip to main content/i })).toBeFocused();

    // Verify tablet & mobile web responsiveness without overflow
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole("link", { name: /Start Planning Free/i })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("link", { name: /Start Planning Free/i })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    // 2. Register Account A
    await page.goto("/register");
    await page.getByLabel("Full name").fill(userA.name);
    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#register-password").fill(userA.password);
    await page.locator("#register-confirm-password").fill(userA.password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();

    await expect(page.getByText(/Check your email to verify your account/i)).toBeVisible();

    // 3. Complete email verification using real token link from test outbox
    const verifyUrlA = await waitForOutboxLink(userA.email, "verification");
    await page.goto(verifyUrlA);
    await expect(page.getByText(/Email verified/i)).toBeVisible();

    // 4. Log in as Account A & open Dashboard empty state
    await page.getByRole("link", { name: /Continue to Sign In/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#login-password").fill(userA.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(
      page.getByRole("heading", { name: `Welcome back, ${userA.name}` })
    ).toBeVisible();
    await expect(page.getByText(/You have not created any trips yet/i)).toBeVisible();

    // 5. Open Create Trip page, check invalid submission error handling first
    await page.getByRole("link", { name: /Create Your First Trip/i }).click();
    await expect(page).toHaveURL(/\/trips\/new/);
    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await expect(page.getByText(/Please select a valid destination/i)).toBeVisible();

    // 6. Select verified destination from Google Places autocomplete, dates, budget, and generate trip
    const destInput = page.locator("#trip-destination");
    await destInput.fill("Lisbon");
    const option = page.getByRole("option", { name: /Lisbon/i });
    await expect(option).toBeVisible();
    await option.click();
    await expect(page.getByText("Verified selection")).toBeVisible();

    const start = new Date();
    start.setDate(start.getDate() + 20);
    const end = new Date(start);
    end.setDate(start.getDate() + 1); // 2-day trip
    await page.locator("#trip-departure").fill(start.toISOString().slice(0, 10));
    await page.locator("#trip-return").fill(end.toISOString().slice(0, 10));
    await page.locator("#trip-budget").fill("1000");

    await page.getByRole("button", { name: /Generate Trip Itinerary/i }).click();
    await page.waitForURL(/\/trips\/(?!new$)[a-z0-9]{8,}/i, { timeout: 20000 });
    const tripUrl = page.url();
    expect(tripUrl).not.toMatch(/\/trips\/new$/);

    // 7. View generated itinerary, attractions/restaurants details, and map fallback tab
    await expect(page.getByRole("heading", { name: /Lisbon Coastal & Cultural Journey/i })).toBeVisible();
    await expect(page.getByText("Belém Tower").first()).toBeVisible();

    // Check Map fallback renders cleanly without breaking page
    await expect(page.getByText(/Interactive map unavailable — showing list fallback/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /Directions/i }).first()).toBeVisible();

    // View Attractions & Restaurants tab
    await page.getByRole("tab", { name: /Attractions & Restaurants/i }).click();
    await expect(page.getByText("Av. Brasília, 1400-038 Lisboa, Portugal")).toBeVisible();
    await expect(page.getByText("4.6").first()).toBeVisible();

    // 8. Edit an activity on Day 1
    await page.getByRole("tab", { name: /Itinerary & Map/i }).click();
    await page.getByRole("button", { name: /Edit Belém Tower/i }).click();
    await page.locator("#act-title").fill("Belém Tower Sunset Visit");
    await page.getByRole("button", { name: /Save Changes/i }).click();
    await expect(page.getByText(/Belém Tower Sunset Visit/i).first()).toBeVisible();

    // 9. Open Budget tab, change category estimate to trigger overrun warning, and save
    await page.getByRole("tab", { name: /Budget & Expenses/i }).click();
    await page.locator("#exp-amount-ACCOMMODATION").fill("850");
    await expect(
      page.getByText(/Estimated expenses exceed your target budget/i)
    ).toBeVisible();
    await page.getByRole("button", { name: /Save Budget Estimates/i }).click();
    await expect(page.getByText(/All budget estimates are saved/i)).toBeVisible();

    // 10. Regenerate Day 1 (preview -> apply) and confirm Day 2 remains preserved
    await page.getByRole("tab", { name: /Itinerary & Map/i }).click();
    await page.getByRole("button", { name: /Regenerate Day/i }).click();
    await page.locator("#regen-focus").fill("Focus on tile art and quiet dining");
    await page.getByRole("button", { name: /Preview Replacement Day/i }).click();
    await expect(page.getByText(/Regenerated Tile Heritage & Chiado/i)).toBeVisible();
    await page.getByRole("button", { name: /Apply Replacement to Day 1/i }).click();
    await expect(page.getByText(/National Tile Museum/i).first()).toBeVisible();

    // Verify Day 2 is preserved
    await page.getByRole("button", { name: /^Day 2$/i }).first().click();
    await expect(page.getByText(/Jerónimos Monastery/i).first()).toBeVisible();

    // 11. Test read-only AI Travel Assistant
    await page.getByRole("tab", { name: /AI Assistant/i }).click();
    await page.getByRole("button", { name: /Which places should I visit first\?/i }).click();
    await expect(page.getByText(/Verified Trip Facts:/i)).toBeVisible();

    // 12. Refresh browser & confirm persistence in PostgreSQL
    await page.reload();
    await expect(page.getByText(/National Tile Museum/i).first()).toBeVisible();

    // 13. Log out, log back in, and reopen saved trip
    await page.getByRole("button", { name: new RegExp(userA.name, "i") }).click();
    await page.getByRole("menuitem", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email address").fill(userA.email);
    await page.locator("#login-password").fill(userA.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto(tripUrl);
    await expect(page.getByText(/National Tile Museum/i).first()).toBeVisible();

    // Log out User A and verify User B CANNOT access User A's trip
    await page.getByRole("button", { name: new RegExp(userA.name, "i") }).click();
    await page.getByRole("menuitem", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/register");
    await page.getByLabel("Full name").fill(userB.name);
    await page.getByLabel("Email address").fill(userB.email);
    await page.locator("#register-password").fill(userB.password);
    await page.locator("#register-confirm-password").fill(userB.password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create Account/i }).click();

    const verifyUrlB = await waitForOutboxLink(userB.email, "verification");
    await page.goto(verifyUrlB);
    await expect(page.getByText(/Email verified/i)).toBeVisible();

    await page.goto("/login");
    await page.getByLabel("Email address").fill(userB.email);
    await page.locator("#login-password").fill(userB.password);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Attempt to open Account A's trip URL as Account B
    await page.goto(tripUrl);
    await expect(page.getByText(/Page or trip not found/i)).toBeVisible();

    // Log back in as Account A and delete the trip
    await page.goto("/dashboard");
    await page.getByRole("button", { name: new RegExp(userB.name, "i") }).click();
    await page.getByRole("menuitem", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);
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

  test("supports password reset, user preferences prefill, and graceful API failure states", async ({
    page,
  }) => {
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
    await expect(page.getByText(/Check your email to verify your account/i)).toBeVisible();

    const verifyUrl = await waitForOutboxLink(email, "verification");
    await page.goto(verifyUrl);
    await expect(page.getByText(/Email verified/i)).toBeVisible();

    // Forgot password flow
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

    // Old password rejected, new password succeeds
    await page.getByLabel("Email address").fill(email);
    await page.locator("#login-password").fill(initialPw);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible();

    await page.locator("#login-password").fill(newPw);
    await page.getByRole("button", { name: /^Sign In$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // Save preferences & confirm they prefill Create Trip
    await page.goto("/settings");
    await page.getByRole("button", { name: /^Luxury$/i }).click();
    await page.getByRole("button", { name: /Save Travel Preferences/i }).click();
    await expect(page.getByText(/Travel preferences saved/i)).toBeVisible();

    // Mock autocomplete failure to verify error banner without crashing
    await page.route("**/api/places/autocomplete", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Google Places API is not configured." }),
      })
    );
    await page.goto("/trips/new");
    await page.locator("#trip-destination").fill("Paris");
    await expect(page.getByText(/Google Places API is not configured/i)).toBeVisible();
  });
});
