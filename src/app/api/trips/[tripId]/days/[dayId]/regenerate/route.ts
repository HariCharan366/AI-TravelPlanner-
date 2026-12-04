import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { regenerateDaySchema } from "@/lib/validation/trip";
import {
  generateSingleDayPreview,
  INTERNAL_PLANNER_VERSION,
} from "@/lib/planner/generator";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string; dayId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId, dayId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const rate = checkRateLimit({
    key: `day-regen:${auth.user.id}`,
    limit: 30,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many day refreshes briefly. Please pause a moment." },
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
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const targetDay = trip.days.find((d) => d.id === dayId);
  if (!targetDay) {
    return NextResponse.json({ error: "Selected day not found." }, { status: 404 });
  }

  // Apply pre-reviewed proposed day directly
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
          travelMinutesFromPrev: null,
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
    const existingUsedRefs = trip.days
      .filter((d) => d.id !== targetDay.id)
      .flatMap((d) =>
        d.activities.map((a) => a.googlePlaceId).filter((id): id is string => Boolean(id))
      );

    const targetDayFoodRefs = targetDay.activities
      .filter((a) => a.category === "RESTAURANT")
      .map((a) => a.googlePlaceId)
      .filter((id): id is string => Boolean(id));

    const regenerated = generateSingleDayPreview({
      destinationName: trip.destinationName,
      destinationPlaceId: trip.destinationPlaceId,
      originName: trip.originName,
      intercityTransportMode: trip.intercityTransportMode,
      dayNumber: targetDay.dayNumber,
      date: targetDay.date,
      travellersCount: trip.travellersCount,
      currency: trip.currency,
      travelStyle: trip.travelStyle,
      interests: trip.interests,
      existingUsedRefs,
      excludedFoodRefs: targetDayFoodRefs,
      totalBudget: Number(trip.totalBudget),
      durationDays: trip.durationDays,
      focusNote: parsed.data.focusNote || "",
    });

    await prisma.tripGenerationMetadata.create({
      data: {
        tripId: trip.id,
        generationType: "DAY_REGENERATION",
        model: INTERNAL_PLANNER_VERSION,
        promptVersion: "static-rule-v2",
        placesRetrievedCount: regenerated.verifiedCount,
        verifiedActivitiesCount: regenerated.verifiedCount,
        unverifiedActivitiesCount: regenerated.unverifiedCount,
        routesComputedCount: 0,
        warnings: regenerated.warnings,
        latencyMs: Date.now() - startedAt,
        status: regenerated.warnings.length > 0 ? "PARTIAL" : "SUCCESS",
      },
    });

    const previewDay = {
      id: targetDay.id,
      dayNumber: targetDay.dayNumber,
      date: targetDay.date.toISOString().slice(0, 10),
      title: regenerated.day.title,
      summary: regenerated.day.summary,
      practicalTip: regenerated.day.practicalTip,
      activities: regenerated.day.activities.map((a, idx) => ({
        ...a,
        id: `preview-${idx}`,
        dayId: targetDay.id,
        travelMinutesFromPrev: null,
        travelDistanceMeters: a.travelDistanceMeters ?? null,
        userNotes: null,
      })),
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
          data: regenerated.day.activities.map((act, idx) => ({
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
            travelMinutesFromPrev: null,
            travelDistanceMeters: act.travelDistanceMeters ?? null,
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
        warnings: regenerated.warnings,
      });
    }

    return NextResponse.json({
      ok: true,
      applied: false,
      previewDay,
      warnings: regenerated.warnings,
    });
  } catch (err) {
    console.error("Day regeneration error:", err);
    return NextResponse.json(
      { error: "Unable to refresh this day right now. Your saved day remains unchanged." },
      { status: 500 }
    );
  }
}
