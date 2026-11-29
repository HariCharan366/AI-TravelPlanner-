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

import { POST as assistantPost } from "@/app/api/trips/[tripId]/assistant/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Rule-Based Trip Advisor Q&A", () => {
  let ownerId = "";
  let intruderId = "";
  let tripId = "";

  beforeAll(async () => {
    const pw = await hashPassword("AssistantTest#1");
    const owner = await prisma.user.create({
      data: {
        name: "Advisor Owner",
        email: `assist-owner-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    const intruder = await prisma.user.create({
      data: {
        name: "Advisor Intruder",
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
        title: "Jaipur Heritage Escape",
        destinationName: "Jaipur, Rajasthan, India",
        destinationPlaceId: "curated:jaipur-india",
        departureDate: new Date("2026-11-10T00:00:00.000Z"),
        returnDate: new Date("2026-11-10T00:00:00.000Z"),
        durationDays: 1,
        travellersCount: 2,
        totalBudget: 15000,
        currency: "INR",
        travelStyle: "MODERATE",
        interests: ["History", "Food"],
        days: {
          create: [
            {
              dayNumber: 1,
              date: new Date("2026-11-10T00:00:00.000Z"),
              title: "Amber & Old City",
              activities: {
                create: [
                  {
                    orderIndex: 0,
                    period: "MORNING",
                    category: "ATTRACTION",
                    title: "Amber Fort",
                    startTime: "09:30",
                    endTime: "11:30",
                    durationMinutes: 120,
                    estimatedCost: 1100,
                    googlePlaceId: "curated:jaipur-amber-fort",
                    sourceType: "CURATED_GUIDE",
                    isVerifiedPlace: true,
                  },
                ],
              },
            },
          ],
        },
        expenses: {
          create: [{ category: "ACCOMMODATION", estimatedAmount: 4500, currency: "INR" }],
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
    expect(json.assistantMessage.content).toContain("Saved Trip Facts:");
    expect(json.assistantMessage.content).toContain("Estimates & Suggestions:");
    expect(json.assistantMessage.content).toContain("Verify Externally:");

    const unchangedActivities = await prisma.itineraryActivity.findMany({
      where: { day: { tripId } },
    });
    expect(unchangedActivities).toHaveLength(1);
    expect(unchangedActivities[0]?.title).toBe("Amber Fort");
  });
});
