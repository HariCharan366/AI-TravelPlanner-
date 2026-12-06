import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimits } from "@/lib/auth/rate-limit";
import {
  estimateBudgetByStyle,
  getBudgetFitStatus,
  STYLE_ESTIMATE_HIGH_FACTOR,
  STYLE_ESTIMATE_LOW_FACTOR,
  suggestBudgetFixes,
} from "@/lib/budget/style-estimates";
import { convertFromInrEstimate, roundMoney } from "@/lib/budget/calculator";

const { mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mockGetCurrentUser,
}));

import { POST as postBudgetEstimate } from "@/app/api/budget/estimate/route";

describe("Shared Style Budget Estimator & Suggestions (Pure Deterministic)", () => {
  it("produces BUDGET < MODERATE < LUXURY estimates with -12%/+15% bounds, CURATED vs GENERAL confidence, and currency conversion", () => {
    const goaInr = estimateBudgetByStyle({
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });

    expect(goaInr.confidence).toBe("CURATED");
    expect(goaInr.hasOrigin).toBe(false);

    const { BUDGET, MODERATE, LUXURY } = goaInr.estimates;
    expect(BUDGET.estimatedTotal).toBeLessThan(MODERATE.estimatedTotal);
    expect(MODERATE.estimatedTotal).toBeLessThan(LUXURY.estimatedTotal);
    expect(BUDGET.perPersonPerDay).toBeLessThan(MODERATE.perPersonPerDay);
    expect(MODERATE.perPersonPerDay).toBeLessThan(LUXURY.perPersonPerDay);

    expect(MODERATE.lowTotal).toBe(roundMoney(MODERATE.estimatedTotal * STYLE_ESTIMATE_LOW_FACTOR));
    expect(MODERATE.highTotal).toBe(roundMoney(MODERATE.estimatedTotal * STYLE_ESTIMATE_HIGH_FACTOR));
    expect(MODERATE.breakdown.intercityTransport).toBe(0);

    // Same curated inputs in USD convert deterministically using convertFromInrEstimate
    const goaUsd = estimateBudgetByStyle({
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "USD",
    });
    expect(goaUsd.currency).toBe("USD");
    expect(goaUsd.estimates.MODERATE.breakdown.stay).toBe(
      convertFromInrEstimate(5200 * 1 * 3, "USD")
    );

    // Unlisted custom city falls back cleanly to DEFAULT_COST_BASELINE_INR -> GENERAL confidence
    const unlisted = estimateBudgetByStyle({
      destinationName: "Custom Coastal Village XYZ",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });
    expect(unlisted.confidence).toBe("GENERAL");
    expect(unlisted.destinationId).toBeNull();
    expect(unlisted.estimates.MODERATE.estimatedTotal).toBeGreaterThan(0);
  });

  it("scales stay by ceil(travellers / 2) rooms and assigns zero overnight rooms for 1-day trips", () => {
    const twoPax = estimateBudgetByStyle({
      destinationName: "Goa",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });
    const threePax = estimateBudgetByStyle({
      destinationName: "Goa",
      durationDays: 4,
      travellersCount: 3,
      currency: "INR",
    });
    const fourPax = estimateBudgetByStyle({
      destinationName: "Goa",
      durationDays: 4,
      travellersCount: 4,
      currency: "INR",
    });
    const oneDay = estimateBudgetByStyle({
      destinationName: "Goa",
      durationDays: 1,
      travellersCount: 2,
      currency: "INR",
    });

    expect(twoPax.estimates.MODERATE.rooms).toBe(1);
    expect(threePax.estimates.MODERATE.rooms).toBe(2);
    expect(fourPax.estimates.MODERATE.rooms).toBe(2);
    expect(threePax.estimates.MODERATE.breakdown.stay).toBe(
      twoPax.estimates.MODERATE.breakdown.stay * 2
    );
    expect(fourPax.estimates.MODERATE.breakdown.stay).toBe(
      threePax.estimates.MODERATE.breakdown.stay
    );

    expect(oneDay.estimates.MODERATE.nights).toBe(0);
    expect(oneDay.estimates.MODERATE.breakdown.stay).toBe(0);
    expect(twoPax.estimates.MODERATE.estimatedTotal).toBeGreaterThan(
      oneDay.estimates.MODERATE.estimatedTotal
    );
  });

  it("adds intercity transport as its own line only when origin is entered and reflects FLIGHT mode", () => {
    const noOrigin = estimateBudgetByStyle({
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });
    const withTrainOrigin = estimateBudgetByStyle({
      destinationName: "Goa, India",
      originName: "Hyderabad, India",
      intercityTransportMode: "TRAIN",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });
    const withFlightOrigin = estimateBudgetByStyle({
      destinationName: "Goa, India",
      originName: "Hyderabad, India",
      intercityTransportMode: "FLIGHT",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });

    expect(noOrigin.estimates.MODERATE.breakdown.intercityTransport).toBe(0);
    expect(withTrainOrigin.estimates.MODERATE.breakdown.intercityTransport).toBeGreaterThan(0);
    expect(withFlightOrigin.estimates.MODERATE.resolvedIntercityMode).toBe("FLIGHT");
    expect(withFlightOrigin.estimates.MODERATE.breakdown.intercityTransport).toBeGreaterThan(
      withTrainOrigin.estimates.MODERATE.breakdown.intercityTransport
    );
  });

  it("returns empty suggestions when budget fits, and ranked deterministic fixes when below lowTotal", () => {
    const result = estimateBudgetByStyle({
      destinationName: "Goa, India",
      originName: "Hyderabad, India",
      intercityTransportMode: "FLIGHT",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });

    // Comfortably fitting budget
    expect(
      getBudgetFitStatus({
        enteredBudget: result.estimates.MODERATE.estimatedTotal,
        styleEstimate: result.estimates.MODERATE,
      })
    ).toBe("FITS_COMFORTABLY");
    expect(
      suggestBudgetFixes({
        selectedStyle: "MODERATE",
        enteredBudget: result.estimates.MODERATE.estimatedTotal,
        estimates: result.estimates,
        durationDays: 4,
        travellersCount: 2,
        destinationName: "Goa, India",
        originName: "Hyderabad, India",
        intercityTransportMode: "FLIGHT",
        currency: "INR",
      })
    ).toEqual([]);

    // Tight status inside [lowTotal, estimatedTotal)
    expect(
      getBudgetFitStatus({
        enteredBudget: result.estimates.MODERATE.lowTotal,
        styleEstimate: result.estimates.MODERATE,
      })
    ).toBe("TIGHT");

    // Budget way below LUXURY estimate -> triggers ranked fixes with exact payloads
    const lowBudgetForLuxury = result.estimates.MODERATE.estimatedTotal;
    expect(
      getBudgetFitStatus({
        enteredBudget: lowBudgetForLuxury,
        styleEstimate: result.estimates.LUXURY,
      })
    ).toBe("BELOW_ESTIMATE");

    const fixes = suggestBudgetFixes({
      selectedStyle: "LUXURY",
      enteredBudget: lowBudgetForLuxury,
      estimates: result.estimates,
      durationDays: 4,
      travellersCount: 2,
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      originName: "Hyderabad, India",
      intercityTransportMode: "FLIGHT",
      currency: "INR",
      interests: ["Beaches", "Food"],
    });

    expect(fixes.length).toBeGreaterThanOrEqual(3);
    expect(fixes[0]?.id).toBe("switch-style");
    expect(fixes[0]?.applyAction).toMatchObject({
      type: "SET_STYLE",
      value: "MODERATE",
    });

    const daysFix = fixes.find((f) => f.id === "fewer-days");
    expect(daysFix?.applyAction?.type).toBe("SET_DAYS");
    const suggestedDays = Number(daysFix?.applyAction?.value ?? 0);
    expect(suggestedDays).toBeGreaterThanOrEqual(1);
    expect(suggestedDays).toBeLessThan(4);
    // Verify the suggested max days actually fits inside lowTotal
    const reEstimatedAtMaxDays = estimateBudgetByStyle({
      destinationName: "Goa, India",
      originName: "Hyderabad, India",
      intercityTransportMode: "FLIGHT",
      durationDays: suggestedDays,
      travellersCount: 2,
      currency: "INR",
    });
    expect(reEstimatedAtMaxDays.estimates.LUXURY.lowTotal).toBeLessThanOrEqual(lowBudgetForLuxury);

    const raiseFix = fixes.find((f) => f.id === "raise-budget");
    expect(raiseFix?.applyAction).toMatchObject({
      type: "SET_BUDGET",
      value: result.estimates.LUXURY.lowTotal,
    });
  });
});

