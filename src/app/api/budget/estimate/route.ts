import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import {
  estimateBudgetByStyle,
  getBudgetFitStatus,
  suggestBudgetFixes,
} from "@/lib/budget/style-estimates";
import { findCuratedDestination } from "@/lib/planner/destinations";
import { lookupCityCoordinates } from "@/lib/planner/public-places";
import { findTransitProfile } from "@/lib/planner/transit-and-costs";
import { calculateDurationDays, parseIsoDateOnly } from "@/lib/utils";
import { budgetEstimateRequestSchema } from "@/lib/validation/trip";

/**
 * Pure deterministic budget-by-style estimation endpoint (0 AI/LLM calls, 0 quota use).
 * Computes BUDGET, MODERATE, and LUXURY ranges using curated/general destination baselines
 * plus optional intercity transit estimates, status, and actionable fixes.
 */
export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json(
      { error: "Forbidden: cross-site request blocked." },
      { status: 403 }
    );
  }

  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `budget-estimate:${auth.user.id}`,
    limit: 90,
    windowMs: 5 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many budget estimate requests. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = budgetEstimateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid budget estimate input.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const durationDays =
    input.departureDate && input.returnDate
      ? calculateDurationDays(
          parseIsoDateOnly(input.departureDate),
          parseIsoDateOnly(input.returnDate)
        )
      : input.durationDays ?? 3;

  const destIdentifier = input.destinationPlaceId || input.destinationId;
  const curatedDest =
    findCuratedDestination(destIdentifier) ??
    findCuratedDestination(input.destinationName);

  const hasOrigin = input.originName.trim().length >= 2;
  const knownDestLat = findTransitProfile(curatedDest?.id ?? input.destinationName).lat;
  const knownOriginLat = hasOrigin ? findTransitProfile(input.originName).lat : 1;

  const [destGeo, originGeo] = await Promise.all([
    hasOrigin && knownDestLat === 0
      ? lookupCityCoordinates(input.destinationName)
      : Promise.resolve(null),
    hasOrigin && knownOriginLat === 0
      ? lookupCityCoordinates(input.originName)
      : Promise.resolve(null),
  ]);

  const result = estimateBudgetByStyle({
    destinationId: curatedDest?.id ?? destIdentifier,
    destinationName: input.destinationName,
    destinationCoords: destGeo ? { lat: destGeo.lat, lng: destGeo.lng } : null,
    durationDays,
    travellersCount: input.travellersCount,
    currency: input.currency,
    originName: hasOrigin ? input.originName : null,
    originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
    intercityTransportMode: input.intercityTransportMode,
    departureDate: input.departureDate,
    returnDate: input.returnDate,
  });

  const activeStyle = input.selectedStyle ?? null;
  const enteredBudget = input.enteredBudget ?? null;
  const status =
    activeStyle && enteredBudget
      ? getBudgetFitStatus({
          enteredBudget,
          styleEstimate: result.estimates[activeStyle],
        })
      : null;

  const suggestions =
    activeStyle && enteredBudget
      ? suggestBudgetFixes({
          selectedStyle: activeStyle,
          enteredBudget,
          estimates: result.estimates,
          durationDays,
          travellersCount: input.travellersCount,
          destinationId: result.destinationId,
          destinationName: result.destinationName,
          destinationCoords: destGeo ? { lat: destGeo.lat, lng: destGeo.lng } : null,
          currency: result.currency,
          originName: result.originName,
          originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
          intercityTransportMode: input.intercityTransportMode,
          interests: input.interests,
        })
      : [];

  return NextResponse.json(
    {
      ok: true,
      ...result,
      selectedStyle: activeStyle,
      enteredBudget,
      status,
      suggestions,
    },
    {
      headers: {
        "Cache-Control": "private, max-age=30, stale-while-revalidate=60",
        Vary: "Cookie",
      },
    }
  );
}
