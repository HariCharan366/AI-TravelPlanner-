import { prisma } from "@/lib/prisma";
import {
  buildTripDateList,
  calculateDurationDays,
  parseIsoDateOnly,
} from "@/lib/utils";
import {
  calculateBudgetSummary,
  convertFromInrEstimate,
  convertToInrEstimate,
} from "@/lib/budget/calculator";
import {
  findCuratedDestination,
  normalizeText,
  type CuratedAttractionItem,
  type CuratedDestination,
  type CuratedFoodGuideItem,
  type StyleDailyCostBaselineInr,
} from "@/lib/planner/destinations";
import { estimateDestinationTotalInr } from "@/lib/planner/recommendations";
import type {
  ActivityCategory,
  ActivityPeriod,
  ActivitySourceType,
  CreateTripInput,
  ExpenseCategory,
  TravelStyle,
} from "@/lib/validation/trip";

export const INTERNAL_PLANNER_VERSION = "TravelMate-RuleEngine-v2";

export interface GeneratedTripResult {
  tripId: string;
  warnings: string[];
  deduplicated: boolean;
}

export interface PlannedActivityDraft {
  orderIndex: number;
  period: ActivityPeriod;
  category: ActivityCategory;
  title: string;
  description: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  estimatedCost: number;
  costBasis: string;
  googlePlaceId: string | null;
  sourceType: ActivitySourceType;
  isVerifiedPlace: boolean;
  cuisineType: string | null;
}

export interface PlannedDayDraft {
  dayNumber: number;
  date: Date;
  title: string;
  summary: string;
  practicalTip: string;
  activities: PlannedActivityDraft[];
}

export interface PlannedExpenseDraft {
  category: ExpenseCategory;
  estimatedAmount: number;
  notes: string;
}

const DEFAULT_COST_BASELINE_INR: Record<TravelStyle, StyleDailyCostBaselineInr> = {
  BUDGET: {
    accommodationPerRoomNight: 1800,
    foodPerPersonDay: 700,
    localTransportPerPersonDay: 400,
    attractionsPerPersonDay: 300,
    activitiesPerPersonDay: 350,
    shoppingPerPersonDay: 350,
    miscPerPersonDay: 250,
  },
  MODERATE: {
    accommodationPerRoomNight: 4500,
    foodPerPersonDay: 1400,
    localTransportPerPersonDay: 900,
    attractionsPerPersonDay: 650,
    activitiesPerPersonDay: 800,
    shoppingPerPersonDay: 850,
    miscPerPersonDay: 450,
  },
  LUXURY: {
    accommodationPerRoomNight: 14500,
    foodPerPersonDay: 3400,
    localTransportPerPersonDay: 2300,
    attractionsPerPersonDay: 1300,
    activitiesPerPersonDay: 2200,
    shoppingPerPersonDay: 2000,
    miscPerPersonDay: 1000,
  },
};

function scoreAttractionCandidate(
  item: CuratedAttractionItem,
  params: {
    interests: string[];
    prefLower: string;
    seedOffset: number;
    idx: number;
  }
): number {
  let score = 0;
  for (const interest of params.interests) {
    if (item.interests.includes(interest)) {
      score += 20;
    }
  }
  if (params.prefLower.includes("family") && item.familyFriendly) {
    score += 12;
  }
  if (
    (params.prefLower.includes("relaxed") || params.prefLower.includes("less crowded")) &&
    item.relaxedPaceFriendly
  ) {
    score += 12;
  }
  if (params.prefLower.includes("avoid expensive") && item.estimatedEntryInrPerPerson === 0) {
    score += 18;
  }
  // Small deterministic tie-breaker when regenerating days with a new focus note
  const textMatchBonus = params.prefLower
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .reduce((acc, word) => {
      const hay = `${item.title} ${item.description} ${item.interests.join(" ")}`.toLowerCase();
      return acc + (hay.includes(word) ? 15 : 0);
    }, 0);

  return score + textMatchBonus - ((params.idx + params.seedOffset) % 5);
}

