import { describe, expect, it } from "vitest";
import { calculateDurationDays, formatCurrency, parseIsoDateOnly } from "@/lib/utils";
import {
  calculateBudgetSummary,
  calculateDailyBudgetBreakdown,
  convertFromInrEstimate,
} from "@/lib/budget/calculator";

describe("Date and currency utilities", () => {
  it("calculates inclusive trip duration across dates", () => {
    expect(calculateDurationDays("2026-06-10", "2026-06-10")).toBe(1);
    expect(calculateDurationDays("2026-06-10", "2026-06-14")).toBe(5);
  });

  it("throws when return date precedes departure date", () => {
    expect(() => calculateDurationDays("2026-06-14", "2026-06-10")).toThrow(
      /Return date must not be earlier/i
    );
  });

  it("rejects impossible calendar dates", () => {
    expect(() => parseIsoDateOnly("2026-02-30")).toThrow(/Invalid calendar date/i);
  });

  it("formats currencies cleanly and defaults to INR", () => {
    expect(formatCurrency(50000)).toContain("₹");
    expect(formatCurrency(50000)).toContain("50,000");
    expect(formatCurrency(1250, "USD")).toContain("1,250");
    expect(formatCurrency(15000, "JPY")).toContain("15,000");
    expect(convertFromInrEstimate(8400, "USD")).toBe(100);
  });
});

describe("7-Category Budget Summary Calculator", () => {
  it("calculates all 7 categories, per-person share, and over-budget detection", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1000,
      travellersCount: 2,
      currency: "USD",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 450 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 100 },
        { category: "FOOD", estimatedAmount: 250 },
        { category: "ATTRACTIONS", estimatedAmount: 150 },
        { category: "ACTIVITIES", estimatedAmount: 100 },
        { category: "SHOPPING", estimatedAmount: 80 },
        { category: "MISCELLANEOUS", estimatedAmount: 70 },
      ],
    });

    expect(summary.categories).toHaveLength(7);
    expect(summary.estimatedTotalCost).toBe(1200);
    expect(summary.perPersonEstimatedCost).toBe(600);
    expect(summary.isOverBudget).toBe(true);
    expect(summary.budgetStatus).toBe("OVER_BUDGET");
    expect(summary.overBudgetAmount).toBe(200);
    expect(summary.remainingBudget).toBe(-200);
    expect(summary.highestCostDrivers[0]?.category).toBe("ACCOMMODATION");
  });

  it("applies user-edited overrides and computes daily budget breakdown", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1500,
      travellersCount: 2,
      currency: "EUR",
      expenses: [
        {
          category: "ACCOMMODATION",
          estimatedAmount: 900,
          userEditedAmount: 600,
          isUserOverride: true,
        },
        { category: "FOOD", estimatedAmount: 300 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 100 },
      ],
    });

    expect(summary.estimatedTotalCost).toBe(1000);
    expect(summary.isOverBudget).toBe(false);
    expect(summary.budgetStatus).toBe("WITHIN_BUDGET");
    expect(summary.remainingBudget).toBe(500);

    const daily = calculateDailyBudgetBreakdown({
      budgetSummary: summary,
      days: [
        {
          dayNumber: 1,
          date: "2026-09-01",
          title: "Day 1",
          activities: [{ estimatedCost: 40 }, { estimatedCost: 20 }],
        },
        {
          dayNumber: 2,
          date: "2026-09-02",
          title: "Day 2",
          activities: [{ estimatedCost: 10 }],
        },
      ],
    });

    expect(daily).toHaveLength(2);
    expect(daily[0]?.scheduledActivitiesCost).toBe(60);
    expect(daily[0]?.estimatedDayTotal).toBe(560);
  });

  it("avoids double-counting RESTAURANT meals alongside dailyFoodShare", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 5000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 1800 },
        { category: "FOOD", estimatedAmount: 1200 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 900 },
        { category: "ATTRACTIONS", estimatedAmount: 300 },
      ],
    });

    const daily = calculateDailyBudgetBreakdown({
      budgetSummary: summary,
      days: [
        {
          dayNumber: 1,
          date: "2026-11-29",
          title: "Guntur Day 1",
          activities: [
            { estimatedCost: 100, category: "ATTRACTION" },
            { estimatedCost: 300, category: "RESTAURANT" },
          ],
        },
      ],
    });

    expect(daily[0]?.scheduledActivitiesCost).toBe(100);
    expect(daily[0]?.estimatedDayTotal).toBe(4000);
  });
});
