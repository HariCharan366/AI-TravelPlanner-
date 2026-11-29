import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { getBrowserMapsConfig } from "@/lib/env";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { hydratePlacesByIds } from "@/lib/google/places";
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
    },
  });

  if (!trip || trip.userId !== user.id) {
    notFound();
  }

  const placeIds = trip.days.flatMap((d) =>
    d.activities.map((a) => a.googlePlaceId).filter((id): id is string => Boolean(id))
  );
  const hydration = await hydratePlacesByIds(placeIds);
  const browserMaps = getBrowserMapsConfig();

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
        interests: trip.interests,
        additionalPreferences: trip.additionalPreferences,
        overviewDescription: trip.overviewDescription,
        status: trip.status,
        practicalTips: trip.practicalTips,
        excludedExpenses: trip.excludedExpenses,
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
      initialPlacesById={hydration.placesById}
      placesStatus={hydration.status}
      placesMessage={hydration.message ?? null}
      browserApiKey={browserMaps.apiKey}
      mapId={browserMaps.mapId}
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