function getFoodCostInCurrency(
  food: CuratedFoodGuideItem,
  style: TravelStyle,
  travellersCount: number,
  currency: string
): number {
  const perPersonInr =
    style === "BUDGET"
      ? food.budgetCostPerPersonInr
      : style === "LUXURY"
        ? food.luxuryCostPerPersonInr
        : food.moderateCostPerPersonInr;
  return convertFromInrEstimate(perPersonInr * travellersCount, currency);
}

function buildGenericExploreStop(params: {
  dayNumber: number;
  destinationName: string;
  period: ActivityPeriod;
  interests: string[];
}): PlannedActivityDraft {
  const primaryInterest = params.interests[0] ?? "Local Exploration";
  const slotMap = {
    MORNING: {
      startTime: "09:30",
      endTime: "11:30",
      durationMinutes: 120,
      title: `Morning ${primaryInterest} & Central Neighborhood Walk`,
      description: `Self-guided exploration in ${params.destinationName} tailored to ${primaryInterest.toLowerCase()}. Open Google Maps links to discover nearby rated landmarks before setting out.`,
    },
    AFTERNOON: {
      startTime: "14:45",
      endTime: "16:30",
      durationMinutes: 105,
      title: `Afternoon Local Heritage, Parks & Markets Exploration`,
      description: `Flexible afternoon sightseeing block in ${params.destinationName}. Use the Maps Navigation tab to search nearby parks, museums, or artisan streets.`,
    },
    EVENING: {
      startTime: "17:30",
      endTime: "19:00",
      durationMinutes: 90,
      title: `Evening Waterfront / Pedestrian Promenade Walk`,
      description: `Unhurried sunset stroll in a well-lit pedestrian district of ${params.destinationName}—confirm local conditions and transit timings externally.`,
    },
  }[params.period];

  return {
    orderIndex: 0,
    period: params.period,
    category: "ATTRACTION",
    title: slotMap.title,
    description: slotMap.description,
    startTime: slotMap.startTime,
    endTime: slotMap.endTime,
    durationMinutes: slotMap.durationMinutes,
    estimatedCost: 0,
    costBasis: "Public self-guided exploration estimate (any optional entry tickets vary)",
    googlePlaceId: null,
    sourceType: "UNVERIFIED_SUGGESTION",
    isVerifiedPlace: false,
    cuisineType: null,
  };
}

function buildGenericFoodStop(params: {
  destinationName: string;
  period: "AFTERNOON" | "EVENING";
  style: TravelStyle;
  travellersCount: number;
  currency: string;
  vegetarianPref: boolean;
}): PlannedActivityDraft {
  const mealLabel = params.period === "AFTERNOON" ? "Lunch" : "Dinner";
  const timeBlock =
    params.period === "AFTERNOON"
      ? { startTime: "12:30", endTime: "13:45", durationMinutes: 75 }
      : { startTime: "19:30", endTime: "20:45", durationMinutes: 75 };

  const tierInr = params.style === "BUDGET" ? 280 : params.style === "LUXURY" ? 1600 : 650;
  const vegPrefix = params.vegetarianPref ? "Vegetarian-Friendly " : "";
  const cost = convertFromInrEstimate(tierInr * params.travellersCount, params.currency);

  return {
    orderIndex: 0,
    period: params.period,
    category: "RESTAURANT",
    title: `${vegPrefix}Local ${mealLabel} Category in ${params.destinationName}`,
    description: `Planning food category block rather than a fabricated venue name. Tap "Search in Google Maps" on this stop to compare live open restaurants and real menus nearby.`,
    startTime: timeBlock.startTime,
    endTime: timeBlock.endTime,
    durationMinutes: timeBlock.durationMinutes,
    estimatedCost: cost,
    costBasis: `Estimated ${params.style.toLowerCase()} ${mealLabel.toLowerCase()} for ${params.travellersCount}`,
    googlePlaceId: null,
    sourceType: "UNVERIFIED_SUGGESTION",
    isVerifiedPlace: false,
    cuisineType: params.vegetarianPref ? "Vegetarian-Friendly Regional" : "Regional Local Dining",
  };
}

