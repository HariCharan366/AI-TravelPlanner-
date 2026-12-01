import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { getWeatherForTrip } from "@/lib/live/weather";
import { lookupCityCoordinates } from "@/lib/planner/public-places";
import { findTransitProfile } from "@/lib/planner/transit-and-costs";

const weatherQuerySchema = z.object({
  tripId: z.string().trim().min(5).max(80),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `live-weather:${auth.user.id}`,
    limit: 60,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Weather lookup rate limit exceeded briefly." },
      { status: 429 }
    );
  }

  const parsed = weatherQuerySchema.safeParse({
    tripId: request.nextUrl.searchParams.get("tripId") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid tripId." }, { status: 400 });
  }

  const trip = await prisma.trip.findUnique({
    where: { id: parsed.data.tripId },
    select: {
      userId: true,
      destinationName: true,
      destinationPlaceId: true,
      departureDate: true,
      returnDate: true,
    },
  });

  if (!trip || trip.userId !== auth.user.id) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const profile = findTransitProfile(trip.destinationPlaceId || trip.destinationName);
  let explicitCoords: { lat: number; lng: number } | null =
    profile.lat !== 0 && profile.lng !== 0
      ? { lat: profile.lat, lng: profile.lng }
      : null;

  if (!explicitCoords) {
    const cityGeo = await lookupCityCoordinates(trip.destinationName);
    if (cityGeo) {
      explicitCoords = { lat: cityGeo.lat, lng: cityGeo.lng };
    }
  }

  const weather = await getWeatherForTrip({
    destinationName: trip.destinationName,
    departureDate: trip.departureDate.toISOString().slice(0, 10),
    returnDate: trip.returnDate.toISOString().slice(0, 10),
    explicitCoords,
  });

  return NextResponse.json({ ok: true, weather });
}
