import { prisma } from "@/lib/prisma";
import { calculateDurationDays, parseIsoDateOnly } from "@/lib/utils";
import type { CreateTripInput } from "@/lib/validation/trip";
import {
  getPlaceDetails,
  searchPlacesByText,
  type VerifiedPlaceRecord,
} from "@/lib/google/places";
import { computeRouteBetweenCoords } from "@/lib/google/routes";
import { parseStructuredWithOpenAI } from "@/lib/ai/openai";
import { buildTripGenerationPrompts, TRIP_GENERATION_PROMPT_VERSION } from "@/lib/ai/prompts";
import { aiGeneratedTripSchema, validateAndGroundGeneratedTrip } from "@/lib/ai/schemas";

export interface GeneratedTripResult {
  tripId: string;
  warnings: string[];
  deduplicated: boolean;
}

function dedupePlaces(list: VerifiedPlaceRecord[]): VerifiedPlaceRecord[] {
  const map = new Map<string, VerifiedPlaceRecord>();
  for (const item of list) {
    if (!map.has(item.placeId)) {
      map.set(item.placeId, item);
    }
  }
  return Array.from(map.values());
}

export async function gatherDestinationCandidates(params: {
  destinationName: string;
  destinationPlaceId: string;
  interests: string[];
  travelStyle: string;
  additionalPreferences: string;
}): Promise<{
  destinationPlace: VerifiedPlaceRecord;
  attractions: VerifiedPlaceRecord[];
  restaurants: VerifiedPlaceRecord[];
  lodging: VerifiedPlaceRecord[];
  placesById: Record<string, VerifiedPlaceRecord>;
  warnings: string[];
}> {
  const warnings: string[] = [];
  const destinationPlace = await getPlaceDetails(params.destinationPlaceId);
  const bias =
    destinationPlace.lat !== null && destinationPlace.lng !== null
      ? { lat: destinationPlace.lat, lng: destinationPlace.lng, radiusMeters: 30000 }
      : undefined;

  const interestSummary = params.interests.slice(0, 4).join(" ");
  const foodHint = params.additionalPreferences.toLowerCase().includes("vegetarian")
    ? "vegetarian friendly restaurants"
    : params.travelStyle === "BUDGET"
      ? "affordable local restaurants"
      : params.travelStyle === "LUXURY"
        ? "fine dining restaurants"
        : "popular local restaurants";

  const [attractionsRes, secondaryAttractionsRes, restaurantsRes, lodgingRes] =
    await Promise.allSettled([
      searchPlacesByText({
        textQuery: `top tourist attractions ${interestSummary} in ${destinationPlace.name}`,
        locationBias: bias,
        maxResultCount: 15,
      }),
      searchPlacesByText({
        textQuery: `museums parks landmarks ${params.interests.slice(0, 2).join(" ")} in ${destinationPlace.name}`,
        locationBias: bias,
        maxResultCount: 10,
      }),
      searchPlacesByText({
        textQuery: `${foodHint} in ${destinationPlace.name}`,
        locationBias: bias,
        includedType: "restaurant",
        maxResultCount: 14,
      }),
      searchPlacesByText({
        textQuery: `${params.travelStyle.toLowerCase()} hotels in ${destinationPlace.name}`,
        locationBias: bias,
        includedType: "lodging",
        maxResultCount: 5,
      }),
    ]);

  const attractions = dedupePlaces([
    ...(attractionsRes.status === "fulfilled" ? attractionsRes.value : []),
    ...(secondaryAttractionsRes.status === "fulfilled" ? secondaryAttractionsRes.value : []),
  ]);

  const restaurants =
    restaurantsRes.status === "fulfilled" ? dedupePlaces(restaurantsRes.value) : [];
  const lodging = lodgingRes.status === "fulfilled" ? dedupePlaces(lodgingRes.value) : [];

  if (attractions.length === 0) {
    warnings.push(
      `No suitable tourist attractions were returned by Google Places for ${destinationPlace.name}; itinerary entries are marked unverified.`
    );
  }
  if (restaurants.length === 0) {
    warnings.push(
      `No suitable restaurants were returned by Google Places for ${destinationPlace.name}; meal breaks are marked as unverified suggestions.`
    );
  }

  const placesById: Record<string, VerifiedPlaceRecord> = {
    [destinationPlace.placeId]: destinationPlace,
  };
  for (const p of [...attractions, ...restaurants, ...lodging]) {
    placesById[p.placeId] = p;
  }

  return {
    destinationPlace,
    attractions,
    restaurants,
    lodging,
    placesById,
    warnings,
  };
}

