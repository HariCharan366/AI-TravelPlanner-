import { prisma } from "@/lib/prisma";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { findCuratedDestination } from "@/lib/planner/destinations";
import { formatCurrency } from "@/lib/utils";

export interface TripAdvisorResponse {
  answer: string;
  verifiedFactsReferenced: string[];
  estimatesOrSuggestions: string[];
  uncertainties: string[];
}

export async function answerTripAssistantQuestion(params: {
  tripId: string;
  userId: string;
  question: string;
}): Promise<{
  response: TripAdvisorResponse;
  formattedMessage: string;
  userMessageId: string;
  assistantMessageId: string;
} | null> {
  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: {
      days: {
        orderBy: { dayNumber: "asc" },
        include: { activities: { orderBy: { orderIndex: "asc" } } },
      },
      expenses: true,
    },
  });

  if (!trip || trip.userId !== params.userId) {
    return null;
  }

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

  const curatedDest =
    findCuratedDestination(trip.destinationPlaceId) ??
    findCuratedDestination(trip.destinationName);

  const q = params.question.toLowerCase();
  const totalStops = trip.days.reduce((sum, d) => sum + d.activities.length, 0);
  const firstDayStops = trip.days[0]?.activities ?? [];
  const morningSight =
    firstDayStops.find((a) => a.category !== "RESTAURANT" && a.period === "MORNING") ??
    firstDayStops[0];

  const verifiedFactsReferenced: string[] = [
    `Trip: ${trip.destinationName} (${trip.durationDays} days, ${trip.travellersCount} traveller${trip.travellersCount === 1 ? "" : "s"}, ${trip.travelStyle} style)`,
    `Scheduled activities across itinerary: ${totalStops} stops`,
    `Target budget: ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)} · Current estimated total: ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}`,
  ];

  const estimatesOrSuggestions: string[] = [];
  const uncertainties: string[] = [
    "Live attraction hours, ticket counter pricing, weather conditions, and local transit fares are not fetched automatically—verify via Google Maps links before setting out.",
  ];

  let answer = "";

  if (q.includes("budget") || q.includes("expense") || q.includes("cost") || q.includes("cheap") || q.includes("save") || q.includes("money")) {
    const topDrivers = budgetSummary.highestCostDrivers
      .map((d) => `${d.label} (${formatCurrency(d.amount, budgetSummary.currency)}, ${d.sharePercent}%)`)
      .join(", ");

    answer = budgetSummary.isOverBudget
      ? `Your estimated total (${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}) currently exceeds your target budget by ${formatCurrency(budgetSummary.overBudgetAmount, budgetSummary.currency)}. Your biggest estimated cost drivers are ${topDrivers || "Accommodation and Food"}.`
      : `Your current estimates sit within your ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)} cap with ${formatCurrency(budgetSummary.remainingBudget, budgetSummary.currency)} headroom. Largest cost drivers: ${topDrivers || "Accommodation and Food"}.`;

    estimatesOrSuggestions.push(
      "Open the Budget & Expenses tab to lower Shopping, Activities, or choose more economical Accommodation estimates.",
      "Compare multiple casual dining options in Google Maps near each day's sightseeing district instead of fixed tourist strips."
    );
    uncertainties.push("Seasonal hotel room availability and dynamic menu prices vary by travel date.");
  } else if (q.includes("busy") || q.includes("pace") || q.includes("relax") || q.includes("heavy") || q.includes("much")) {
    const busiest = [...trip.days].sort((a, b) => b.activities.length - a.activities.length)[0];
    const avgStops = (totalStops / Math.max(1, trip.days.length)).toFixed(1);
    answer = busiest
      ? `Your ${trip.durationDays}-day itinerary averages ${avgStops} stops per day (including meal breaks). Day ${busiest.dayNumber} has the most scheduled blocks (${busiest.activities.length}).`
      : `Your trip currently has no scheduled stops yet.`;

    estimatesOrSuggestions.push(
      "Use the up/down arrows, Delete button, or Regenerate Day dialog on any day if you prefer fewer stops and longer rest breaks.",
      "Group nearby stops within the same neighborhood and verify transit times using the Maps Navigation links."
    );
  } else if (q.includes("first") || q.includes("start") || q.includes("morning") || q.includes("order")) {
    answer = morningSight
      ? `On Day 1, your first scheduled stop is "${morningSight.title}" (${morningSight.startTime}–${morningSight.endTime}). Starting popular outdoor or monument stops early usually reduces midday sun and queues.`
      : `Add a morning attraction in the Itinerary tab to anchor Day 1 of your trip.`;

    if (firstDayStops.length > 1) {
      verifiedFactsReferenced.push(
        `Day 1 sequence: ${firstDayStops.map((s) => `${s.startTime} ${s.title}`).join(" → ")}`
      );
    }
    estimatesOrSuggestions.push(
      "Tap 'Directions' in the Maps Navigation tab right before departing to verify real-time travel durations."
    );
  } else if (q.includes("carry") || q.includes("pack") || q.includes("weather") || q.includes("season") || q.includes("wear")) {
    const seasonNote = curatedDest
      ? `Typical season guide for ${curatedDest.name}: ${curatedDest.bestSeason}`
      : `Check a live local weather forecast for ${trip.destinationName} 3–5 days before departure.`;

    answer = `Here is a practical packing checklist based on your planned ${trip.interests.join(", ")} interests in ${trip.destinationName}. ${seasonNote}`;
    estimatesOrSuggestions.push(
      "Comfortable walking footwear, reusable water bottle, power bank, digital + paper ID/booking copies, and modest attire for any religious or heritage sites.",
      ...(trip.interests.includes("Beaches")
        ? ["Sunscreen, swimwear, sunglasses, and a quick-dry towel for coastal stops."]
        : []),
      ...(trip.interests.includes("Nature") || trip.interests.includes("Adventure")
        ? ["Light wind/rain layer and a compact daypack for outdoor trails."]
        : [])
    );
  } else {
    answer = `Based on your saved ${trip.durationDays}-day ${trip.destinationName} plan (${totalStops} scheduled stops, estimated spend ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}), your itinerary pairs ${trip.interests.slice(0, 3).join(", ")} stops with daily food category guides.`;
    estimatesOrSuggestions.push(
      "Use 'Edit Trip Details', '+ Add Activity', or 'Regenerate Day' in the Itinerary tab to customize your schedule—this read-only guide never alters saved records automatically.",
      "Open the Budget & Expenses tab to adjust any of the 7 expense categories and download a full PDF copy."
    );
  }

  const structured: TripAdvisorResponse = {
    answer,
    verifiedFactsReferenced,
    estimatesOrSuggestions,
    uncertainties,
  };

  const formattedMessage = [
    structured.answer,
    `Saved Trip Facts:\n${structured.verifiedFactsReferenced.map((f) => `- ${f}`).join("\n")}`,
    `Estimates & Suggestions:\n${structured.estimatesOrSuggestions.map((s) => `- ${s}`).join("\n")}`,
    `Verify Externally:\n${structured.uncertainties.map((u) => `- ${u}`).join("\n")}`,
  ].join("\n\n");

  const [userMsg, assistantMsg] = await prisma.$transaction([
    prisma.travelAssistantMessage.create({
      data: {
        tripId: params.tripId,
        role: "USER",
        content: params.question.trim(),
      },
      select: { id: true },
    }),
    prisma.travelAssistantMessage.create({
      data: {
        tripId: params.tripId,
        role: "ASSISTANT",
        content: formattedMessage,
      },
      select: { id: true },
    }),
  ]);

  return {
    response: structured,
    formattedMessage,
    userMessageId: userMsg.id,
    assistantMessageId: assistantMsg.id,
  };
}
