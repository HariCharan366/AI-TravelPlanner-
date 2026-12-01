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

import { GET as weatherGet } from "@/app/api/live/weather/route";
import { GET as currencyGet } from "@/app/api/live/currency/route";
import { POST as placePhotosPost } from "@/app/api/live/place-photos/route";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Live API Routes Security & Ownership", () => {
  let ownerId = "";
  let intruderId = "";
  let tripId = "";

  beforeAll(async () => {
    const pw = await hashPassword("LiveAuthz#1");
    const owner = await prisma.user.create({
      data: {
        name: "Live Owner",
        email: `live-owner-${Date.now()}@example.com`,
        passwordHash: pw,
        emailVerifiedAt: new Date(),
      },
    });
    const intruder = await prisma.user.create({
      data: {
        name: "Live Intruder",
        email: `live-intruder-${Date.now()}@example.com`,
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
        title: "Authz Check Trip",
        destinationName: "Guntur, Andhra Pradesh, India",
        destinationPlaceId: "curated:guntur-india",
        departureDate: new Date("2026-12-10T00:00:00.000Z"),
        returnDate: new Date("2026-12-11T00:00:00.000Z"),
        durationDays: 2,
        travellersCount: 2,
        totalBudget: 5000,
        currency: "INR",
        travelStyle: "BUDGET",
        interests: ["Food"],
      },
    });
    tripId = trip.id;
  });

  afterAll(async () => {
    if (ownerId) await prisma.user.delete({ where: { id: ownerId } }).catch(() => {});
    if (intruderId) await prisma.user.delete({ where: { id: intruderId } }).catch(() => {});
    await closePrismaForTests();
  });

  it("blocks unauthenticated callers on /api/live/* and enforces trip ownership on /api/live/weather", async () => {
    activeUserId = null;
    const unauthWeather = await weatherGet(
      new NextRequest(`http://localhost/api/live/weather?tripId=${tripId}`)
    );
    expect(unauthWeather.status).toBe(401);

    const unauthFx = await currencyGet(new NextRequest("http://localhost/api/live/currency?base=INR"));
    expect(unauthFx.status).toBe(401);

    activeUserId = intruderId;
    const wrongOwnerWeather = await weatherGet(
      new NextRequest(`http://localhost/api/live/weather?tripId=${tripId}`)
    );
    expect(wrongOwnerWeather.status).toBe(404);

    activeUserId = ownerId;
    const okWeather = await weatherGet(
      new NextRequest(`http://localhost/api/live/weather?tripId=${tripId}`)
    );
    expect(okWeather.status).toBe(200);

    const okFx = await currencyGet(new NextRequest("http://localhost/api/live/currency?base=INR"));
    expect(okFx.status).toBe(200);

    // /api/live/place-photos ownership & authz enforcement
    activeUserId = null;
    const unauthPhotos = await placePhotosPost(
      new NextRequest("http://localhost/api/live/place-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId,
          destinationName: "Guntur, Andhra Pradesh, India",
          placeTitles: ["Kondaveedu Fort"],
        }),
      })
    );
    expect(unauthPhotos.status).toBe(401);

    activeUserId = intruderId;
    const wrongOwnerPhotos = await placePhotosPost(
      new NextRequest("http://localhost/api/live/place-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId,
          destinationName: "Guntur, Andhra Pradesh, India",
          placeTitles: ["Kondaveedu Fort"],
        }),
      })
    );
    expect(wrongOwnerPhotos.status).toBe(404);

    activeUserId = ownerId;
    const okPhotos = await placePhotosPost(
      new NextRequest("http://localhost/api/live/place-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId,
          destinationName: "Guntur, Andhra Pradesh, India",
          placeTitles: ["Kondaveedu Fort"],
        }),
      })
    );
    expect(okPhotos.status).toBe(200);
    const photosPayload = await okPhotos.json();
    expect(photosPayload.ok).toBe(true);
    expect(Array.isArray(photosPayload.photos)).toBe(true);
  });
});
