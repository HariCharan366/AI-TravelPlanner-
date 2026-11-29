import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let activeUserId: string | null = null;
const usersById = new Map<
  string,
  { id: string; name: string; email: string; emailVerifiedAt: Date; createdAt: Date }
>();

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentUser: async () => (activeUserId ? usersById.get(activeUserId) ?? null : null),
  };
});

vi.mock("@/lib/google/places", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google/places")>();
  return {
    ...actual,
    getPlaceDetails: vi.fn(async (placeId: string) => ({
      placeId,
      name: "Rome, Italy",
      formattedAddress: "Rome, Italy",
      lat: 41.9028,
      lng: 12.4964,
      rating: null,
      userRatingCount: null,
      openingHours: [],
      primaryType: "locality",
      primaryTypeDisplayName: "City",
      priceLevel: null,
      googleMapsUri: null,
    })),
    searchPlacesByText: vi.fn(async () => [
      {
        placeId: "rome-fresh-place",
        name: "Borghese Gallery",
        formattedAddress: "Piazzale Scipione Borghese 5, Roma",
        lat: 41.9142,
        lng: 12.4922,
        rating: 4.7,
        userRatingCount: 12000,
        openingHours: ["Tuesday: 09:00–19:00"],
        primaryType: "museum",
        primaryTypeDisplayName: "Museum",
        priceLevel: null,
        googleMapsUri: "https://maps.google.com/?cid=55",
      },
    ]),
    hydratePlacesByIds: vi.fn(async () => ({ placesById: {}, status: "ok" as const })),
  };
});

vi.mock("@/lib/google/routes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/google/routes")>();
  return {
    ...actual,
    computeRouteBetweenCoords: vi.fn(async () => null),
  };
});

vi.mock("@/lib/ai/openai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/openai")>();
  return {
    ...actual,
    parseStructuredWithOpenAI: vi.fn(async () => ({
      model: "gpt-4o-mini",
      data: {
        day: {
          dayNumber: 1,
          title: "Regenerated Art & Park Morning",
          summary: "Fresh Day 1 alternative focusing on Villa Borghese.",
          practicalTip: "Book timed gallery tickets ahead.",
          activities: [
            {
              period: "MORNING" as const,
              category: "ATTRACTION" as const,
              placeId: "rome-fresh-place",
              title: "Borghese Gallery",
              description: "Explore sculptures and paintings.",
              startTime: "09:00",
              endTime: "11:00",
              durationMinutes: 120,
              estimatedCost: 25,
              costBasis: "Estimated entry",
              cuisineType: null,
            },
            {
              period: "AFTERNOON" as const,
              category: "RESTAURANT" as const,
              placeId: null,
              title: "Parkside Cafe Lunch",
              description: "Casual light lunch nearby.",
              startTime: "12:15",
              endTime: "13:15",
              durationMinutes: 60,
              estimatedCost: 30,
              costBasis: "Estimated lunch",
              cuisineType: "Italian",
            },
          ],
        },
        warnings: [],
      },
    })),
  };
});