function buildCuratedFoodStop(params: {
  foodGuide: CuratedFoodGuideItem;
  period: "AFTERNOON" | "EVENING";
  style: TravelStyle;
  travellersCount: number;
  currency: string;
  vegetarianPref: boolean;
}): PlannedActivityDraft {
  const timeBlock =
    params.period === "AFTERNOON"
      ? { startTime: "12:30", endTime: "13:45", durationMinutes: 75 }
      : { startTime: "19:30", endTime: "20:45", durationMinutes: 75 };

  const cost = getFoodCostInCurrency(
    params.foodGuide,
    params.style,
    params.travellersCount,
    params.currency
  );
  const mealTitle =
    params.period === "AFTERNOON"
      ? `Midday Lunch: ${params.foodGuide.title}`
      : `Evening Dinner: ${params.foodGuide.title}`;

  return {
    orderIndex: 0,
    period: params.period,
    category: "RESTAURANT",
    title: mealTitle,
    description: `${params.foodGuide.description} Area: ${params.foodGuide.areaLabel}.${params.vegetarianPref ? " Matches your vegetarian preference." : ""} Verify specific open venues directly in Google Maps.`,
    startTime: timeBlock.startTime,
    endTime: timeBlock.endTime,
    durationMinutes: timeBlock.durationMinutes,
    estimatedCost: cost,
    costBasis: `Estimated ${params.style.toLowerCase()} meal range for ${params.travellersCount}`,
    googlePlaceId: `curated-food:${params.foodGuide.id}`,
    sourceType: "CURATED_GUIDE",
    isVerifiedPlace: true,
    cuisineType: params.foodGuide.cuisineType,
  };
}

function mapAttractionToDraft(params: {
  attraction: CuratedAttractionItem;
  period: ActivityPeriod;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  travellersCount: number;
  currency: string;
}): PlannedActivityDraft {
  const estTotal =
    params.attraction.estimatedEntryInrPerPerson > 0
      ? convertFromInrEstimate(
          params.attraction.estimatedEntryInrPerPerson * params.travellersCount,
          params.currency
        )
      : 0;

  return {
    orderIndex: 0,
    period: params.period,
    category: params.attraction.category,
    title: params.attraction.title,
    description: `${params.attraction.description} Why recommended: ${params.attraction.recommendationReason} (${params.attraction.areaLabel})`,
    startTime: params.startTime,
    endTime: params.endTime,
    durationMinutes: params.durationMinutes,
    estimatedCost: estTotal,
    costBasis: params.attraction.costBasisNote,
    googlePlaceId: `curated:${params.attraction.id}`,
    sourceType: "CURATED_GUIDE",
    isVerifiedPlace: true,
    cuisineType: null,
  };
}

