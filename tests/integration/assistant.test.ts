import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { closePrismaForTests, prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";

let activeUserId: string | null = null;
const usersMap = new Map<
  string,
  { id: string; name: string; email: string; emailVerifiedAt: Date; createdAt: Date }
>();

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentUser: async () => (activeUserId ? usersMap.get(activeUserId) ?? null : null),
  };
});

vi.mock("@/lib/google/places", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google/places")>();
  return {
    ...actual,
    hydratePlacesByIds: vi.fn(async () => ({ placesById: {}, status: "ok" as const })),
  };
});

vi.mock("@/lib/ai/openai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/openai")>();
  return {
    ...actual,
    parseStructuredWithOpenAI: vi.fn(async () => ({
      model: "gpt-4o-mini",
      data: {
        answer:
          "Day 1 has only two spaced stops, so pacing is comfortable. To cut costs, consider reviewing your accommodation estimate in the Budget tab.",
        verifiedFactsReferenced: ["Scheduled stops: Uffizi Gallery (09:30-11:30)"],
        estimatesOrSuggestions: ["Consider swapping to a lower-cost trattoria manually."],
        uncertainties: ["Live restaurant menu pricing is not provided by Google Places."],
      },
    })),
  };
});

import { POST as assistantPost } from "@/app/api/trips/[tripId]/assistant/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Contextual AI Travel Assistant", () => {
  let ownerId = "";
  let intruderId = "";
  let tripId = "";

  beforeAll(async () => {
    const pw = await hashPassword("AssistantTest#1");
    const owner = await prisma.user.create({
      data: {
        name: "Assistant Owner",
        email: `assist-owner-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    const intruder = await prisma.user.create({
      data: {
        name: "Assistant Intruder",
        email: `assist-intruder-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    ownerId = owner.id;
    intruderId = intruder.id;
    usersMap.set(ownerId, owner as never);
    usersMap.set(intruderId, intruder as never);

    const trip = await prisma.trip.create({
      data: {
        userId: ownerId,
        title: "Florence Art Escape",
        destinationName: "Florence, Italy",
        destinationPlaceId: "ChIJrdbSgKZWKhMRAyrH7xd51ZM",
        departureDate: new Date("2026-11-10T00:00:00.000Z"),
        returnDate: new Date("2026-11-10T00:00:00.000Z"),
        durationDays: 1,
        travellersCount: 2,
        totalBudget: 600,
        currency: "EUR",
        travelStyle: "MODERATE",
        interests: ["History", "Food"],
        days: {
          create: [
            {
              dayNumber: 1,
              date: new Date("2026-11-10T00:00:00.000Z"),
              title: "Uffizi & Oltrarno",
              activities: {
                create: [
                  {
                    orderIndex: 0,
                    period: "MORNING",
                    category: "ATTRACTION",
                    title: "Uffizi Gallery",
                    startTime: "09:30",
                    endTime: "11:30",
                    durationMinutes: 120,
                    estimatedCost: 40,
                    googlePlaceId: "uffizi-1",
                    sourceType: "GOOGLE_PLACE",
                    isVerifiedPlace: true,
                  },
                ],
              },
            },
          ],
        },
        expenses: {
          create: [{ category: "ACCOMMODATION", estimatedAmount: 220, currency: "EUR" }],
        },
      },
    });
    tripId = trip.id;
  });

  afterAll(async () => {
    if (ownerId) await prisma.user.delete({ where: { id: ownerId } }).catch(() => {});
    if (intruderId) await prisma.user.delete({ where: { id: intruderId } }).catch(() => {});
    await closePrismaForTests();
  });

  it("answers in read-only mode without altering itinerary or budget and enforces ownership", async () => {
    activeUserId = intruderId;
    const forbidden = await assistantPost(
      new NextRequest("http://localhost/api/trips/id/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: "Is this itinerary too busy?" }),
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(forbidden.status).toBe(404);

    activeUserId = ownerId;
    const okRes = await assistantPost(
      new NextRequest("http://localhost/api/trips/id/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: "Is this itinerary too busy?" }),
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as {
      assistantMessage: { content: string };
      structured: { uncertainties: string[] };
    };
    expect(json.assistantMessage.content).toContain("Verified Trip Facts");
    expect(json.assistantMessage.content).toContain("Estimates & Recommendations");
    expect(json.assistantMessage.content).toContain("Uncertainties / Verify Locally");

    // Verify trip data was NOT modified
    const unchangedActivities = await prisma.itineraryActivity.findMany({
      where: { day: { tripId } },
    });
    expect(unchangedActivities).toHaveLength(1);
    expect(unchangedActivities[0]?.title).toBe("Uffizi Gallery");
  });
});
