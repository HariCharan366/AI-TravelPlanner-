import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { transitEstimateRequestSchema } from "@/lib/validation/trip";
import { calculateDurationDays, parseIsoDateOnly } from "@/lib/utils";
import { findCuratedDestination } from "@/lib/planner/destinations";
import { lookupCityCoordinates } from "@/lib/planner/public-places";
import {
  calculateExpectedTravelPlan,
  findTransitProfile,
} from "@/lib/planner/transit-and-costs";

/**
 * Computes live offline intercity transit estimates (Auto, Train, Bus, Flight)
 * using static curated hubs, offline OurAirports lookup, and optional OSM coordinates.
 * Never returns live airline fares; all costs are explicitly offline estimates.
 */
export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `transit-estimate:${auth.user.id}`,
    limit: 90,
    windowMs: 5 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many route estimate requests. Please pause briefly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = transitEstimateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid route estimate input.",
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  let durationDays = 4;
  if (input.departureDate && input.returnDate) {
    try {
      const dep = parseIsoDateOnly(input.departureDate);
      const ret = parseIsoDateOnly(input.returnDate);
      const diff = calculateDurationDays(dep, ret);
      if (diff >= 1 && diff <= 30) {
        durationDays = diff;
      }
    } catch {
      durationDays = 4;
    }
  }

  const curatedDest =
    findCuratedDestination(input.destinationPlaceId) ??
    findCuratedDestination(input.destinationName);

  const knownDestLat = findTransitProfile(curatedDest?.id ?? input.destinationName).lat;
  const knownOriginLat = findTransitProfile(input.originName).lat;

  const [destGeoFallback, originGeo] = await Promise.all([
    knownDestLat === 0 ? lookupCityCoordinates(input.destinationName) : Promise.resolve(null),
    knownOriginLat === 0 ? lookupCityCoordinates(input.originName) : Promise.resolve(null),
  ]);

  const estimate = calculateExpectedTravelPlan({
    originName: input.originName,
    originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
    destinationId: curatedDest?.id ?? input.destinationPlaceId,
    destinationName: curatedDest?.fullName ?? input.destinationName.trim(),
    destinationCoords: destGeoFallback
      ? { lat: destGeoFallback.lat, lng: destGeoFallback.lng }
      : null,
    durationDays,
    travellersCount: input.travellersCount,
    currency: input.currency,
    travelStyle: input.travelStyle,
    intercityTransportMode: input.intercityTransportMode,
    departureDate: input.departureDate,
    returnDate: input.returnDate,
    totalBudget: input.totalBudget,
    totalStopDistanceMeters: 0,
  });

  return NextResponse.json({
    ok: true,
    estimate,
  });
}
