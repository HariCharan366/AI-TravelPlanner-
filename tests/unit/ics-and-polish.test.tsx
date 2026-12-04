import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { buildTripIcsContent } from "@/lib/export/ics";
import { buildTripItineraryPdfDoc, buildTripShareText, toPdfSafeText } from "@/lib/export/pdf";
import { CURATED_VENUE_DISCLAIMER_TEXT } from "@/lib/planner/dining-archetypes";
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
    expect(ics).toContain("Please verify opening hours\\, prices and availability on Google Maps");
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

  it("normalizes Rupee symbol, arrows, and non-WinAnsi Unicode cleanly in PDF text", () => {
    const raw = "Sattenapalli ↔ Goa · Target ₹50,000.00 — Train → Fort Aguada (28°C)";
    const safe = toPdfSafeText(raw);
    expect(safe).toBe(
      "Sattenapalli <-> Goa | Target INR 50,000.00 - Train -> Fort Aguada (28 degC)"
    );
    expect(safe).not.toContain("₹");
    expect(safe).not.toContain("¹");
  });

  it("generates a real multi-section jsPDF document with embedded PNG photo and zero glyph artifacts", () => {
    const tinyPngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQzwAEjFAMAAZAAQKlK/QAAAAASUVORK5CYII=";
    const summary = calculateBudgetSummary({
      totalBudget: 50000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 15000 },
        { category: "FOOD", estimatedAmount: 8000 },
      ],
    });

    const { doc, filename, pageCount } = buildTripItineraryPdfDoc({
      trip: {
        id: "goa-pdf-1",
        title: "Goa 3-Day Culture Plan",
        destinationName: "Goa, India",
        destinationPlaceId: "curated:goa-india",
        originName: "Sattenapalli, Andhra Pradesh, India",
        departureDate: "2026-12-02",
        returnDate: "2026-12-04",
        durationDays: 3,
        travellersCount: 2,
        totalBudget: 50000,
        currency: "INR",
        travelStyle: "MODERATE",
        interests: ["History", "Culture", "Food"],
        additionalPreferences: null,
        overviewDescription: "Coastal heritage churches, forts, and spice markets.",
        status: "GENERATED",
        practicalTips: ["Carry sun protection and hydration."],
        excludedExpenses: [],
        days: [
          {
            id: "d1",
            dayNumber: 1,
            date: "2026-12-02",
            title: "Portuguese Heritage & Coastal Forts",
            summary: "Balanced heritage circuit with sunset fort views.",
            practicalTip: "Dress modestly inside Old Goa churches.",
            activities: [
              {
                id: "a1",
                dayId: "d1",
                orderIndex: 0,
                period: "MORNING",
                category: "ATTRACTION",
                title: "Fontainhas Heritage Quarter & Panaji Riverside Walk",
                description: "Explore pastel-painted Latin Quarter lanes and chapels.",
                startTime: "08:30",
                endTime: "11:00",
                durationMinutes: 150,
                estimatedCost: 500,
                costBasis: "Local walking tour",
                travelMinutesFromPrev: null,
                travelDistanceMeters: 8400,
                googlePlaceId: "curated:goa-fontainhas",
                sourceType: "CURATED_GUIDE",
                isVerifiedPlace: true,
                cuisineType: null,
                userNotes: null,
              },
            ],
          },
        ],
        notes: [{ id: "n1", title: "Camera", content: "Bring wide lens", createdAt: "2026-12-01" }],
        assistantMessages: [],
      },
      budgetSummary: summary,
      placePhotos: [
        {
          title: "Fontainhas Heritage Quarter & Panaji Riverside Walk",
          caption: "Fontainhas (Panaji) (Wikipedia)",
          dataUrl: tinyPngDataUrl,
          imageFormat: "PNG",
          attribution: "Photo via Wikimedia / Wikipedia",
        },
      ],
    });

    const dataUri = doc.output("datauristring");
    const rawPdfText = doc.output();
    expect(filename).toBe("TravelMate-AI-goa-india-3d.pdf");
    expect(pageCount).toBeGreaterThanOrEqual(1);
    expect(dataUri.startsWith("data:application/pdf")).toBe(true);
    expect(rawPdfText).toContain("%PDF-");
    expect(rawPdfText).toContain("TravelMate AI Smart Itinerary");
    expect(rawPdfText).toContain("INR 50,000");
    expect(rawPdfText).not.toContain("₹");
    expect(rawPdfText).toContain("curated suggestions");
    expect(rawPdfText).toContain("Google Maps before you go.");

    const shareSummary = buildTripShareText({
      trip: {
        id: "trip-goa-1",
        title: "Goa Coastal Trip",
        destinationName: "Goa, India",
        destinationPlaceId: "curated:goa-india",
        originName: "Hyderabad",
        departureDate: "2026-12-10",
        returnDate: "2026-12-12",
        durationDays: 3,
        travellersCount: 2,
        totalBudget: 50000,
        currency: "INR",
        travelStyle: "MODERATE",
        interests: ["Beaches", "Food"],
        additionalPreferences: null,
        overviewDescription: null,
        status: "GENERATED",
        excludedExpenses: [],
        practicalTips: [],
        days: [],
        notes: [],
        assistantMessages: [],
      },
      budgetSummary: summary,
    });
    expect(shareSummary).toContain(CURATED_VENUE_DISCLAIMER_TEXT);
  });
});