import { closePrismaForTests, prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { GET as tripGet, PATCH as tripPatch, DELETE as tripDelete } from "@/app/api/trips/[tripId]/route";
import { POST as addActivityPost } from "@/app/api/trips/[tripId]/activities/route";
import { PATCH as patchActivity, DELETE as deleteActivity } from "@/app/api/trips/[tripId]/activities/[activityId]/route";
import { PUT as reorderPut } from "@/app/api/trips/[tripId]/activities/reorder/route";
import { PATCH as expensesPatch } from "@/app/api/trips/[tripId]/expenses/route";
import { POST as regenDayPost } from "@/app/api/trips/[tripId]/days/[dayId]/regenerate/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function makeReq(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe.skipIf(!hasDatabase)("Saved trip management, ownership & day regeneration", () => {
  let userAId = "";
  let userBId = "";
  let tripId = "";
  let day1Id = "";
  let day2Id = "";

  beforeAll(async () => {
    const pw = await hashPassword("StrongPass123!");
    const uA = await prisma.user.create({
      data: {
        name: "Owner User A",
        email: `owner-a-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    const uB = await prisma.user.create({
      data: {
        name: "Other User B",
        email: `other-b-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    userAId = uA.id;
    userBId = uB.id;
    usersById.set(uA.id, uA as never);
    usersById.set(uB.id, uB as never);

    const createdTrip = await prisma.trip.create({
      data: {
        userId: userAId,
        title: "Rome Two-Day Plan",
        destinationName: "Rome, Italy",
        destinationPlaceId: "ChIJu46S-ZZhLxMROG5lkwZ3D7k",
        departureDate: new Date("2026-10-01T00:00:00.000Z"),
        returnDate: new Date("2026-10-02T00:00:00.000Z"),
        durationDays: 2,
        travellersCount: 2,
        totalBudget: 900,
        currency: "EUR",
        travelStyle: "MODERATE",
        interests: ["History", "Food"],
        days: {
          create: [
            {
              dayNumber: 1,
              date: new Date("2026-10-01T00:00:00.000Z"),
              title: "Original Day 1",
              activities: {
                create: [
                  {
                    orderIndex: 0,
                    period: "MORNING",
                    category: "ATTRACTION",
                    title: "Colosseum Tour",
                    startTime: "09:00",
                    endTime: "11:00",
                    durationMinutes: 120,
                    estimatedCost: 40,
                    sourceType: "UNVERIFIED_SUGGESTION",
                    isVerifiedPlace: false,
                  },
                ],
              },
            },
            {
              dayNumber: 2,
              date: new Date("2026-10-02T00:00:00.000Z"),
              title: "Preserved Day 2",
              activities: {
                create: [
                  {
                    orderIndex: 0,
                    period: "MORNING",
                    category: "ATTRACTION",
                    title: "Trastevere Morning Walk",
                    startTime: "09:30",
                    endTime: "11:30",
                    durationMinutes: 120,
                    estimatedCost: 0,
                    sourceType: "UNVERIFIED_SUGGESTION",
                    isVerifiedPlace: false,
                  },
                ],
              },
            },
          ],
        },
        expenses: {
          create: [
            { category: "ACCOMMODATION", estimatedAmount: 400, currency: "EUR" },
            { category: "FOOD", estimatedAmount: 200, currency: "EUR" },
            { category: "LOCAL_TRANSPORT", estimatedAmount: 50, currency: "EUR" },
            { category: "ACTIVITIES", estimatedAmount: 100, currency: "EUR" },
            { category: "SHOPPING", estimatedAmount: 50, currency: "EUR" },
            { category: "MISCELLANEOUS", estimatedAmount: 50, currency: "EUR" },
          ],
        },
      },
      include: { days: { orderBy: { dayNumber: "asc" } } },
    });

    tripId = createdTrip.id;
    day1Id = createdTrip.days[0]!.id;
    day2Id = createdTrip.days[1]!.id;
  });

  beforeEach(() => {
    activeUserId = userAId;
  });

  afterAll(async () => {
    if (userAId) await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    if (userBId) await prisma.user.delete({ where: { id: userBId } }).catch(() => {});
    await closePrismaForTests();
  });

  it("blocks another account (User B) from reading, editing, or deleting User A's trip", async () => {
    activeUserId = userBId;

    const getRes = await tripGet(makeReq("http://localhost/api/trips/id", "GET"), {
      params: Promise.resolve({ tripId }),
    });
    expect(getRes.status).toBe(404);

    const patchRes = await tripPatch(
      makeReq("http://localhost/api/trips/id", "PATCH", { title: "Hijacked" }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(patchRes.status).toBe(404);

    const expRes = await expensesPatch(
      makeReq("http://localhost/api/trips/id/expenses", "PATCH", {
        expenses: [{ category: "FOOD", userEditedAmount: 1 }],
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(expRes.status).toBe(404);

    const delRes = await tripDelete(makeReq("http://localhost/api/trips/id", "DELETE"), {
      params: Promise.resolve({ tripId }),
    });
    expect(delRes.status).toBe(404);
  });

  it("supports adding, editing, reordering, deleting activities and recalculating budget", async () => {
    const addRes = await addActivityPost(
      makeReq("http://localhost/api/trips/id/activities", "POST", {
        dayId: day1Id,
        period: "AFTERNOON",
        category: "RESTAURANT",
        title: "Gelato Break",
        startTime: "15:00",
        endTime: "15:45",
        durationMinutes: 45,
        estimatedCost: 12,
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(addRes.status).toBe(201);
    const addedJson = (await addRes.json()) as { activity: { id: string } };
    const newActId = addedJson.activity.id;

    const editRes = await patchActivity(
      makeReq("http://localhost/api/trips/id/activities/aid", "PATCH", {
        title: "Artisan Gelato Break",
        estimatedCost: 15,
      }),
      { params: Promise.resolve({ tripId, activityId: newActId }) }
    );
    expect(editRes.status).toBe(200);

    const day1Activities = await prisma.itineraryActivity.findMany({
      where: { dayId: day1Id },
      orderBy: { orderIndex: "asc" },
    });
    expect(day1Activities).toHaveLength(2);
    const reversedIds = [...day1Activities].reverse().map((a) => a.id);

    const reorderRes = await reorderPut(
      makeReq("http://localhost/api/trips/id/activities/reorder", "PUT", {
        dayId: day1Id,
        orderedActivityIds: reversedIds,
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(reorderRes.status).toBe(200);

    const delActRes = await deleteActivity(
      makeReq("http://localhost/api/trips/id/activities/aid", "DELETE"),
      { params: Promise.resolve({ tripId, activityId: newActId }) }
    );
    expect(delActRes.status).toBe(200);

    // Budget update detects overrun
    const expRes = await expensesPatch(
      makeReq("http://localhost/api/trips/id/expenses", "PATCH", {
        expenses: [{ category: "ACCOMMODATION", userEditedAmount: 650, notes: "Upgraded hotel" }],
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(expRes.status).toBe(200);
    const expJson = (await expRes.json()) as {
      budgetSummary: { isOverBudget: boolean; estimatedTotalCost: number; overBudgetAmount: number };
    };
    expect(expJson.budgetSummary.estimatedTotalCost).toBe(1100);
    expect(expJson.budgetSummary.isOverBudget).toBe(true);
    expect(expJson.budgetSummary.overBudgetAmount).toBe(200);
  });

  it("regenerates Day 1 in preview and apply modes while preserving Day 2 untouched", async () => {
    const previewRes = await regenDayPost(
      makeReq("http://localhost/api/trips/id/days/day1/regenerate", "POST", {
        mode: "preview",
        focusNote: "Prefer art museums",
      }),
      { params: Promise.resolve({ tripId, dayId: day1Id }) }
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as {
      applied: boolean;
      previewDay: {
        title: string;
        activities: Array<{
          period: string;
          category: string;
          title: string;
          description: string;
          startTime: string;
          endTime: string;
          durationMinutes: number;
          estimatedCost: number;
          costBasis: string;
          googlePlaceId: string | null;
          sourceType: "GOOGLE_PLACE" | "UNVERIFIED_SUGGESTION";
          isVerifiedPlace: boolean;
          cuisineType: string | null;
        }>;
      };
    };
    expect(previewJson.applied).toBe(false);
    expect(previewJson.previewDay.title).toBe("Regenerated Art & Park Morning");

    // Verify Day 1 in DB was NOT changed yet by preview
    const day1BeforeApply = await prisma.itineraryDay.findUnique({ where: { id: day1Id } });
    expect(day1BeforeApply?.title).toBe("Original Day 1");

    // Apply replacement
    const applyRes = await regenDayPost(
      makeReq("http://localhost/api/trips/id/days/day1/regenerate", "POST", {
        mode: "apply",
        proposedDay: previewJson.previewDay,
      }),
      { params: Promise.resolve({ tripId, dayId: day1Id }) }
    );
    expect(applyRes.status).toBe(200);

    const day1After = await prisma.itineraryDay.findUnique({
      where: { id: day1Id },
      include: { activities: true },
    });
    const day2After = await prisma.itineraryDay.findUnique({
      where: { id: day2Id },
      include: { activities: true },
    });

    expect(day1After?.title).toBe("Regenerated Art & Park Morning");
    expect(day1After?.activities[0]?.googlePlaceId).toBe("rome-fresh-place");
    expect(day2After?.title).toBe("Preserved Day 2");
    expect(day2After?.activities[0]?.title).toBe("Trastevere Morning Walk");
  });
});
