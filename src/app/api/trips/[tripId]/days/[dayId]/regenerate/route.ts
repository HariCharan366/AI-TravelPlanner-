import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireVerifiedApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { regenerateDaySchema } from "@/lib/validation/trip";
import { gatherDestinationCandidates } from "@/lib/ai/trip-generator";
import { buildDayRegenerationPrompts, TRIP_GENERATION_PROMPT_VERSION } from "@/lib/ai/prompts";
import { parseStructuredWithOpenAI, OpenAiIntegrationError } from "@/lib/ai/openai";
import { aiRegeneratedDaySchema, groundAndValidateDay } from "@/lib/ai/schemas";
import { GoogleIntegrationError } from "@/lib/google/places";
import { computeRouteBetweenCoords } from "@/lib/google/routes";
import { calculateBudgetSummary } from "@/lib/budget/calculator";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string; dayId: string }> }
) {
  const auth = await requireVerifiedApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId, dayId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const rate = checkRateLimit({
    key: `day-regen:${auth.user.id}`,
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Day regeneration rate limit exceeded. Please wait briefly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = regenerateDaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid day regeneration request." },
      { status: 400 }
    );
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      days: {
        orderBy: { dayNumber: "asc" },
        include: { activities: { orderBy: { orderIndex: "asc" } } },
      },
      expenses: true,
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const targetDay = trip.days.find((d) => d.id === dayId);
  if (!targetDay) {
    return NextResponse.json({ error: "Selected day not found." }, { status: 404 });
  }

  // Apply pre-reviewed proposed day directly without calling OpenAI again
  if (parsed.data.mode === "apply" && parsed.data.proposedDay) {
    const proposed = parsed.data.proposedDay;
    const updatedDay = await prisma.$transaction(async (tx) => {
      await tx.itineraryActivity.deleteMany({ where: { dayId: targetDay.id } });
      await tx.itineraryDay.update({
        where: { id: targetDay.id },
        data: {
          title: proposed.title,
          summary: proposed.summary || null,
          practicalTip: proposed.practicalTip || null,
        },
      });
      await tx.itineraryActivity.createMany({
        data: proposed.activities.map((act, idx) => ({
          dayId: targetDay.id,
          orderIndex: idx,
          period: act.period,
          category: act.category,
          title: act.title,
          description: act.description || null,
          startTime: act.startTime,
          endTime: act.endTime,
          durationMinutes: act.durationMinutes,
          estimatedCost: act.estimatedCost,
          costBasis: act.costBasis || null,
          travelMinutesFromPrev: act.travelMinutesFromPrev ?? null,
          travelDistanceMeters: act.travelDistanceMeters ?? null,
          googlePlaceId: act.googlePlaceId ?? null,
          sourceType: act.sourceType,
          isVerifiedPlace: act.isVerifiedPlace,
          cuisineType: act.cuisineType ?? null,
        })),
      });
      return tx.itineraryDay.findUnique({
        where: { id: targetDay.id },
        include: { activities: { orderBy: { orderIndex: "asc" } } },
      });
    });

    return NextResponse.json({
      ok: true,
      applied: true,
      day: updatedDay
        ? {
            ...updatedDay,
            date: updatedDay.date.toISOString().slice(0, 10),
            activities: updatedDay.activities.map((a) => ({
              ...a,
              estimatedCost: Number(a.estimatedCost),
            })),
          }
        : null,
    });
  }

  const startedAt = Date.now();
  try {
    const existingUsedPlaceIds = trip.days
      .filter((d) => d.id !== targetDay.id)
      .flatMap((d) =>
        d.activities.map((a) => a.googlePlaceId).filter((id): id is string => Boolean(id))
      );

    const budgetSummary = calculateBudgetSummary({
      totalBudget: Number(trip.totalBudget),
      travellersCount: trip.travellersCount,
      currency: trip.currency,
      expenses: trip.expenses.map((e) => ({
        category: e.category,
        estimatedAmount: Number(e.estimatedAmount),
        userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
        isUserOverride: e.isUserOverride,
      })),
    });

    const candidates = await gatherDestinationCandidates({
      destinationName: trip.destinationName,
      destinationPlaceId: trip.destinationPlaceId,
      interests: trip.interests,
      travelStyle: trip.travelStyle,
      additionalPreferences: `${trip.additionalPreferences ?? ""} ${parsed.data.focusNote ?? ""}`.trim(),
    });

    const usedSet = new Set(existingUsedPlaceIds);
    const freshCandidates = [
      ...candidates.attractions,
      ...candidates.restaurants,
      ...candidates.lodging,
    ].filter((c) => !usedSet.has(c.placeId));

    const promptCandidates =
      freshCandidates.length >= 4
        ? freshCandidates
        : [...candidates.attractions, ...candidates.restaurants, ...candidates.lodging];

    const { systemPrompt, userPrompt } = buildDayRegenerationPrompts({
      destinationName: candidates.destinationPlace.name,
      dayNumber: targetDay.dayNumber,
      date: targetDay.date.toISOString().slice(0, 10),
      travellersCount: trip.travellersCount,
      remainingBudget: Math.max(0, budgetSummary.remainingBudget),
      currency: trip.currency,
      travelStyle: trip.travelStyle,
      interests: trip.interests,
      existingUsedPlaceIds,
      focusNote: parsed.data.focusNote || "",
      candidates: promptCandidates,
    });

    const { data: regenerated, model } = await parseStructuredWithOpenAI({
      schema: aiRegeneratedDaySchema,
      schemaName: "travelmate_day_regeneration",
      systemPrompt,
      userPrompt,
    });

    const grounded = groundAndValidateDay({
      aiDay: regenerated.day,
      expectedDayNumber: targetDay.dayNumber,
      date: targetDay.date,
      placesById: candidates.placesById,
    });

    let routesCount = 0;
    for (let i = 1; i < grounded.day.activities.length; i++) {
      const prev = grounded.day.activities[i - 1]!;
      const curr = grounded.day.activities[i]!;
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
          travelMode: trip.travelStyle === "LUXURY" ? "DRIVE" : "TRANSIT",
        });
        if (route) {
          curr.travelMinutesFromPrev = route.durationMinutes;
          curr.travelDistanceMeters = route.distanceMeters;
          routesCount += 1;
        }
      }
    }

    const warnings = [...candidates.warnings, ...grounded.warnings, ...regenerated.warnings];

    await prisma.tripGenerationMetadata.create({
      data: {
        tripId: trip.id,
        generationType: "DAY_REGENERATION",
        model,
        promptVersion: TRIP_GENERATION_PROMPT_VERSION,
        placesRetrievedCount: Object.keys(candidates.placesById).length,
        verifiedActivitiesCount: grounded.verifiedCount,
        unverifiedActivitiesCount: grounded.unverifiedCount,
        routesComputedCount: routesCount,
        warnings,
        latencyMs: Date.now() - startedAt,
        status: warnings.length > 0 ? "PARTIAL" : "SUCCESS",
      },
    });

    const previewDay = {
      id: targetDay.id,
      dayNumber: targetDay.dayNumber,
      date: targetDay.date.toISOString().slice(0, 10),
      title: grounded.day.title,
      summary: grounded.day.summary,
      practicalTip: grounded.day.practicalTip,
      activities: grounded.day.activities,
    };

    if (parsed.data.mode === "apply") {
      const savedDay = await prisma.$transaction(async (tx) => {
        await tx.itineraryActivity.deleteMany({ where: { dayId: targetDay.id } });
        await tx.itineraryDay.update({
          where: { id: targetDay.id },
          data: {
            title: previewDay.title,
            summary: previewDay.summary,
            practicalTip: previewDay.practicalTip,
          },
        });
        await tx.itineraryActivity.createMany({
          data: previewDay.activities.map((act, idx) => ({
            dayId: targetDay.id,
            orderIndex: idx,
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
        });
        return tx.itineraryDay.findUnique({
          where: { id: targetDay.id },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        });
      });

      return NextResponse.json({
        ok: true,
        applied: true,
        day: savedDay
          ? {
              ...savedDay,
              date: savedDay.date.toISOString().slice(0, 10),
              activities: savedDay.activities.map((a) => ({
                ...a,
                estimatedCost: Number(a.estimatedCost),
              })),
            }
          : null,
        warnings,
      });
    }

    return NextResponse.json({
      ok: true,
      applied: false,
      previewDay,
      warnings,
      placesById: candidates.placesById,
    });
  } catch (err) {
    if (err instanceof GoogleIntegrationError || err instanceof OpenAiIntegrationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error("Day regeneration error:", err);
    return NextResponse.json(
      { error: "Unable to regenerate this day right now. Your saved day remains unchanged." },
      { status: 500 }
    );
  }
}