export async function generateAndSaveTrip(params: {
  userId: string;
  input: CreateTripInput;
}): Promise<GeneratedTripResult> {
  const startedAt = Date.now();
  const { userId, input } = params;

  // Idempotency protection: avoid duplicate generation and DB records on double-submission
  if (input.idempotencyKey) {
    const existing = await prisma.trip.findUnique({
      where: {
        userId_idempotencyKey: {
          userId,
          idempotencyKey: input.idempotencyKey,
        },
      },
      select: { id: true },
    });
    if (existing) {
      return { tripId: existing.id, warnings: [], deduplicated: true };
    }
  }

  const departureDate = parseIsoDateOnly(input.departureDate);
  const returnDate = parseIsoDateOnly(input.returnDate);
  const durationDays = calculateDurationDays(departureDate, returnDate);

  const userPreferences = await prisma.userPreference.findUnique({
    where: { userId },
    select: {
      preferredCuisines: true,
      accessibilityNeeds: true,
      additionalNotes: true,
    },
  });

  // 1. Retrieve verified real-world places via Google Places API (New)
  const candidates = await gatherDestinationCandidates({
    destinationName: input.destinationName,
    destinationPlaceId: input.destinationPlaceId,
    interests: input.interests,
    travelStyle: input.travelStyle,
    additionalPreferences: input.additionalPreferences ?? "",
  });

  // 2. Build hardened prompt and request OpenAI structured output
  const { systemPrompt, userPrompt } = buildTripGenerationPrompts({
    destinationName: candidates.destinationPlace.name,
    originName: input.originName || null,
    departureDate: input.departureDate,
    returnDate: input.returnDate,
    durationDays,
    travellersCount: input.travellersCount,
    totalBudget: input.totalBudget,
    currency: input.currency,
    travelStyle: input.travelStyle,
    interests: input.interests,
    additionalPreferences: input.additionalPreferences ?? "",
    userSavedPreferences: userPreferences,
    attractions: candidates.attractions,
    restaurants: candidates.restaurants,
    lodging: candidates.lodging,
  });

  const { data: aiTrip, model } = await parseStructuredWithOpenAI({
    schema: aiGeneratedTripSchema,
    schemaName: "travelmate_itinerary",
    systemPrompt,
    userPrompt,
  });

  // 3. Validate AI dates, schedules, and ground every placeId against retrieved records
  const grounded = validateAndGroundGeneratedTrip({
    aiTrip,
    departureDate,
    durationDays,
    placesById: candidates.placesById,
  });

  // 4. Compute real Google Routes travel times between consecutive verified stops
  let routesComputedCount = 0;
  for (const day of grounded.days) {
    for (let i = 1; i < day.activities.length; i++) {
      const prev = day.activities[i - 1]!;
      const curr = day.activities[i]!;
      const prevPlace = prev.googlePlaceId ? candidates.placesById[prev.googlePlaceId] : undefined;
      const currPlace = curr.googlePlaceId ? candidates.placesById[curr.googlePlaceId] : undefined;

      if (
        prevPlace?.lat !== null &&
        prevPlace?.lat !== undefined &&
        prevPlace?.lng !== null &&
        prevPlace?.lng !== undefined &&
        currPlace?.lat !== null &&
        currPlace?.lat !== undefined &&
        currPlace?.lng !== null &&
        currPlace?.lng !== undefined
      ) {
        const route = await computeRouteBetweenCoords({
          origin: { lat: prevPlace.lat, lng: prevPlace.lng },
          destination: { lat: currPlace.lat, lng: currPlace.lng },
          travelMode: input.travelStyle === "LUXURY" ? "DRIVE" : "TRANSIT",
        });
        if (route) {
          curr.travelMinutesFromPrev = route.durationMinutes;
          curr.travelDistanceMeters = route.distanceMeters;
          routesComputedCount += 1;
        }
      }
    }
  }

  const allWarnings = [...candidates.warnings, ...grounded.warnings];
  const latencyMs = Date.now() - startedAt;

  // 5. Persist Trip + Days + Activities + Expenses + Generation Metadata atomically
  // Note: Strictly storing Google Place IDs & itinerary structure; NO permanent third-party business details/coords!
  const created = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.create({
      data: {
        userId,
        idempotencyKey: input.idempotencyKey || null,
        title: grounded.tripTitle,
        destinationName: input.destinationName,
        destinationPlaceId: candidates.destinationPlace.placeId,
        originName: input.originName || null,
        originPlaceId: input.originPlaceId || null,
        departureDate,
        returnDate,
        durationDays,
        travellersCount: input.travellersCount,
        totalBudget: input.totalBudget,
        currency: input.currency,
        travelStyle: input.travelStyle,
        interests: input.interests,
        additionalPreferences: input.additionalPreferences || null,
        overviewDescription: grounded.overviewDescription,
        status: "SAVED",
        practicalTips: grounded.practicalTips,
        excludedExpenses: grounded.excludedExpenses,
        days: {
          create: grounded.days.map((day) => ({
            dayNumber: day.dayNumber,
            date: day.date,
            title: day.title,
            summary: day.summary,
            practicalTip: day.practicalTip,
            activities: {
              create: day.activities.map((act) => ({
                orderIndex: act.orderIndex,
                period: act.period,
                category: act.category,
                title: act.title,
                description: act.description,
                startTime: act.startTime,
                endTime: act.endTime,
                durationMinutes: act.durationMinutes,
                estimatedCost: act.estimatedCost,
                costBasis: act.costBasis,
                travelMinutesFromPrev: act.travelMinutesFromPrev,
                travelDistanceMeters: act.travelDistanceMeters,
                googlePlaceId: act.googlePlaceId,
                sourceType: act.sourceType,
                isVerifiedPlace: act.isVerifiedPlace,
                cuisineType: act.cuisineType,
              })),
            },
          })),
        },
        expenses: {
          create: grounded.expenses.map((exp) => ({
            category: exp.category,
            estimatedAmount: exp.estimatedAmount,
            currency: input.currency,
            notes: exp.notes,
          })),
        },
        generationMetadata: {
          create: {
            generationType: "FULL_TRIP",
            model,
            promptVersion: TRIP_GENERATION_PROMPT_VERSION,
            placesRetrievedCount: Object.keys(candidates.placesById).length,
            verifiedActivitiesCount: grounded.verifiedCount,
            unverifiedActivitiesCount: grounded.unverifiedCount,
            routesComputedCount,
            warnings: allWarnings,
            latencyMs,
            status: allWarnings.length > 0 ? "PARTIAL" : "SUCCESS",
          },
        },
      },
      select: { id: true },
    });

    return trip;
  });

  return {
    tripId: created.id,
    warnings: allWarnings,
    deduplicated: false,
  };
}