function buildDayPlanInternal(params: {
  curatedDest: CuratedDestination | null;
  destinationName: string;
  dayNumber: number;
  date: Date;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  prefLower: string;
  usedAttractionIds: Set<string>;
  seedOffset?: number;
}): {
  day: PlannedDayDraft;
  curatedStopsCount: number;
  unverifiedStopsCount: number;
} {
  const relaxedPace =
    params.prefLower.includes("relaxed") || params.prefLower.includes("low walking");
  const vegetarianPref =
    params.prefLower.includes("vegetarian") || params.prefLower.includes("vegan");

  let curatedStopsCount = 0;
  let unverifiedStopsCount = 0;

  const availableAttractions = params.curatedDest
    ? params.curatedDest.attractions
        .filter((a) => !params.usedAttractionIds.has(a.id))
        .map((a, idx) => ({
          item: a,
          score: scoreAttractionCandidate(a, {
            interests: params.interests,
            prefLower: params.prefLower,
            seedOffset: params.seedOffset ?? 0,
            idx,
          }),
        }))
        .sort((a, b) => b.score - a.score)
        .map((s) => s.item)
    : [];

  const pickAttractionForPeriod = (preferredPeriod: ActivityPeriod): CuratedAttractionItem | null => {
    const exactIdx = availableAttractions.findIndex((a) => a.periodHint === preferredPeriod);
    if (exactIdx >= 0) {
      const [chosen] = availableAttractions.splice(exactIdx, 1);
      if (chosen) {
        params.usedAttractionIds.add(chosen.id);
        return chosen;
      }
    }
    const fallback = availableAttractions.shift() ?? null;
    if (fallback) {
      params.usedAttractionIds.add(fallback.id);
    }
    return fallback;
  };

  const activities: PlannedActivityDraft[] = [];

  // 1. Morning Block (09:00 - 11:30)
  const morningSpot = pickAttractionForPeriod("MORNING");
  if (morningSpot) {
    curatedStopsCount += 1;
    activities.push(
      mapAttractionToDraft({
        attraction: morningSpot,
        period: "MORNING",
        startTime: "09:00",
        endTime: morningSpot.typicalDurationMinutes >= 135 ? "11:30" : "11:00",
        durationMinutes: Math.min(150, morningSpot.typicalDurationMinutes),
        travellersCount: params.travellersCount,
        currency: params.currency,
      })
    );
  } else {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericExploreStop({
        dayNumber: params.dayNumber,
        destinationName: params.destinationName,
        period: "MORNING",
        interests: params.interests,
      })
    );
  }

  // 2. Afternoon Lunch Break (12:30 - 13:45)
  const lunchFood =
    params.curatedDest?.foodGuides[
      (params.dayNumber - 1) % Math.max(1, params.curatedDest.foodGuides.length)
    ] ?? null;
  if (lunchFood) {
    curatedStopsCount += 1;
    activities.push(
      buildCuratedFoodStop({
        foodGuide: lunchFood,
        period: "AFTERNOON",
        style: params.travelStyle,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
      })
    );
  } else {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericFoodStop({
        destinationName: params.destinationName,
        period: "AFTERNOON",
        style: params.travelStyle,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
      })
    );
  }

  // 3. Afternoon Sightseeing (14:30 - 16:30) — skipped when user requested relaxed pacing if evening activity is scheduled
  const afternoonSpot = pickAttractionForPeriod("AFTERNOON");
  if (!relaxedPace || afternoonSpot) {
    if (afternoonSpot) {
      curatedStopsCount += 1;
      activities.push(
        mapAttractionToDraft({
          attraction: afternoonSpot,
          period: "AFTERNOON",
          startTime: "14:30",
          endTime: afternoonSpot.typicalDurationMinutes >= 120 ? "16:30" : "16:15",
          durationMinutes: Math.min(130, afternoonSpot.typicalDurationMinutes),
          travellersCount: params.travellersCount,
          currency: params.currency,
        })
      );
    } else if (!relaxedPace) {
      unverifiedStopsCount += 1;
      activities.push(
        buildGenericExploreStop({
          dayNumber: params.dayNumber,
          destinationName: params.destinationName,
          period: "AFTERNOON",
          interests: params.interests,
        })
      );
    }
  }

  // 4. Evening Activity (17:15 - 19:00)
  const eveningSpot = pickAttractionForPeriod("EVENING");
  if (eveningSpot) {
    curatedStopsCount += 1;
    activities.push(
      mapAttractionToDraft({
        attraction: eveningSpot,
        period: "EVENING",
        startTime: "17:15",
        endTime: "19:00",
        durationMinutes: Math.min(105, eveningSpot.typicalDurationMinutes),
        travellersCount: params.travellersCount,
        currency: params.currency,
      })
    );
  } else if (!relaxedPace || activities.length < 3) {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericExploreStop({
        dayNumber: params.dayNumber,
        destinationName: params.destinationName,
        period: "EVENING",
        interests: params.interests,
      })
    );
  }

  // 5. Evening Dinner Category (19:30 - 20:45)
  const dinnerFood =
    params.curatedDest?.foodGuides[
      params.dayNumber % Math.max(1, params.curatedDest.foodGuides.length)
    ] ?? lunchFood;
  if (dinnerFood) {
    curatedStopsCount += 1;
    activities.push(
      buildCuratedFoodStop({
        foodGuide: dinnerFood,
        period: "EVENING",
        style: params.travelStyle,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
      })
    );
  } else {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericFoodStop({
        destinationName: params.destinationName,
        period: "EVENING",
        style: params.travelStyle,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
      })
    );
  }

  const orderedActivities = activities.map((act, idx) => ({ ...act, orderIndex: idx }));

  const firstHighlight = orderedActivities[0]?.title ?? params.destinationName;
  const dayTitle =
    morningSpot && eveningSpot
      ? `${morningSpot.areaLabel.split(",")[0] ?? morningSpot.title} & Evening Walk`
      : morningSpot
        ? `${morningSpot.title.split("(")[0]?.trim() ?? morningSpot.title} Highlights`
        : `Day ${params.dayNumber} — ${params.destinationName} Exploration`;

  const dayTip =
    params.curatedDest?.practicalTips[
      (params.dayNumber - 1) % Math.max(1, params.curatedDest.practicalTips.length)
    ] ??
    "Verify attraction hours, local transit frequency, and weather conditions directly before heading out.";

  return {
    day: {
      dayNumber: params.dayNumber,
      date: params.date,
      title: dayTitle,
      summary: `Balanced ${relaxedPace ? "relaxed-pace" : "full-day"} schedule featuring ${firstHighlight} alongside planned meal breaks—with external Google Maps links for every stop.`,
      practicalTip: dayTip,
      activities: orderedActivities,
    },
    curatedStopsCount,
    unverifiedStopsCount,
  };
}

