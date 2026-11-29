import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closePrismaForTests, prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";

vi.mock("@/lib/google/places", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google/places")>();
  return {
    ...actual,
    getPlaceDetails: vi.fn(async (placeId: string) => ({
      placeId,
      name: "Lisbon, Portugal",
      formattedAddress: "Lisbon, Portugal",
      lat: 38.7223,
      lng: -9.1393,
      rating: null,
      userRatingCount: null,
      openingHours: [],
      primaryType: "locality",
      primaryTypeDisplayName: "City",
      priceLevel: null,
      googleMapsUri: "https://maps.google.com/?q=Lisbon",
    })),
    searchPlacesByText: vi.fn(async ({ includedType }: { includedType?: string }) => {
      if (includedType === "restaurant") {
        return [
          {
            placeId: "lisbon-rest-1",
            name: "Time Out Market Lisboa",
            formattedAddress: "Av. 24 de Julho 49, Lisboa",
            lat: 38.707,
            lng: -9.1459,
            rating: 4.5,
            userRatingCount: 15000,
            openingHours: ["Monday: 10:00–00:00"],
            primaryType: "restaurant",
            primaryTypeDisplayName: "Food Court",
            priceLevel: "PRICE_LEVEL_MODERATE",
            googleMapsUri: "https://maps.google.com/?cid=10",
          },
        ];
      }
      return [
        {
          placeId: "lisbon-attr-1",
          name: "Belém Tower",
          formattedAddress: "Av. Brasília, 1400-038 Lisboa",
          lat: 38.6916,
          lng: -9.216,
          rating: 4.6,
          userRatingCount: 25000,
          openingHours: ["Tuesday: 10:00–17:30"],
          primaryType: "tourist_attraction",
          primaryTypeDisplayName: "Historical Landmark",
          priceLevel: null,
          googleMapsUri: "https://maps.google.com/?cid=11",
        },
      ];
    }),
  };
});

vi.mock("@/lib/google/routes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google/routes")>();
  return {
    ...actual,
    computeRouteBetweenCoords: vi.fn(async () => ({
      distanceMeters: 6200,
      durationMinutes: 22,
      travelMode: "TRANSIT" as const,
    })),
  };
});

const parseStructuredMock = vi.fn(async () => ({
  model: "gpt-4o-mini",
  data: {
    tripTitle: "Lisbon Riverfront & History",
    overviewDescription: "A 1-day grounded cultural plan in Lisbon.",
    days: [
      {
        dayNumber: 1,
        title: "Belém & Waterfront Dining",
        summary: "Historic tower visit followed by riverside market lunch.",
        practicalTip: "Purchase tram cards at Cais do Sodre.",
        activities: [
          {
            period: "MORNING" as const,
            category: "ATTRACTION" as const,
            placeId: "lisbon-attr-1",
            title: "Belém Tower",
            description: "Visit the historic riverside tower.",
            startTime: "10:00",
            endTime: "11:45",
            durationMinutes: 105,
            estimatedCost: 18,
            costBasis: "Estimated entry tickets for 2",
            cuisineType: null,
          },
          {
            period: "AFTERNOON" as const,
            category: "RESTAURANT" as const,
            placeId: "lisbon-rest-1",
            title: "Time Out Market Lisboa",
            description: "Casual Portuguese market lunch.",
            startTime: "12:30",
            endTime: "14:00",
            durationMinutes: 90,
            estimatedCost: 46,
            costBasis: "Estimated lunch for 2",
            cuisineType: "Portuguese",
          },
        ],
      },
    ],
    expenses: [
      { category: "ACCOMMODATION" as const, estimatedAmount: 160, notes: "1 night estimate" },
      { category: "FOOD" as const, estimatedAmount: 95, notes: "Meals estimate" },
      { category: "LOCAL_TRANSPORT" as const, estimatedAmount: 22, notes: "Tram/metro estimate" },
      { category: "ACTIVITIES" as const, estimatedAmount: 18, notes: "Entry fee estimate" },
      { category: "SHOPPING" as const, estimatedAmount: 30, notes: "Optional estimate" },
      { category: "MISCELLANEOUS" as const, estimatedAmount: 25, notes: "Buffer estimate" },
    ],
    practicalTips: ["Wear comfortable shoes for cobblestone streets.", "Book popular monuments ahead."],
    excludedExpenses: ["International flights to Lisbon", "Travel insurance"],
  },
}));

vi.mock("@/lib/ai/openai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/openai")>();
  return {
    ...actual,
    parseStructuredWithOpenAI: (...args: unknown[]) => parseStructuredMock(...(args as [])),
  };
});

import { generateAndSaveTrip } from "@/lib/ai/trip-generator";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Trip generation PostgreSQL persistence & idempotency", () => {
  const testEmail = `trip-gen-${Date.now()}@example.com`;
  let userId = "";

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        name: "Trip Generator Test User",
        email: testEmail,
        passwordHash: await hashPassword("Password123!"),
        emailVerifiedAt: new Date(),
      },
    });
    userId = user.id;
  });

  beforeEach(() => {
    parseStructuredMock.mockClear();
  });

  afterAll(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await closePrismaForTests();
  });

  it("persists grounded trip, activities, route times, and deduplicates matching idempotencyKey", async () => {
    const input = {
      destinationName: "Lisbon, Portugal",
      destinationPlaceId: "ChIJO_PkYRozGQ0R0DaQ5L3rAAQ",
      originName: "",
      originPlaceId: "",
      departureDate: "2026-09-10",
      returnDate: "2026-09-10",
      travellersCount: 2,
      totalBudget: 750,
      currency: "EUR" as const,
      travelStyle: "MODERATE" as const,
      interests: ["History" as const, "Food" as const],
      additionalPreferences: "Prefer walkable stops",
      idempotencyKey: `idem-${Date.now()}`,
    };

    const first = await generateAndSaveTrip({ userId, input });
    expect(first.deduplicated).toBe(false);
    expect(parseStructuredMock).toHaveBeenCalledTimes(1);

    const savedTrip = await prisma.trip.findUnique({
      where: { id: first.tripId },
      include: {
        days: { include: { activities: { orderBy: { orderIndex: "asc" } } } },
        expenses: true,
        generationMetadata: true,
      },
    });

    expect(savedTrip).not.toBeNull();
    expect(savedTrip?.days).toHaveLength(1);
    expect(savedTrip?.days[0]?.activities).toHaveLength(2);
    expect(savedTrip?.days[0]?.activities[0]?.googlePlaceId).toBe("lisbon-attr-1");
    expect(savedTrip?.days[0]?.activities[0]?.isVerifiedPlace).toBe(true);
    expect(savedTrip?.days[0]?.activities[1]?.travelMinutesFromPrev).toBe(22);
    expect(savedTrip?.expenses).toHaveLength(6);
    expect(savedTrip?.generationMetadata[0]?.verifiedActivitiesCount).toBe(2);

    // Repeating with same idempotencyKey returns existing trip without calling OpenAI again
    const second = await generateAndSaveTrip({ userId, input });
    expect(second.deduplicated).toBe(true);
    expect(second.tripId).toBe(first.tripId);
    expect(parseStructuredMock).toHaveBeenCalledTimes(1);
  });
});
