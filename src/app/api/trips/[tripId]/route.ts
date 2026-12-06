import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { selectPrimaryGenerationMetadata } from "@/lib/ai/engine-label";
import { calculateBudgetSummary, roundMoney } from "@/lib/budget/calculator";
import { estimateBudgetByStyle } from "@/lib/budget/style-estimates";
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

  const styleLowEstimate = estimateBudgetByStyle({
    destinationId: curatedDest?.id ?? trip.destinationPlaceId,
    destinationName: trip.destinationName,
    destinationCoords: resolvedDestGeo
      ? { lat: resolvedDestGeo.lat, lng: resolvedDestGeo.lng }
      : null,
    durationDays: trip.durationDays,
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    originName: trip.originName,
    originCoords: resolvedOriginGeo
      ? { lat: resolvedOriginGeo.lat, lng: resolvedOriginGeo.lng }
      : null,
    intercityTransportMode: trip.intercityTransportMode as IntercityTransportMode,
    departureDate: trip.departureDate.toISOString().slice(0, 10),
    returnDate: trip.returnDate.toISOString().slice(0, 10),
  }).estimates[trip.travelStyle as TravelStyle];

  const budgetBelowStyleLow =
    Number(trip.totalBudget) < styleLowEstimate.lowTotal ||
    (trip.title.includes("Budget") &&
      Number(trip.totalBudget) < styleLowEstimate.estimatedTotal);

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
    intercityTransportMode: trip.intercityTransportMode as IntercityTransportMode,
    departureDate: trip.departureDate.toISOString().slice(0, 10),
    returnDate: trip.returnDate.toISOString().slice(0, 10),
    totalBudget: Number(trip.totalBudget),
    totalStopDistanceMeters,
    budgetConstrained: budgetBelowStyleLow || trip.title.includes("Budget"),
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
      budgetBelowStyleLow,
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

  const updated = await prisma.$transaction(async (tx) => {
    const tripRow = await tx.trip.update({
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
      include: {
        expenses: true,
        days: {
          orderBy: { dayNumber: "asc" },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        },
      },
    });

    if (
      parsed.data.intercityTransportMode !== undefined ||
      parsed.data.travellersCount !== undefined ||
      parsed.data.travelStyle !== undefined
    ) {
      const curatedDest =
        findCuratedDestination(tripRow.destinationPlaceId) ??
        findCuratedDestination(tripRow.destinationName);
      const stopMeters = tripRow.days
        .flatMap((d) => d.activities)
        .reduce((s, a) => s + (a.travelDistanceMeters ?? 0), 0);
      const needDestCoord =
        findTransitProfile(curatedDest?.id ?? tripRow.destinationPlaceId).lat === 0;
      const needOriginCoord =
        Boolean(tripRow.originName?.trim()) && findTransitProfile(tripRow.originName).lat === 0;
      const [resolvedDestGeo, resolvedOriginGeo] = await Promise.all([
        needDestCoord ? lookupCityCoordinates(tripRow.destinationName) : Promise.resolve(null),
        needOriginCoord && tripRow.originName
          ? lookupCityCoordinates(tripRow.originName)
          : Promise.resolve(null),
      ]);

      const recomputedPlan = calculateExpectedTravelPlan({
        originName: tripRow.originName,
        originCoords: resolvedOriginGeo
          ? { lat: resolvedOriginGeo.lat, lng: resolvedOriginGeo.lng }
          : null,
        destinationId: curatedDest?.id ?? tripRow.destinationPlaceId,
        destinationName: tripRow.destinationName,
        destinationCoords: resolvedDestGeo
          ? { lat: resolvedDestGeo.lat, lng: resolvedDestGeo.lng }
          : null,
        durationDays: tripRow.durationDays,
        travellersCount: tripRow.travellersCount,
        currency: tripRow.currency,
        travelStyle: tripRow.travelStyle as TravelStyle,
        intercityTransportMode: tripRow.intercityTransportMode as IntercityTransportMode,
        departureDate: tripRow.departureDate.toISOString().slice(0, 10),
        returnDate: tripRow.returnDate.toISOString().slice(0, 10),
        totalBudget: Number(tripRow.totalBudget),
        totalStopDistanceMeters: stopMeters,
        plannedDaysForHops: tripRow.days.map((d) => ({
          dayNumber: d.dayNumber,
          activities: d.activities.map((a) => ({
            title: a.title,
            travelDistanceMeters: a.travelDistanceMeters,
          })),
        })),
      });

      const localTransportExp = tripRow.expenses.find((e) => e.category === "LOCAL_TRANSPORT");
      if (localTransportExp && !localTransportExp.isUserOverride) {
        const updatedAmt = roundMoney(
          recomputedPlan.intercityAllocatedCost + recomputedPlan.localTransitAllocatedCost
        );
        const updatedNotes = `${recomputedPlan.transportSummaryLine} ${recomputedPlan.unavailableModesNote}`.slice(
          0,
          290
        );
        await tx.tripExpense.update({
          where: { id: localTransportExp.id },
          data: { estimatedAmount: updatedAmt, notes: updatedNotes },
        });
        localTransportExp.estimatedAmount = updatedAmt as unknown as typeof localTransportExp.estimatedAmount;
        localTransportExp.notes = updatedNotes;
      }

      return { tripRow, recomputedPlan };
    }

    return { tripRow, recomputedPlan: null };
  });

  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(updated.tripRow.totalBudget),
    travellersCount: updated.tripRow.travellersCount,
    currency: updated.tripRow.currency,
    expenses: updated.tripRow.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
    excludedExpenses: updated.tripRow.excludedExpenses,
  });

  return NextResponse.json({
    ok: true,
    trip: {
      id: updated.tripRow.id,
      title: updated.tripRow.title,
      travellersCount: updated.tripRow.travellersCount,
      totalBudget: Number(updated.tripRow.totalBudget),
      travelStyle: updated.tripRow.travelStyle,
      intercityTransportMode: updated.tripRow.intercityTransportMode as IntercityTransportMode,
      additionalPreferences: updated.tripRow.additionalPreferences,
      status: updated.tripRow.status,
    },
    budgetSummary,
    budgetBelowStyleLow: (() => {
      const curated =
        findCuratedDestination(updated.tripRow.destinationPlaceId) ??
        findCuratedDestination(updated.tripRow.destinationName);
      const lowEst = estimateBudgetByStyle({
        destinationId: curated?.id ?? updated.tripRow.destinationPlaceId,
        destinationName: updated.tripRow.destinationName,
        durationDays: updated.tripRow.durationDays,
        travellersCount: updated.tripRow.travellersCount,
        currency: updated.tripRow.currency,
        originName: updated.tripRow.originName,
        intercityTransportMode: updated.tripRow.intercityTransportMode as IntercityTransportMode,
      }).estimates[updated.tripRow.travelStyle as TravelStyle].lowTotal;
      return Number(updated.tripRow.totalBudget) < lowEst;
    })(),
    ...(updated.recomputedPlan ? { expectedTravelPlan: updated.recomputedPlan } : {}),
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
