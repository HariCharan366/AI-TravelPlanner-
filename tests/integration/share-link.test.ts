import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { hashPassword } from "@/lib/auth/password";
import { closePrismaForTests, prisma } from "@/lib/prisma";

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

import { POST as sharePost, DELETE as shareDelete } from "@/app/api/trips/[tripId]/share/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Revocable Public Read-Only Share Tokens", () => {
  let ownerId = "";
  let intruderId = "";
  let tripId = "";

  beforeAll(async () => {
    const pw = await hashPassword("ShareTest#1");
    const owner = await prisma.user.create({
      data: {
        name: "Share Owner",
        email: `share-owner-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    const intruder = await prisma.user.create({
      data: {
        name: "Share Intruder",
        email: `share-intruder-${Date.now()}@example.com`,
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
        title: "Secret Note Jaipur Trip",
        destinationName: "Jaipur, India",
        destinationPlaceId: "curated:jaipur-india",
        departureDate: new Date("2026-12-01T00:00:00.000Z"),
        returnDate: new Date("2026-12-01T00:00:00.000Z"),
        durationDays: 1,
        travellersCount: 2,
        totalBudget: 10000,
        currency: "INR",
        travelStyle: "BUDGET",
        interests: ["History"],
      },
    });
    tripId = trip.id;
  });

  afterAll(async () => {
    if (ownerId) await prisma.user.delete({ where: { id: ownerId } }).catch(() => {});
    if (intruderId) await prisma.user.delete({ where: { id: intruderId } }).catch(() => {});
    await closePrismaForTests();
  });

  it("enforces ownership when creating/revoking share tokens and cleans token on revoke", async () => {
    activeUserId = intruderId;
    const forbidden = await sharePost(
      new NextRequest("http://localhost:3000/api/trips/id/share", { method: "POST" }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(forbidden.status).toBe(404);

    activeUserId = ownerId;
    const created = await sharePost(
      new NextRequest("http://localhost:3000/api/trips/id/share", { method: "POST" }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(created.status).toBe(200);
    const json = (await created.json()) as {
      ok: boolean;
      shareToken: string;
      shareEnabled: boolean;
      shareUrl: string;
    };
    expect(json.ok).toBe(true);
    expect(json.shareEnabled).toBe(true);
    expect(json.shareToken.length).toBeGreaterThanOrEqual(16);
    expect(json.shareUrl).toContain(`/share/${json.shareToken}`);

    const dbActive = await prisma.trip.findUnique({ where: { id: tripId } });
    expect(dbActive?.shareToken).toBe(json.shareToken);
    expect(dbActive?.shareEnabled).toBe(true);

    // Intruder cannot revoke
    activeUserId = intruderId;
    const forbiddenRevoke = await shareDelete(
      new NextRequest("http://localhost:3000/api/trips/id/share", { method: "DELETE" }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(forbiddenRevoke.status).toBe(404);

    // Owner revokes immediately
    activeUserId = ownerId;
    const revoked = await shareDelete(
      new NextRequest("http://localhost:3000/api/trips/id/share", { method: "DELETE" }),
      { params: Promise.resolve({ tripId }) }
    );
    expect(revoked.status).toBe(200);

    const dbRevoked = await prisma.trip.findUnique({ where: { id: tripId } });
    expect(dbRevoked?.shareEnabled).toBe(false);
    expect(dbRevoked?.shareToken).toBeNull();
  });
});