function buildExpensesForTrip(params: {
  curatedDest: CuratedDestination | null;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  currency: string;
  travelStyle: TravelStyle;
  prefLower: string;
}): {
  expenses: PlannedExpenseDraft[];
  budgetGuidanceTips: string[];
} {
  const baseline = (params.curatedDest?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR)[
    params.travelStyle
  ];
  const lowCostFocus =
    params.travelStyle === "BUDGET" ||
    params.prefLower.includes("avoid expensive") ||
    params.prefLower.includes("cheap");

  const estInr = estimateDestinationTotalInr({
    baseline,
    durationDays: params.durationDays,
    travellersCount: params.travellersCount,
    lowCostFocus,
  });

  const userBudgetInr = convertToInrEstimate(params.totalBudget, params.currency);
  const rooms = Math.max(1, Math.ceil(params.travellersCount / 2));
  const nights = Math.max(1, params.durationDays - 1);

  const expenses: PlannedExpenseDraft[] = [
    {
      category: "ACCOMMODATION",
      estimatedAmount: convertFromInrEstimate(estInr.accommodation, params.currency),
      notes: `Estimated ${params.travelStyle.toLowerCase()} lodging for ${nights} night${nights === 1 ? "" : "s"} (${rooms} room${rooms === 1 ? "" : "s"}) — verify live rates externally.`,
    },
    {
      category: "LOCAL_TRANSPORT",
      estimatedAmount: convertFromInrEstimate(estInr.localTransport, params.currency),
      notes: `Estimated local transit/cabs across ${params.durationDays} days for ${params.travellersCount}.`,
    },
    {
      category: "FOOD",
      estimatedAmount: convertFromInrEstimate(estInr.food, params.currency),
      notes: `Estimated daily meals and refreshments for ${params.travellersCount} traveller${params.travellersCount === 1 ? "" : "s"}.`,
    },
    {
      category: "ATTRACTIONS",
      estimatedAmount: convertFromInrEstimate(estInr.attractions, params.currency),
      notes: "Estimated public monument & museum entry allowances (verify live counter prices).",
    },
    {
      category: "ACTIVITIES",
      estimatedAmount: convertFromInrEstimate(estInr.activities, params.currency),
      notes: "Estimated optional local tours or experiences.",
    },
    {
      category: "SHOPPING",
      estimatedAmount: convertFromInrEstimate(estInr.shopping, params.currency),
      notes: "Optional souvenirs & market allowance (easily adjustable in Budget tab).",
    },
    {
      category: "MISCELLANEOUS",
      estimatedAmount: convertFromInrEstimate(estInr.misc, params.currency),
      notes: "Contingency buffer for tips, SIM/data, or local incidentals.",
    },
  ];

  const budgetGuidanceTips: string[] = [];
  if (estInr.total > userBudgetInr) {
    const budgetModeInr = estimateDestinationTotalInr({
      baseline: (params.curatedDest?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR).BUDGET,
      durationDays: params.durationDays,
      travellersCount: params.travellersCount,
      lowCostFocus: true,
    });
    const budgetModeCost = convertFromInrEstimate(budgetModeInr.total, params.currency);
    budgetGuidanceTips.push(
      `Budget Alert: Typical ${params.travelStyle.toLowerCase()} estimates exceed your stated ${params.totalBudget} ${params.currency} cap. Consider trimming Shopping/Activities in the Budget tab, prioritizing free walks, or switching to Budget-style stays (est. ~${budgetModeCost} ${params.currency}).`
    );
  }

  return { expenses, budgetGuidanceTips };
}

