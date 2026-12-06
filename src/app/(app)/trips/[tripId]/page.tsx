import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { selectPrimaryGenerationMetadata } from "@/lib/ai/engine-label";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { estimateBudgetByStyle } from "@/lib/budget/style-estimates";
import { findCuratedDestination } from "@/lib/planner/destinations";
import {
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { getWeatherForTrip } from "@/lib/live/weather";
import { lookupCityCoordinates } from "@/lib/planner/public-places";
import { calculateExpectedTravelPlan, findTransitProfile } from "@/lib/planner/transit-and-costs";
import type { IntercityTransportMode, TravelStyle } from "@/lib/validation/trip";
import { TripWorkspace } from "@/components/trips/trip-workspace";
import { TravelAssistantPanel } from "@/components/trips/travel-assistant-panel";

export const dynamic = "force-dynamic";

export default async function TripDetailsPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const user = await requirePageUser("/trips");
  const { tripId } = await params;

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      days: {
        orderBy: { dayNumber: "asc" },
        include: {
          activities: {
            orderBy: { orderIndex: "asc" },
          },
        },
      },
      expenses: true,
      notes: {
        orderBy: { createdAt: "desc" },
      },
      assistantMessages: {
        orderBy: { createdAt: "asc" },
      },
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

  if (!trip || trip.userId !== user.id) {
    notFound();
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

  const destProfile = findTransitProfile(curatedDest?.id ?? trip.destinationPlaceId);
  const needDestCoord = destProfile.lat === 0;
  const needOriginCoord =
    Boolean(trip.originName?.trim()) && findTransitProfile(trip.originName).lat === 0;

  const [resolvedDestGeo, resolvedOriginGeo] = await Promise.all([
    needDestCoord ? lookupCityCoordinates(trip.destinationName) : Promise.resolve(null),
    needOriginCoord && trip.originName ? lookupCityCoordinates(trip.originName) : Promise.resolve(null),
  ]);

  const destinationCoords =
    destProfile.lat !== 0 && destProfile.lng !== 0
      ? { lat: destProfile.lat, lng: destProfile.lng }
      : resolvedDestGeo
        ? { lat: resolvedDestGeo.lat, lng: resolvedDestGeo.lng }
        : null;

  const initialWeather = await getWeatherForTrip({
    destinationName: trip.destinationName,
    departureDate: trip.departureDate.toISOString().slice(0, 10),
    returnDate: trip.returnDate.toISOString().slice(0, 10),
    explicitCoords: destinationCoords,
  });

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

  return (
    <TripWorkspace
      initialTrip={{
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
        shareToken: trip.shareToken ?? null,
        shareEnabled: trip.shareEnabled,
        destinationCoords,
        initialWeather,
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
          activities: d.activities.map((a) => {
            const actProps = getActivityProperties({
              googlePlaceId: a.googlePlaceId,
              category: a.category,
              title: a.title,
            });
            return {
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
              lat: typeof actProps.lat === "number" ? actProps.lat : null,
              lng: typeof actProps.lng === "number" ? actProps.lng : null,
            };
          }),
        })),
        notes: trip.notes.map((n) => ({
          id: n.id,
          title: n.title,
          content: n.content,
          createdAt: n.createdAt.toISOString(),
        })),
        assistantMessages: trip.assistantMessages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        })),
      }}
      initialBudget={budgetSummary}
      assistantPanelSlot={
        <TravelAssistantPanel
          tripId={trip.id}
          destinationName={trip.destinationName}
          initialMessages={trip.assistantMessages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt.toISOString(),
          }))}
        />
      }
    />
  );
}
