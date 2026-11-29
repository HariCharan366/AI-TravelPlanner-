import { describe, expect, it } from "vitest";
import { validateAndGroundGeneratedTrip, type AiGeneratedTrip } from "@/lib/ai/schemas";
import type { VerifiedPlaceRecord } from "@/lib/google/places";

const MOCK_PLACES: Record<string, VerifiedPlaceRecord> = {
  "place-museum-1": {
    placeId: "place-museum-1",
    name: "Kyoto National Museum",
    formattedAddress: "527 Chayacho, Higashiyama Ward, Kyoto",
    lat: 34.9899,
    lng: 135.7731,
    rating: 4.5,
    userRatingCount: 5200,
    openingHours: ["Tuesday: 09:30–17:00"],
    primaryType: "museum",
    primaryTypeDisplayName: "Museum",
    priceLevel: "PRICE_LEVEL_MODERATE",
    googleMapsUri: "https://maps.google.com/?cid=1",
  },
};

describe("AI Itinerary grounding & schedule validator", () => {
  it("binds valid Place IDs to retrieved Google records and marks unknown Place IDs unverified", () => {
    const aiOutput: AiGeneratedTrip = {
      tripTitle: "Kyoto Heritage Weekend",
      overviewDescription: "Two-day balanced heritage and food itinerary.",
      days: [
        {
          dayNumber: 1,
          title: "Museums & Local Dining",
          summary: "Morning cultural visit followed by lunch.",
          practicalTip: "Arrive at opening time.",
          activities: [
            {
              period: "MORNING",
              category: "ATTRACTION",
              placeId: "place-museum-1",
              title: "AI Renamed Museum Title", // Must be replaced by official retrieved name
              description: "Explore historic artworks and ceramics.",
              startTime: "09:30",
              endTime: "11:30",
              durationMinutes: 120,
              estimatedCost: 14,
              costBasis: "Estimated museum entry for 2",
              cuisineType: null,
            },
            {
              period: "AFTERNOON",
              category: "RESTAURANT",
              placeId: "hallucinated-fake-place-id",
              title: "Invented Bistro",
              description: "Suggested lunch break.",
              startTime: "11:20", // Overlaps previous endTime 11:30
              endTime: "12:30",
              durationMinutes: 70,
              estimatedCost: 40,
              costBasis: "Estimated lunch",
              cuisineType: "Japanese",
            },
          ],
        },
      ],
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 200, notes: "1 night estimate" },
        { category: "FOOD", estimatedAmount: 80, notes: "Meals estimate" },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 20, notes: "Transit estimate" },
        { category: "ACTIVITIES", estimatedAmount: 30, notes: "Museum tickets estimate" },
        { category: "SHOPPING", estimatedAmount: 40, notes: "Souvenirs estimate" },
        { category: "MISCELLANEOUS", estimatedAmount: 25, notes: "Contingency" },
      ],
      practicalTips: ["Carry small yen notes for neighborhood spots."],
      excludedExpenses: ["Intercity rail or airfare"],
    };

    const result = validateAndGroundGeneratedTrip({
      aiTrip: aiOutput,
      departureDate: new Date("2026-10-12T00:00:00.000Z"),
      durationDays: 1,
      placesById: MOCK_PLACES,
    });

    expect(result.verifiedCount).toBe(1);
    expect(result.unverifiedCount).toBe(1);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);

    const first = result.days[0]?.activities[0];
    const second = result.days[0]?.activities[1];
    expect(first?.title).toBe("Kyoto National Museum");
    expect(first?.isVerifiedPlace).toBe(true);
    expect(first?.googlePlaceId).toBe("place-museum-1");

    expect(second?.isVerifiedPlace).toBe(false);
    expect(second?.googlePlaceId).toBeNull();
    expect(second?.sourceType).toBe("UNVERIFIED_SUGGESTION");
    // Overlap must be resolved cleanly
    expect(second?.startTime).toBe("11:45");
  });

  it("throws when AI omits a required trip day", () => {
    const aiOutput: AiGeneratedTrip = {
      tripTitle: "Incomplete Trip",
      overviewDescription: "Missing Day 2.",
      days: [
        {
          dayNumber: 1,
          title: "Day One",
          summary: "Only one day returned.",
          practicalTip: "Bring water.",
          activities: [
            {
              period: "MORNING",
              category: "ATTRACTION",
              placeId: "place-museum-1",
              title: "Kyoto National Museum",
              description: "Visit museum.",
              startTime: "09:30",
              endTime: "11:00",
              durationMinutes: 90,
              estimatedCost: 10,
              costBasis: "Estimate",
              cuisineType: null,
            },
            {
              period: "AFTERNOON",
              category: "RESTAURANT",
              placeId: null,
              title: "Lunch break",
              description: "Casual lunch.",
              startTime: "12:30",
              endTime: "13:30",
              durationMinutes: 60,
              estimatedCost: 25,
              costBasis: "Estimate",
              cuisineType: null,
            },
          ],
        },
      ],
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 200, notes: "Estimate" },
        { category: "FOOD", estimatedAmount: 80, notes: "Estimate" },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 20, notes: "Estimate" },
        { category: "ACTIVITIES", estimatedAmount: 30, notes: "Estimate" },
        { category: "SHOPPING", estimatedAmount: 40, notes: "Estimate" },
        { category: "MISCELLANEOUS", estimatedAmount: 25, notes: "Estimate" },
      ],
      practicalTips: ["Tip one", "Tip two"],
      excludedExpenses: ["Flights", "Insurance"],
    };

    expect(() =>
      validateAndGroundGeneratedTrip({
        aiTrip: aiOutput,
        departureDate: new Date("2026-10-12T00:00:00.000Z"),
        durationDays: 2,
        placesById: MOCK_PLACES,
      })
    ).toThrow(/omitted required Day 2/i);
  });
});