export async function generateAndSaveTrip(params: {
  userId: string;
  input: CreateTripInput;
}): Promise<GeneratedTripResult> {
  const startedAt = Date.now();
  const { userId, input } = params;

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
  const tripDates = buildTripDateList(departureDate, durationDays);

  const userPreferences = await prisma.userPreference.findUnique({
    where: { userId },
    select: {
      preferredCuisines: true,
      accessibilityNeeds: true,
      additionalNotes: true,
    },
  });

  const curatedDest =
    findCuratedDestination(input.destinationPlaceId) ??
    findCuratedDestination(input.destinationName);

  const normalizedPlaceId =
    curatedDest !== null
      ? `curated:${curatedDest.id}`
      : input.destinationPlaceId ||
        `custom:${normalizeText(input.destinationName).replace(/\s+/g, "-") || "destination"}`;

  const displayDestination = curatedDest?.fullName ?? input.destinationName.trim();
  const prefCombined = [
    input.additionalPreferences ?? "",
    userPreferences?.preferredCuisines.join(" ") ?? "",
    userPreferences?.accessibilityNeeds.join(" ") ?? "",
    userPreferences?.additionalNotes ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const usedAttractionIds = new Set<string>();
  const plannedDays: PlannedDayDraft[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;

  for (let i = 0; i < durationDays; i++) {
    const dayNum = i + 1;
    const date = tripDates[i]!;
    const res = buildDayPlanInternal({
      curatedDest,
      destinationName: displayDestination,
      dayNumber: dayNum,
      date,
      travellersCount: input.travellersCount,
      currency: input.currency,
      travelStyle: input.travelStyle,
      interests: input.interests,
      prefLower: prefCombined,
      usedAttractionIds,
    });
    plannedDays.push(res.day);
    verifiedCount += res.curatedStopsCount;
    unverifiedCount += res.unverifiedStopsCount;
  }

  const { expenses, budgetGuidanceTips } = buildExpensesForTrip({
    curatedDest,
    durationDays,
    travellersCount: input.travellersCount,
    totalBudget: input.totalBudget,
    currency: input.currency,
    travelStyle: input.travelStyle,
    prefLower: prefCombined,
  });

  const warnings: string[] = [];
  if (!curatedDest) {
    warnings.push(
      `Structured static guide is unavailable for "${displayDestination}", so an adaptable general itinerary template was created. Use Google Maps search links on each stop to verify exact venues.`
    );
  }
  if (budgetGuidanceTips.length > 0) {
    warnings.push(budgetGuidanceTips[0]!);
  }

  const matchedInterests = curatedDest
    ? input.interests.filter((i) => curatedDest.interests.includes(i))
    : input.interests;

  const overviewDescription = curatedDest
    ? `${curatedDest.summary} Recommended for your ${durationDays}-day ${input.travelStyle.toLowerCase()} trip focusing on ${matchedInterests.join(", ") || input.interests.join(", ")}. Best season: ${curatedDest.bestSeason}`
    : `${durationDays}-day custom ${input.travelStyle.toLowerCase()} travel framework for ${displayDestination} tailored around ${input.interests.join(", ")}. All schedules and expenses are editable estimates—verify live venues via Google Maps links.`;

  const practicalTips = [
    ...budgetGuidanceTips,
    ...(curatedDest?.practicalTips ?? [
      `Use the Maps Navigation panel to open ${displayDestination} in Google Maps and check local transit directions.`,
      "Confirm hotel bookings, live attraction hours, and local seasonal weather externally before departure.",
    ]),
    "All ticket costs, meal ranges, and lodging totals are planning estimates only.",
  ].slice(0, 6);

  const summaryCalc = calculateBudgetSummary({
    totalBudget: input.totalBudget,
    travellersCount: input.travellersCount,
    currency: input.currency,
    expenses: expenses.map((e) => ({
      category: e.category,
      estimatedAmount: e.estimatedAmount,
      notes: e.notes,
    })),
  });

  const tripTitle = `${curatedDest?.name ?? displayDestination.split(",")[0]} ${durationDays}-Day ${
    input.interests[0] ?? "Travel"
  } Plan`;

  const created = await prisma.$transaction(async (tx) => {
    return tx.trip.create({
      data: {
        userId,
        idempotencyKey: input.idempotencyKey || null,
        title: tripTitle,
        destinationName: displayDestination,
        destinationPlaceId: normalizedPlaceId,
        originName: input.originName || null,
        originPlaceId: input.originPlaceId || null,
        departureDate,
        returnDate,
        durationDays,
        travellersCount: input.travellersCount,
        totalBudget: input.totalBudget,
        currency: summaryCalc.currency,
        travelStyle: input.travelStyle,
        interests: input.interests,
        additionalPreferences: input.additionalPreferences || null,
        overviewDescription,
        status: "SAVED",
        practicalTips,
        excludedExpenses: summaryCalc.excludedExpenses,
        days: {
          create: plannedDays.map((day) => ({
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
                travelMinutesFromPrev: null,
                travelDistanceMeters: null,
                googlePlaceId: act.googlePlaceId,
                sourceType: act.sourceType,
                isVerifiedPlace: act.isVerifiedPlace,
                cuisineType: act.cuisineType,
              })),
            },
          })),
        },
        expenses: {
          create: expenses.map((exp) => ({
            category: exp.category,
            estimatedAmount: exp.estimatedAmount,
            currency: summaryCalc.currency,
            notes: exp.notes,
          })),
        },
        generationMetadata: {
          create: {
            generationType: "FULL_TRIP",
            model: INTERNAL_PLANNER_VERSION,
            promptVersion: "static-rule-v2",
            placesRetrievedCount: curatedDest ? curatedDest.attractions.length : 0,
            verifiedActivitiesCount: verifiedCount,
            unverifiedActivitiesCount: unverifiedCount,
            routesComputedCount: 0,
            warnings,
            latencyMs: Date.now() - startedAt,
            status: warnings.length > 0 ? "PARTIAL" : "SUCCESS",
          },
        },
      },
      select: { id: true },
    });
  });

  return {
    tripId: created.id,
    warnings,
    deduplicated: false,
  };
}

