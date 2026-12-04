import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { selectPrimaryGenerationMetadata } from "@/lib/ai/engine-label";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { findCuratedDestination } from "@/lib/planner/destinations";
import { getDestinationLifestyleGuide } from "@/lib/planner/guide-enrichment";
import { lookupCityCoordinates } from "@/lib/planner/public-places";
import { calculateExpectedTravelPlan, findTransitProfile } from "@/lib/planner/transit-and-costs";
import {
  updateTripMetadataSchema,
  type IntercityTransportMode,
  type TravelStyle,
} from "@/lib/validation/trip";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      days: {
        orderBy: { dayNumber: "asc" },
        include: {
          activities: { orderBy: { orderIndex: "asc" } },
        },
      },
      expenses: true,
      notes: { orderBy: { createdAt: "desc" } },
      assistantMessages: { orderBy: { createdAt: "asc" } },
      generationMetadata: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          generationType: true,
          providerUsed: true,
          model: true,
          fallbackUsed: true,
          cacheHit: true,
          criticPassed: true,
          retriesCount: true,
          errorCode: true,
          criticIssues: true,
        },
      },
    },
  });

  if (!trip || trip.userId !== auth.user.id) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const curatedDest =
    findCuratedDestination(trip.destinationPlaceId) ??
    findCuratedDestination(trip.destinationName);

  const lifestyleGuide = getDestinationLifestyleGuide({
    destinationId: curatedDest?.id ?? trip.destinationPlaceId,
    destinationName: trip.destinationName,
  });

  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(trip.totalBudget),
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    expenses: trip.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
    excludedExpenses: trip.excludedExpenses,
  });

  const totalStopDistanceMeters = trip.days
    .flatMap((d) => d.activities)
    .reduce((sum, a) => sum + (a.travelDistanceMeters ?? 0), 0);

  const needDestCoord = findTransitProfile(curatedDest?.id ?? trip.destinationPlaceId).lat === 0;
  const needOriginCoord =
    Boolean(trip.originName?.trim()) && findTransitProfile(trip.originName).lat === 0;

  const [resolvedDestGeo, resolvedOriginGeo] = await Promise.all([
    needDestCoord ? lookupCityCoordinates(trip.destinationName) : Promise.resolve(null),
    needOriginCoord && trip.originName ? lookupCityCoordinates(trip.originName) : Promise.resolve(null),
  ]);

  const expectedTravelPlan = calculateExpectedTravelPlan({
    originName: trip.originName,
    originCoords: resolvedOriginGeo
      ? { lat: resolvedOriginGeo.lat, lng: resolvedOriginGeo.lng }
      : null,
    destinationId: curatedDest?.id ?? trip.destinationPlaceId,
    destinationName: trip.destinationName,
    destinationCoords: resolvedDestGeo
      ? { lat: resolvedDestGeo.lat, lng: resolvedDestGeo.lng }
      : null,
    durationDays: trip.durationDays,
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    travelStyle: trip.travelStyle as TravelStyle,
    totalStopDistanceMeters,
    budgetConstrained: trip.title.includes("Budget"),
    plannedDaysForHops: trip.days.map((d) => ({
      dayNumber: d.dayNumber,
      activities: d.activities.map((a) => ({
        title: a.title,
        travelDistanceMeters: a.travelDistanceMeters,
      })),
    })),
  });

  return NextResponse.json({
    trip: {
      id: trip.id,
      title: trip.title,
      destinationName: trip.destinationName,
      destinationPlaceId: trip.destinationPlaceId,
      originName: trip.originName,
      departureDate: trip.departureDate.toISOString().slice(0, 10),
      returnDate: trip.returnDate.toISOString().slice(0, 10),
      durationDays: trip.durationDays,
      travellersCount: trip.travellersCount,
      totalBudget: Number(trip.totalBudget),
      currency: trip.currency,
      travelStyle: trip.travelStyle,
      intercityTransportMode: trip.intercityTransportMode as IntercityTransportMode,
      interests: trip.interests,
      additionalPreferences: trip.additionalPreferences,
      overviewDescription: trip.overviewDescription,
      status: trip.status,
      practicalTips: trip.practicalTips,
      excludedExpenses: trip.excludedExpenses,
      bestSeason: curatedDest?.bestSeason ?? null,
      lifestyleGuide,
      expectedTravelPlan,
      generationMetadata: selectPrimaryGenerationMetadata(trip.generationMetadata),
      days: trip.days.map((d) => ({
        id: d.id,
        dayNumber: d.dayNumber,
        date: d.date.toISOString().slice(0, 10),
        title: d.title,
        summary: d.summary,
        practicalTip: d.practicalTip,
        activities: d.activities.map((a) => ({
          id: a.id,
          dayId: a.dayId,
          orderIndex: a.orderIndex,
          period: a.period,
          category: a.category,
          title: a.title,
          description: a.description,
          startTime: a.startTime,
          endTime: a.endTime,
          durationMinutes: a.durationMinutes,
          estimatedCost: Number(a.estimatedCost),
          costBasis: a.costBasis,
          travelMinutesFromPrev: a.travelMinutesFromPrev,
          travelDistanceMeters: a.travelDistanceMeters,
          googlePlaceId: a.googlePlaceId,
          sourceType: a.sourceType,
          isVerifiedPlace: a.isVerifiedPlace,
          cuisineType: a.cuisineType,
          userNotes: a.userNotes,
        })),
      })),
      notes: trip.notes,
      assistantMessages: trip.assistantMessages,
    },
    budgetSummary,
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateTripMetadataSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid trip update." },
      { status: 400 }
    );
  }

  const updated = await prisma.trip.update({
    where: { id: tripId },
    data: {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.travellersCount !== undefined
        ? { travellersCount: parsed.data.travellersCount }
        : {}),
      ...(parsed.data.totalBudget !== undefined ? { totalBudget: parsed.data.totalBudget } : {}),
      ...(parsed.data.travelStyle !== undefined ? { travelStyle: parsed.data.travelStyle } : {}),
      ...(parsed.data.intercityTransportMode !== undefined
        ? { intercityTransportMode: parsed.data.intercityTransportMode }
        : {}),
      ...(parsed.data.additionalPreferences !== undefined
        ? { additionalPreferences: parsed.data.additionalPreferences || null }
        : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    },
    include: { expenses: true },
  });

  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(updated.totalBudget),
    travellersCount: updated.travellersCount,
    currency: updated.currency,
    expenses: updated.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
    excludedExpenses: updated.excludedExpenses,
  });

  return NextResponse.json({
    ok: true,
    trip: {
      id: updated.id,
      title: updated.title,
      travellersCount: updated.travellersCount,
      totalBudget: Number(updated.totalBudget),
      travelStyle: updated.travelStyle,
      intercityTransportMode: updated.intercityTransportMode as IntercityTransportMode,
      additionalPreferences: updated.additionalPreferences,
      status: updated.status,
    },
    budgetSummary,
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  await prisma.trip.delete({ where: { id: tripId } });
  return NextResponse.json({ ok: true });
}
