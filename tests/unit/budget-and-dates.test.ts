import { describe, expect, it } from "vitest";
import { calculateDurationDays, formatCurrency, parseIsoDateOnly } from "@/lib/utils";
import { calculateBudgetSummary } from "@/lib/budget/calculator";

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
  });
});

describe("Budget summary calculator", () => {
  it("calculates category totals, per-person share, and over-budget detection", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1000,
      travellersCount: 2,
      currency: "USD",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 500 },
        { category: "FOOD", estimatedAmount: 300 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 100 },
        { category: "ACTIVITIES", estimatedAmount: 200 },
        { category: "SHOPPING", estimatedAmount: 50 },
        { category: "MISCELLANEOUS", estimatedAmount: 50 },
      ],
    });

    expect(summary.estimatedTotalCost).toBe(1200);
    expect(summary.perPersonEstimatedCost).toBe(600);
    expect(summary.isOverBudget).toBe(true);
    expect(summary.overBudgetAmount).toBe(200);
    expect(summary.remainingBudget).toBe(-200);
    expect(summary.highestCostDrivers[0]?.category).toBe("ACCOMMODATION");
  });

  it("applies user-edited overrides over generated estimates", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1500,
      travellersCount: 2,
      currency: "EUR",
      expenses: [
        {
          category: "ACCOMMODATION",
          estimatedAmount: 900,
          userEditedAmount: 650,
          isUserOverride: true,
        },
        { category: "FOOD", estimatedAmount: 350 },
      ],
    });

    expect(summary.estimatedTotalCost).toBe(1000);
    expect(summary.isOverBudget).toBe(false);
    expect(summary.remainingBudget).toBe(500);
  });
});