export function generateSingleDayPreview(params: {
  destinationName: string;
  destinationPlaceId: string;
  dayNumber: number;
  date: Date;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  existingUsedRefs: string[];
  focusNote: string;
}): {
  day: PlannedDayDraft;
  warnings: string[];
  verifiedCount: number;
  unverifiedCount: number;
} {
  const curatedDest =
    findCuratedDestination(params.destinationPlaceId) ??
    findCuratedDestination(params.destinationName);

  const usedSet = new Set<string>(
    params.existingUsedRefs.map((ref) =>
      ref.startsWith("curated:") ? ref.slice("curated:".length) : ref
    )
  );

  const res = buildDayPlanInternal({
    curatedDest,
    destinationName: curatedDest?.fullName ?? params.destinationName,
    dayNumber: params.dayNumber,
    date: params.date,
    travellersCount: params.travellersCount,
    currency: params.currency,
    travelStyle: params.travelStyle,
    interests: params.interests,
    prefLower: params.focusNote.toLowerCase(),
    usedAttractionIds: usedSet,
    seedOffset: (Date.now() % 7) + params.dayNumber,
  });

  const warnings: string[] = [];
  if (!curatedDest) {
    warnings.push(
      `Generated an adaptable day plan for "${params.destinationName}"—verify venue names and timings in Google Maps.`
    );
  } else if (res.unverifiedStopsCount > 0) {
    warnings.push(
      "Additional curated landmarks were already used on other days, so open exploration slots were included to avoid repeating stops."
    );
  }

  return {
    day: {
      ...res.day,
      title: params.focusNote.trim()
        ? `Refreshed: ${res.day.title}`
        : res.day.title,
    },
    warnings,
    verifiedCount: res.curatedStopsCount,
    unverifiedCount: res.unverifiedStopsCount,
  };
}
