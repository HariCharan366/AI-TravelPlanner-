import { describe, expect, it, vi } from "vitest";
import { recommendDestinations } from "@/lib/planner/recommendations";
import { generateSingleDayPreview } from "@/lib/planner/generator";
import { buildGoogleMapsDirectionsUrl, buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import { buildTripShareText, exportTripItineraryPdf } from "@/lib/export/pdf";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import {
  calculateHaversineDistanceMeters,
  formatApproxDistanceLabel,
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import {
  calculateExpectedTravelPlan,
  computeJourneyWindowForTrip,
  estimateStopToStopTransfer,
  searchTransitHubSuggestions,
} from "@/lib/planner/transit-and-costs";

vi.mock("jspdf", () => {
  const saveMock = vi.fn();
  class MockJsPdf {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    setFillColor = vi.fn();
    setDrawColor = vi.fn();
    setLineWidth = vi.fn();
    rect = vi.fn();
    roundedRect = vi.fn();
    line = vi.fn();
    addImage = vi.fn();
    getImageProperties = vi.fn(() => ({ width: 480, height: 320 }));
    setFont = vi.fn();
    setFontSize = vi.fn();
    setTextColor = vi.fn();
    text = vi.fn();
    splitTextToSize = (txt: string) => [txt];
    addPage = vi.fn();
    getNumberOfPages = vi.fn(() => 1);
    setPage = vi.fn();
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
              travelDistanceMeters: 8400,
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
    expect(shareText).toContain("~8.4 km straight-line");
    expect(shareText).toContain("Clean Budget Lodge Zones:");
    expect(shareText).toContain("Famous Local Food:");

    const exported = exportTripItineraryPdf({ trip: tripData, budgetSummary: summary });
    expect(exported.filename).toMatch(/^TravelMate-AI-jaipur.*-2d\.pdf$/);
  });

  it("provides clean low-cost lodge zones, famous food, stop properties, and Haversine distances", () => {
    const gunturGuide = getDestinationLifestyleGuide({
      destinationId: "curated:guntur-india",
      destinationName: "Guntur, Andhra Pradesh, India",
    });
    expect(gunturGuide.stayZones.length).toBeGreaterThanOrEqual(2);
    expect(gunturGuide.stayZones[0]!.zoneName).toMatch(/Arundelpet|Guntur Junction/i);
    expect(gunturGuide.famousDishes.some((d) => /Mirchi Bajji/i.test(d))).toBe(true);

    const genericGuide = getDestinationLifestyleGuide({
      destinationId: "custom:nellore",
      destinationName: "Nellore, Andhra Pradesh",
    });
    expect(genericGuide.stayZones.length).toBeGreaterThanOrEqual(2);
    expect(genericGuide.famousDishes.length).toBeGreaterThanOrEqual(2);

    const templeProps = getActivityProperties({
      googlePlaceId: "curated:guntur-kotappakonda",
      category: "ATTRACTION",
      title: "Kotappakonda (Trikoteswara Swamy Temple)",
    });
    expect(templeProps.subCategory).toMatch(/Temple/i);
    expect(templeProps.walkingLevel).toBeTruthy();

    const meters = calculateHaversineDistanceMeters(16.2997, 80.4365, 16.5734, 80.3575);
    expect(meters).toBeGreaterThan(25000);
    expect(meters).toBeLessThan(40000);
    expect(formatApproxDistanceLabel(meters)).toMatch(/km straight-line/);
    expect(formatApproxDistanceLabel(450)).toBe("~450 m straight-line");
  });

  it("calculates expected Train, Bus, and real destination-specific local transit modes", () => {
    const gunturPlan = calculateExpectedTravelPlan({
      originName: "Vijayawada",
      destinationId: "curated:guntur-india",
      destinationName: "Guntur, Andhra Pradesh, India",
      durationDays: 3,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "BUDGET",
      totalStopDistanceMeters: 38000,
      budgetConstrained: true,
    });

    expect(gunturPlan.approxRoadKmOneWay).toBeGreaterThan(20);
    expect(gunturPlan.approxRoadKmOneWay).toBeLessThan(65);
    expect(gunturPlan.trainEstimate.available).toBe(true);
    expect(gunturPlan.trainEstimate.label).toContain("Guntur Junction");
    expect(gunturPlan.busEstimate.available).toBe(true);
    expect(gunturPlan.busEstimate.label).toContain("NTR Bus Station");
    expect(gunturPlan.existingLocalModes.some((m) => /APSRTC/i.test(m.mode))).toBe(true);
    expect(gunturPlan.unavailableModesNote).toMatch(/no metro rail/i);
    expect(gunturPlan.intercityAllocatedCost).toBeGreaterThan(0);
    expect(gunturPlan.localTransitAllocatedCost).toBeGreaterThan(0);

    const hydPlan = calculateExpectedTravelPlan({
      originName: "Guntur",
      destinationId: "curated:hyderabad-india",
      destinationName: "Hyderabad, Telangana, India",
      durationDays: 2,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
    });
    expect(hydPlan.existingLocalModes.some((m) => /Hyderabad Metro/i.test(m.mode))).toBe(true);

    const sattenapalliMatches = searchTransitHubSuggestions("Sattenapalli");
    expect(sattenapalliMatches.some((m) => /Sattenapalli/i.test(m.fullName))).toBe(true);

    const sapToVja = calculateExpectedTravelPlan({
      originName: "Sattenapalli",
      destinationId: "curated:vijayawada-india",
      destinationName: "Vijayawada, Andhra Pradesh, India",
      durationDays: 3,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
    });
    expect(sapToVja.approxRoadKmOneWay).toBeGreaterThan(35);
    expect(sapToVja.approxRoadKmOneWay).toBeLessThan(95);
    expect(sapToVja.trainEstimate.available).toBe(true);
    expect(sapToVja.busEstimate.available).toBe(true);

    // Journey duration feasibility windows
    const comfortableShort = computeJourneyWindowForTrip({
      approxRoadKmOneWay: 66,
      durationDays: 1,
      travelStyle: "BUDGET",
      hasOrigin: true,
    });
    expect(comfortableShort.feasibilityStatus).toBe("COMFORTABLE");
    expect(comfortableShort.day1ArrivalStartTime).toBe("10:00");
    expect(comfortableShort.lastDayReturnCutoffTime).toBe("18:30");

    const mediumWindow = computeJourneyWindowForTrip({
      approxRoadKmOneWay: 350,
      durationDays: 2,
      travelStyle: "MODERATE",
      hasOrigin: true,
    });
    expect(mediumWindow.day1ArrivalStartTime).toBe("14:30");
    expect(mediumWindow.lastDayReturnCutoffTime).toBe("14:00");

    const farWarning = computeJourneyWindowForTrip({
      approxRoadKmOneWay: 1450,
      durationDays: 1,
      travelStyle: "BUDGET",
      hasOrigin: true,
    });
    expect(farWarning.feasibilityStatus).toBe("NEEDS_FLIGHT_OR_MORE_DAYS");

    // Point-to-point hop calculations
    const walkHop = estimateStopToStopTransfer({
      dayNumber: 1,
      fromTitle: "Stop A",
      toTitle: "Stop B",
      distanceMeters: 600,
      destinationId: "curated:guntur-india",
      destinationName: "Guntur",
      travellersCount: 2,
      travelStyle: "BUDGET",
      currency: "INR",
    });
    expect(walkHop.recommendedMode).toBe("Walk");
    expect(walkHop.estimatedFareInCurrency).toBe(0);

    const busHop = estimateStopToStopTransfer({
      dayNumber: 1,
      fromTitle: "Amaravati Stupa",
      toTitle: "Kondaveedu Fort",
      distanceMeters: 34000,
      destinationId: "curated:guntur-india",
      destinationName: "Guntur",
      travellersCount: 2,
      travelStyle: "BUDGET",
      currency: "INR",
    });
    expect(busHop.roadKm).toBeGreaterThan(35);
    expect(busHop.estimatedFareInCurrency).toBeGreaterThan(0);

    const planWithHops = calculateExpectedTravelPlan({
      originName: "Sattenapalli",
      destinationId: "curated:vijayawada-india",
      destinationName: "Vijayawada",
      durationDays: 2,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      plannedDaysForHops: [
        {
          dayNumber: 1,
          activities: [
            { title: "Kanaka Durga Temple", travelDistanceMeters: null },
            { title: "Undavalli Caves", travelDistanceMeters: 5200 },
          ],
        },
      ],
    });
    expect(planWithHops.stopTransfers).toHaveLength(1);
    expect(planWithHops.totalStopTransfersCost).toBeGreaterThan(0);

    const sapToPondy = calculateExpectedTravelPlan({
      originName: "Sattenapalli, Andhra Pradesh, India",
      destinationId: "curated:pondicherry-india",
      destinationName: "Puducherry (Pondicherry), India",
      durationDays: 3,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "BUDGET",
      budgetConstrained: true,
    });
    expect(sapToPondy.approxRoadKmOneWay).toBeGreaterThan(500);
    expect(sapToPondy.journeyWindow.day1ArrivalStartTime).toBe("14:30");
    expect(sapToPondy.journeyWindow.lastDayReturnCutoffTime).toBe("14:00");
  });
});