describe("POST /api/budget/estimate Auth, CSRF, Validation, Rate Limit & Cache Headers", () => {
  beforeEach(() => {
    clearRateLimits();
    mockGetCurrentUser.mockReset();
  });

  afterEach(() => {
    clearRateLimits();
  });

  it("rejects unauthenticated requests with 401 and cross-site requests with 403", async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    const res401 = await postBudgetEstimate(
      new NextRequest("http://localhost:3000/api/budget/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationName: "Goa",
          durationDays: 4,
          travellersCount: 2,
          currency: "INR",
        }),
      })
    );
    expect(res401.status).toBe(401);

    const res403 = await postBudgetEstimate(
      new NextRequest("http://localhost:3000/api/budget/estimate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({
          destinationName: "Goa",
          durationDays: 4,
          travellersCount: 2,
        }),
      })
    );
    expect(res403.status).toBe(403);
  });

  it("validates Zod input (400), enforces rate limit (429), and returns estimates with private cache headers", async () => {
    mockGetCurrentUser.mockResolvedValue({
      id: "user-budget-est-1",
      name: "Test User",
      email: "budget@test.local",
    });

    const badRes = await postBudgetEstimate(
      new NextRequest("http://localhost:3000/api/budget/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationName: "Goa",
          travellersCount: 2,
          // Missing both durationDays and departureDate/returnDate
        }),
      })
    );
    expect(badRes.status).toBe(400);

    const okRes = await postBudgetEstimate(
      new NextRequest("http://localhost:3000/api/budget/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationName: "Goa",
          departureDate: "2026-12-10",
          returnDate: "2026-12-13",
          travellersCount: 2,
          currency: "INR",
          selectedStyle: "LUXURY",
          enteredBudget: 35000,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toContain("private");
    const json = (await okRes.json()) as {
      ok: boolean;
      confidence: string;
      status: string;
      suggestions: Array<{ id: string }>;
      estimates: { LUXURY: { estimatedTotal: number } };
    };
    expect(json.ok).toBe(true);
    expect(json.confidence).toBe("CURATED");
    expect(json.status).toBe("BELOW_ESTIMATE");
    expect(json.suggestions.length).toBeGreaterThanOrEqual(2);

    // Exhaust remaining requests out of 90 per 5-minute window cleanly (badRes + okRes used 2)
    for (let i = 2; i < 90; i += 1) {
      const r = await postBudgetEstimate(
        new NextRequest("http://localhost:3000/api/budget/estimate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            destinationName: "Goa",
            durationDays: 3,
            travellersCount: 2,
          }),
        })
      );
      expect(r.status).toBe(200);
    }

    const limitedRes = await postBudgetEstimate(
      new NextRequest("http://localhost:3000/api/budget/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationName: "Goa",
          durationDays: 3,
          travellersCount: 2,
        }),
      })
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBeTruthy();
  });
});
