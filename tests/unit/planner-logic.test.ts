import { describe, expect, it, vi } from "vitest";
import { recommendDestinations } from "@/lib/planner/recommendations";
import { generateSingleDayPreview } from "@/lib/planner/generator";
import { buildGoogleMapsDirectionsUrl, buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import { buildTripShareText, exportTripItineraryPdf } from "@/lib/export/pdf";
import { calculateBudgetSummary } from "@/lib/budget/calculator";

vi.mock("jspdf", () => {
  const saveMock = vi.fn();
  class MockJsPdf {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    setFillColor = vi.fn();
    rect = vi.fn();
    setFont = vi.fn();
    setFontSize = vi.fn();
    setTextColor = vi.fn();
    text = vi.fn();
    splitTextToSize = (txt: string) => [txt];
    addPage = vi.fn();
    save = saveMock;
  }
  return { jsPDF: MockJsPdf };
});

describe("Free Planner Engine — Recommendations, Day Scheduling, Google Maps Links & PDF Export", () => {
  it("scores destination recommendations based on budget, interests, duration, and style", () => {
    const recs = recommendDestinations({
      totalBudget: 35000,
      currency: "INR",
      durationDays: 3,
      travellersCount: 2,
      travelStyle: "BUDGET",
      interests: ["History", "Architecture", "Culture"],
      additionalPreferences: "Prefer vegetarian restaurants",
    });

    expect(recs.length).toBeGreaterThanOrEqual(3);
    const first = recs[0]!;
    expect(first.matchScore).toBeGreaterThan(50);
    expect(first.reasons.length).toBeGreaterThanOrEqual(2);
    expect(first.currency).toBe("INR");
    expect(["FITS_COMFORTABLY", "CLOSE_FIT", "OVER_BUDGET"]).toContain(first.budgetFit);
  });

  it("generates single-day alternatives without repeating used places", () => {
    const res = generateSingleDayPreview({
      destinationName: "Jaipur, Rajasthan, India",
      destinationPlaceId: "curated:jaipur-india",
      dayNumber: 2,
      date: new Date("2026-11-12T00:00:00.000Z"),
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["History", "Architecture", "Photography"],
      existingUsedRefs: ["curated:jaipur-amber-fort"],
      focusNote: "Prefer relaxed pace and vegetarian dining",
    });

    expect(res.day.activities.length).toBeGreaterThanOrEqual(3);
    const refs = res.day.activities.map((a) => a.googlePlaceId).filter(Boolean);
    expect(refs).not.toContain("curated:jaipur-amber-fort");
  });

  it("builds standard Google Maps search and directions links without API keys", () => {
    const searchUrl = buildGoogleMapsSearchUrl("Amber Fort Jaipur");
    expect(searchUrl).toContain("https://www.google.com/maps/search/");
    expect(searchUrl).toContain("api=1");
    expect(searchUrl).toContain("Amber+Fort+Jaipur");

    const dirUrl = buildGoogleMapsDirectionsUrl({
      origin: "Hyderabad, India",
      destination: "Jaipur, India",
    });
    expect(dirUrl).toContain("https://www.google.com/maps/dir/");
    expect(dirUrl).toContain("origin=Hyderabad");
    expect(dirUrl).toContain("destination=Jaipur");
  });

  it("formats shareable itinerary summary and exports PDF cleanly", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 30000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 10000 },
        { category: "FOOD", estimatedAmount: 5000 },
      ],
    });

    const tripData = {
      id: "trip-demo",
      title: "Jaipur 2-Day Heritage Plan",
      destinationName: "Jaipur, Rajasthan, India",
      destinationPlaceId: "curated:jaipur-india",
      originName: "Delhi",
      departureDate: "2026-12-01",
      returnDate: "2026-12-02",
      durationDays: 2,
      travellersCount: 2,
      totalBudget: 30000,
      currency: "INR",
      travelStyle: "MODERATE" as const,
      interests: ["History", "Culture"],
      additionalPreferences: null,
      overviewDescription: "Heritage overview",
      status: "SAVED",
      practicalTips: ["Confirm monument counter hours directly."],
      excludedExpenses: ["Intercity rail/flights"],
      days: [
        {
          id: "d1",
          dayNumber: 1,
          date: "2026-12-01",
          title: "Old City & Amber",
          summary: "Historic landmarks",
          practicalTip: "Start early.",
          activities: [
            {
              id: "a1",
              dayId: "d1",
              orderIndex: 0,
              period: "MORNING" as const,
              category: "ATTRACTION" as const,
              title: "Amber Fort",
              description: "Hilltop fort exploration",
              startTime: "09:00",
              endTime: "11:30",
              durationMinutes: 150,
              estimatedCost: 1100,
              costBasis: "Estimated monument entry",
              googlePlaceId: "curated:jaipur-amber-fort",
              sourceType: "CURATED_GUIDE" as const,
              isVerifiedPlace: true,
              cuisineType: null,
              userNotes: null,
            },
          ],
        },
      ],
      notes: [{ id: "n1", title: "Pack list", content: "Sunscreen and walking shoes", createdAt: "2026-11-29T00:00:00Z" }],
      assistantMessages: [],
    };

    const shareText = buildTripShareText({ trip: tripData, budgetSummary: summary });
    expect(shareText).toContain("Jaipur 2-Day Heritage Plan");
    expect(shareText).toContain("Amber Fort");

    const exported = exportTripItineraryPdf({ trip: tripData, budgetSummary: summary });
    expect(exported.filename).toMatch(/^TravelMate-AI-jaipur.*-2d\.pdf$/);
  });
});
