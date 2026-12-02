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
import { POST as assistantApplyPost } from "@/app/api/trips/[tripId]/assistant/apply/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Rule-Based Trip Advisor Q&A", () => {
  let ownerId = "";
  let intruderId = "";
  let tripId = "";
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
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
    process.env = { ...savedEnv };
    if (ownerId) await prisma.user.delete({ where: { id: ownerId } }).catch(() => { });
    if (intruderId) await prisma.user.delete({ where: { id: intruderId } }).catch(() => { });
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

  it("streams SSE diff proposals without mutating until applied, enforces ownership on /apply, and updates itinerary when confirmed", async () => {
    activeUserId = ownerId;
    const streamRes = await assistantPost(
      new NextRequest("http://localhost/api/trips/id/assistant", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
        },
        body: JSON.stringify({ question: "Make Day 1 cheaper", stream: true }),
      }),
      { params: Promise.resolve({ tripId }) }
    );

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await streamRes.text();
    expect(sseText).toContain('"type":"delta"');
    expect(sseText).toContain('"type":"done"');

    const doneLine = sseText
      .split("\n\n")
      .map((frame) => frame.trim())
      .find((frame) => frame.includes('"type":"done"'));
    expect(doneLine).toBeDefined();
    const donePayload = JSON.parse(doneLine!.replace(/^data:\s*/, "")) as {
      proposal?: {
        summary: string;
        estimatedBudgetDelta: number;
        operations: Array<{ op: string; activityId?: string; newEstimatedCost?: number }>;
      } | null;
    };

    expect(donePayload.proposal).toBeTruthy();
    expect(donePayload.proposal!.estimatedBudgetDelta).toBeLessThan(0);

    // Still unapplied in DB before explicit confirmation
    const beforeApply = await prisma.itineraryActivity.findFirst({
      where: { day: { tripId } },
    });
    expect(Number(beforeApply?.estimatedCost)).toBe(1100);

    // Non-owner cannot apply proposal
    activeUserId = intruderId;
    const blockedApply = await assistantApplyPost(
      new NextRequest("http://localhost/api/trips/id/assistant/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposal: donePayload.proposal }),
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(blockedApply.status).toBe(404);

    // Owner confirms & applies diff
    activeUserId = ownerId;
    const appliedRes = await assistantApplyPost(
      new NextRequest("http://localhost/api/trips/id/assistant/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposal: donePayload.proposal }),
      }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(appliedRes.status).toBe(200);
    const applyJson = (await appliedRes.json()) as { ok: boolean; appliedCount: number };
    expect(applyJson.ok).toBe(true);
    expect(applyJson.appliedCount).toBeGreaterThanOrEqual(1);

    const afterApply = await prisma.itineraryActivity.findFirst({
      where: { day: { tripId } },
    });
    expect(Number(afterApply?.estimatedCost)).toBe(0);
    expect(afterApply?.title).toContain("Free Exterior / Public Walk");
  });
});
