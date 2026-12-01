import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { buildTripIcsContent } from "@/lib/export/ics";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { BudgetCharts } from "@/components/trips/budget-charts";
import { calculateBudgetSummary, calculateDailyBudgetBreakdown } from "@/lib/budget/calculator";

describe("Milestone 3 — Calendar .ics Export, Budget Charts & Dark Mode Toggle", () => {
  it("builds valid RFC 5545 VCALENDAR .ics output with escaped special characters", () => {
    const ics = buildTripIcsContent({
      id: "trip-123",
      title: "Jaipur, Heritage; Escape",
      destinationName: "Jaipur, Rajasthan, India",
      days: [
        {
          id: "d1",
          dayNumber: 1,
          date: "2026-12-10",
          title: "Day 1",
          summary: null,
          practicalTip: null,
          activities: [
            {
              id: "a1",
              dayId: "d1",
              orderIndex: 0,
              period: "MORNING",
              category: "ATTRACTION",
              title: "Amber Fort, Hilltop",
              description: "Visit early;\navoid crowds",
              startTime: "08:30",
              endTime: "10:45",
              durationMinutes: 135,
              estimatedCost: 500,
              costBasis: null,
              travelMinutesFromPrev: null,
              travelDistanceMeters: null,
              googlePlaceId: null,
              sourceType: "CURATED_GUIDE",
              isVerifiedPlace: true,
              cuisineType: null,
              userNotes: null,
            },
          ],
        },
      ],
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("DTSTART:20261210T083000\r\n");
    expect(ics).toContain("DTEND:20261210T104500\r\n");
    expect(ics).toContain("SUMMARY:[Day 1] Amber Fort\\, Hilltop\r\n");
    expect(ics).toContain("DESCRIPTION:Visit early\\;\\navoid crowds");
    expect(ics).toContain("END:VEVENT\r\nEND:VCALENDAR");
  });

  it("renders Recharts BudgetCharts sections cleanly", () => {
    // Recharts ResponsiveContainer expects ResizeObserver in jsdom
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );

    try {
      const summary = calculateBudgetSummary({
        totalBudget: 15000,
        travellersCount: 2,
        currency: "INR",
        expenses: [
          { category: "ACCOMMODATION", estimatedAmount: 4500 },
          { category: "FOOD", estimatedAmount: 3000 },
          { category: "LOCAL_TRANSPORT", estimatedAmount: 2000 },
        ],
      });
      const daily = calculateDailyBudgetBreakdown({
        budgetSummary: summary,
        days: [
          {
            dayNumber: 1,
            date: "2026-12-10",
            title: "Heritage",
            activities: [{ estimatedCost: 500 }],
          },
        ],
      });

      render(<BudgetCharts budgetSummary={summary} dailyBreakdown={daily} />);

      expect(screen.getByTestId("budget-charts")).toBeInTheDocument();
      expect(screen.getByText(/Expense Share by Category/i)).toBeInTheDocument();
      expect(screen.getByText(/Daily Cost Stack/i)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("toggles dark class cleanly in ThemeToggle", () => {
    document.documentElement.classList.remove("dark");
    render(<ThemeToggle />);

    const btn = screen.getByRole("button", { name: /Switch to dark mode/i });
    fireEvent.click(btn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("button", { name: /Switch to light mode/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Switch to light mode/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
