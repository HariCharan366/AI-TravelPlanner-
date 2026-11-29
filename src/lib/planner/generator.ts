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
  roundMoney,
} from "@/lib/budget/calculator";
import {
  findCuratedDestination,
  normalizeText,
  type CuratedAttractionItem,
  type CuratedDestination,
  type CuratedFoodGuideItem,
  type StyleDailyCostBaselineInr,
} from "@/lib/planner/destinations";
import {
  calculateHaversineDistanceMeters,
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import {
  lookupPublicLandmarksForCity,
  type PublicLandmarkItem,
} from "@/lib/planner/public-places";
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
  travelDistanceMeters: number | null;
  googlePlaceId: string | null;
  sourceType: ActivitySourceType;
  isVerifiedPlace: boolean;
  cuisineType: string | null;
  coords?: { lat: number; lng: number } | null;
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
    accommodationPerRoomNight: 1600,
    foodPerPersonDay: 650,
    localTransportPerPersonDay: 350,
    attractionsPerPersonDay: 250,
    activitiesPerPersonDay: 300,
    shoppingPerPersonDay: 300,
    miscPerPersonDay: 200,
  },
  MODERATE: {
    accommodationPerRoomNight: 4200,
    foodPerPersonDay: 1300,
    localTransportPerPersonDay: 850,
    attractionsPerPersonDay: 550,
    activitiesPerPersonDay: 700,
    shoppingPerPersonDay: 750,
    miscPerPersonDay: 400,
  },
  LUXURY: {
    accommodationPerRoomNight: 13500,
    foodPerPersonDay: 3200,
    localTransportPerPersonDay: 2200,
    attractionsPerPersonDay: 1200,
    activitiesPerPersonDay: 2000,
    shoppingPerPersonDay: 1800,
    miscPerPersonDay: 900,
  },
};

function scoreAttractionCandidate(
  item: CuratedAttractionItem,
  params: {
    interests: string[];
    prefLower: string;
    seedOffset: number;
    idx: number;
    budgetConstrained: boolean;
  }
): number {
  let score = 0;
  for (const interest of params.interests) {
    if (item.interests.includes(interest)) {
      score += 20;
    }
  }

  // Highlight iconic temples, historical monuments, and forts prominently
  const t = `${item.title} ${item.description}`.toLowerCase();
  if (
    t.includes("temple") ||
    t.includes("fort") ||
    t.includes("palace") ||
    t.includes("stupa") ||
    t.includes("shrine") ||
    t.includes("caves") ||
    t.includes("monument")
  ) {
    score += 10;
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
  if (
    (params.budgetConstrained || params.prefLower.includes("avoid expensive")) &&
    item.estimatedEntryInrPerPerson <= 100
  ) {
    score += 22;
  }

  const textMatchBonus = params.prefLower
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .reduce((acc, word) => {
      const hay = `${item.title} ${item.description} ${item.interests.join(" ")}`.toLowerCase();
      return acc + (hay.includes(word) ? 15 : 0);
    }, 0);

  return score + textMatchBonus - ((params.idx + params.seedOffset) % 5);
}

function mapPublicLandmarkToCuratedCandidate(item: PublicLandmarkItem): {
  attraction: CuratedAttractionItem;
  coords: { lat: number; lng: number };
} {
  const isTemple = item.kind === "TEMPLE";
  const isHistorical = item.kind === "HISTORICAL";
  const periodHint: "MORNING" | "AFTERNOON" | "EVENING" = isTemple
    ? "MORNING"
    : isHistorical
      ? "AFTERNOON"
      : "EVENING";

  return {
    attraction: {
      id: item.osmId,
      title: item.title,
      category: "ATTRACTION",
      periodHint,
      interests: isTemple
        ? ["Religious or heritage sites", "Culture", "Architecture"]
        : isHistorical
          ? ["History", "Architecture", "Culture", "Photography"]
          : ["Nature", "Relaxation", "Photography"],
      description: `${
        isTemple
          ? "Famous local temple / sacred heritage site"
          : isHistorical
            ? "Historical monument / cultural heritage landmark"
            : "Local park / scenic sightseeing attraction"
      } in ${item.areaLabel}.`,
      recommendationReason: `Publicly mapped ${item.kind.toLowerCase()} landmark covering key local sights.`,
      areaLabel: item.areaLabel,
      typicalDurationMinutes: 105,
      estimatedEntryInrPerPerson: isTemple ? 0 : 40,
      costBasisNote: isTemple
        ? "Public darshan typically free; confirm special queue/timings externally."
        : "Indicative nominal public entry allowance; verify live fees at gate.",
      mapSearchQuery: `${item.title} ${item.areaLabel}`,
      familyFriendly: true,
      relaxedPaceFriendly: true,
    },
    coords: { lat: item.lat, lng: item.lng },
  };
}

function buildGenericThematicExploreStop(params: {
  dayNumber: number;
  destinationName: string;
  period: ActivityPeriod;
  interests: string[];
}): PlannedActivityDraft {
  const cityShort = params.destinationName.split(",")[0]?.trim() || params.destinationName;

  if (params.period === "MORNING") {
    return {
      orderIndex: 0,
      period: "MORNING",
      category: "ATTRACTION",
      title: `Famous Temples & Heritage Morning Visit in ${cityShort}`,
      description: `Dedicate morning hours to prominent local temples and historic shrines around ${cityShort}. Tap "Open in Google Maps" to pick top-rated sacred sites nearby.`,
      startTime: "08:30",
      endTime: "10:45",
      durationMinutes: 135,
      estimatedCost: 0,
      costBasis: "Public darshan/free temple entry (voluntary offerings excluded)",
      travelDistanceMeters: null,
      googlePlaceId: null,
      sourceType: "UNVERIFIED_SUGGESTION",
      isVerifiedPlace: false,
      cuisineType: null,
      coords: null,
    };
  }

  if (params.period === "AFTERNOON") {
    const focus = params.interests[0] ?? "History & Culture";
    return {
      orderIndex: 0,
      period: "AFTERNOON",
      category: "ATTRACTION",
      title: `Historical Monuments, Museums & ${focus} District Walk (${cityShort})`,
      description: `Explore historical forts, memorials, or local museums around ${cityShort}. Use the Google Maps link below to check opening hours and directions.`,
      startTime: "14:30",
      endTime: "16:30",
      durationMinutes: 120,
      estimatedCost: 0,
      costBasis: "Public heritage walk allowance (optional counter tickets vary)",
      travelDistanceMeters: null,
      googlePlaceId: null,
      sourceType: "UNVERIFIED_SUGGESTION",
      isVerifiedPlace: false,
      cuisineType: null,
      coords: null,
    };
  }

  return {
    orderIndex: 0,
    period: "EVENING",
    category: "ATTRACTION",
    title: `Main Bazaar, Civic Park & Evening Cultural Promenade (${cityShort})`,
    description: `Evening walk through ${cityShort}'s central market square or park before sampling famous local snacks.`,
    startTime: "17:30",
    endTime: "19:00",
    durationMinutes: 90,
    estimatedCost: 0,
    costBasis: "Free public town/park evening stroll",
    travelDistanceMeters: null,
    googlePlaceId: null,
    sourceType: "UNVERIFIED_SUGGESTION",
    isVerifiedPlace: false,
    cuisineType: null,
    coords: null,
  };
}

function buildFoodStopDraft(params: {
  destinationName: string;
  foodGuide: CuratedFoodGuideItem | null;
  famousDishes: string[];
  reasonableFoodArea: string;
  period: "AFTERNOON" | "EVENING";
  style: TravelStyle;
  travellersCount: number;
  currency: string;
  vegetarianPref: boolean;
  allocatedPerMealCost: number | null;
}): PlannedActivityDraft {
  const mealLabel = params.period === "AFTERNOON" ? "Lunch" : "Dinner";
  const timeBlock =
    params.period === "AFTERNOON"
      ? { startTime: "12:30", endTime: "13:45", durationMinutes: 75 }
      : { startTime: "19:30", endTime: "20:45", durationMinutes: 75 };

  if (params.foodGuide) {
    const tierInr =
      params.style === "BUDGET"
        ? params.foodGuide.budgetCostPerPersonInr
        : params.style === "LUXURY"
          ? params.foodGuide.luxuryCostPerPersonInr
          : params.foodGuide.moderateCostPerPersonInr;

    const rawCost = convertFromInrEstimate(tierInr * params.travellersCount, params.currency);
    const mealCost =
      params.allocatedPerMealCost !== null
        ? Math.min(rawCost, params.allocatedPerMealCost)
        : rawCost;

    return {
      orderIndex: 0,
      period: params.period,
      category: "RESTAURANT",
      title: `Reasonable ${mealLabel}: ${params.foodGuide.title}`,
      description: `${params.foodGuide.description} Signature tastes: ${params.famousDishes.slice(0, 3).join(", ")}. Clean budget dining zone: ${params.foodGuide.areaLabel}.${params.vegetarianPref ? " Vegetarian-friendly focus." : ""} Tap Open in Google Maps for live ratings & prices.`,
      startTime: timeBlock.startTime,
      endTime: timeBlock.endTime,
      durationMinutes: timeBlock.durationMinutes,
      estimatedCost: mealCost,
      costBasis: `Budget-aligned meal estimate for ${params.travellersCount}`,
      travelDistanceMeters: null,
      googlePlaceId: `curated-food:${params.foodGuide.id}`,
      sourceType: "CURATED_GUIDE",
      isVerifiedPlace: true,
      cuisineType: params.foodGuide.cuisineType,
      coords: null,
    };
  }

  const cityShort = params.destinationName.split(",")[0]?.trim() || params.destinationName;
  const fallbackTierInr = params.style === "BUDGET" ? 180 : params.style === "LUXURY" ? 1200 : 400;
  const rawCost = convertFromInrEstimate(
    fallbackTierInr * params.travellersCount,
    params.currency
  );
  const mealCost =
    params.allocatedPerMealCost !== null ? Math.min(rawCost, params.allocatedPerMealCost) : rawCost;

  const dishSummary = params.famousDishes.slice(0, 2).join(" & ");

  return {
    orderIndex: 0,
    period: params.period,
    category: "RESTAURANT",
    title: `Famous Local Food & Reasonable ${mealLabel} in ${cityShort}`,
    description: `Recommended food zone (${params.reasonableFoodArea}) for ${dishSummary || "regional specialties"} at budget-friendly rates.${params.vegetarianPref ? " Prioritize pure vegetarian tiffins/thalis." : ""} Verify live venue reviews in Google Maps.`,
    startTime: timeBlock.startTime,
    endTime: timeBlock.endTime,
    durationMinutes: timeBlock.durationMinutes,
    estimatedCost: mealCost,
    costBasis: `Reasonable-cost meal estimate for ${params.travellersCount}`,
    travelDistanceMeters: null,
    googlePlaceId: null,
    sourceType: "UNVERIFIED_SUGGESTION",
    isVerifiedPlace: false,
    cuisineType: params.vegetarianPref ? "Vegetarian Regional" : "Famous Regional Dining",
    coords: null,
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
  budgetConstrained: boolean;
  isPublicLandmark?: boolean;
  explicitCoords?: { lat: number; lng: number } | null;
}): PlannedActivityDraft {
  const rawEst =
    params.attraction.estimatedEntryInrPerPerson > 0
      ? convertFromInrEstimate(
          params.attraction.estimatedEntryInrPerPerson * params.travellersCount,
          params.currency
        )
      : 0;

  const finalCost = params.budgetConstrained && rawEst > 200 ? Math.min(rawEst, 100) : rawEst;
  const stopProps = getActivityProperties({
    googlePlaceId: `curated:${params.attraction.id}`,
    category: params.attraction.category,
    title: params.attraction.title,
  });

  const coords =
    params.explicitCoords ??
    (stopProps.lat !== undefined && stopProps.lng !== undefined
      ? { lat: stopProps.lat, lng: stopProps.lng }
      : null);

  return {
    orderIndex: 0,
    period: params.period,
    category: params.attraction.category,
    title: params.attraction.title,
    description: `${params.attraction.description} Why visit: ${params.attraction.recommendationReason} | Area: ${params.attraction.areaLabel} | Best time: ${stopProps.bestTime} | ${stopProps.walkingLevel}`,
    startTime: params.startTime,
    endTime: params.endTime,
    durationMinutes: params.durationMinutes,
    estimatedCost: finalCost,
    costBasis: params.attraction.costBasisNote,
    travelDistanceMeters: null,
    googlePlaceId: params.isPublicLandmark
      ? params.attraction.id
      : `curated:${params.attraction.id}`,
    sourceType: "CURATED_GUIDE",
    isVerifiedPlace: true,
    cuisineType: null,
    coords,
  };
}

function attachInterStopDistances(activities: PlannedActivityDraft[]): PlannedActivityDraft[] {
  let prevSightCoords: { lat: number; lng: number } | null = null;
  return activities.map((act, idx) => {
    let distMeters: number | null = null;
    if (act.coords && prevSightCoords) {
      distMeters = calculateHaversineDistanceMeters(
        prevSightCoords.lat,
        prevSightCoords.lng,
        act.coords.lat,
        act.coords.lng
      );
    }
    if (act.coords) {
      prevSightCoords = act.coords;
    }
    return {
      ...act,
      orderIndex: idx,
      travelDistanceMeters: distMeters && distMeters >= 150 ? distMeters : null,
    };
  });
}

function buildDayPlanInternal(params: {
  curatedDest: CuratedDestination | null;
  publicLandmarks?: Array<{
    attraction: CuratedAttractionItem;
    coords: { lat: number; lng: number };
  }>;
  destinationName: string;
  destinationPlaceId: string;
  dayNumber: number;
  date: Date;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  prefLower: string;
  usedAttractionIds: Set<string>;
  budgetConstrained: boolean;
  allocatedPerMealCost: number | null;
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

  const lifestyle = getDestinationLifestyleGuide({
    destinationId: params.curatedDest?.id ?? params.destinationPlaceId,
    destinationName: params.destinationName,
  });

  let curatedStopsCount = 0;
  let unverifiedStopsCount = 0;

  const candidatePool: Array<{
    attraction: CuratedAttractionItem;
    explicitCoords?: { lat: number; lng: number };
    isPublic?: boolean;
  }> = params.curatedDest
    ? params.curatedDest.attractions.map((attraction) => ({ attraction }))
    : (params.publicLandmarks ?? []).map((p) => ({
        attraction: p.attraction,
        explicitCoords: p.coords,
        isPublic: true,
      }));

  const availableAttractions = candidatePool
    .filter((entry) => !params.usedAttractionIds.has(entry.attraction.id))
    .map((entry, idx) => ({
      entry,
      score: scoreAttractionCandidate(entry.attraction, {
        interests: params.interests,
        prefLower: params.prefLower,
        seedOffset: params.seedOffset ?? 0,
        idx,
        budgetConstrained: params.budgetConstrained,
      }),
    }))
    .sort((a, b) => b.score - a.score)
    .map((s) => s.entry);

  const pickAttractionForPeriod = (preferredPeriod: ActivityPeriod) => {
    const exactIdx = availableAttractions.findIndex(
      (e) => e.attraction.periodHint === preferredPeriod
    );
    if (exactIdx >= 0) {
      const [chosen] = availableAttractions.splice(exactIdx, 1);
      if (chosen) {
        params.usedAttractionIds.add(chosen.attraction.id);
        return chosen;
      }
    }
    const fallback = availableAttractions.shift() ?? null;
    if (fallback) {
      params.usedAttractionIds.add(fallback.attraction.id);
    }
    return fallback;
  };

  const activities: PlannedActivityDraft[] = [];

  // 1. Morning Block (08:30/09:00 - 11:30)
  const morningPick = pickAttractionForPeriod("MORNING");
  if (morningPick) {
    curatedStopsCount += 1;
    activities.push(
      mapAttractionToDraft({
        attraction: morningPick.attraction,
        period: "MORNING",
        startTime: "09:00",
        endTime: morningPick.attraction.typicalDurationMinutes >= 135 ? "11:30" : "11:00",
        durationMinutes: Math.min(150, morningPick.attraction.typicalDurationMinutes),
        travellersCount: params.travellersCount,
        currency: params.currency,
        budgetConstrained: params.budgetConstrained,
        isPublicLandmark: morningPick.isPublic,
        explicitCoords: morningPick.explicitCoords,
      })
    );
  } else {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericThematicExploreStop({
        dayNumber: params.dayNumber,
        destinationName: params.destinationName,
        period: "MORNING",
        interests: params.interests,
      })
    );
  }

  // 2. Afternoon Reasonable Meal / Famous Food Block (12:30 - 13:45)
  const lunchFood =
    params.curatedDest?.foodGuides[
      (params.dayNumber - 1) % Math.max(1, params.curatedDest.foodGuides.length)
    ] ?? null;
  if (lunchFood) curatedStopsCount += 1;
  else unverifiedStopsCount += 1;

  activities.push(
    buildFoodStopDraft({
      destinationName: params.destinationName,
      foodGuide: lunchFood,
      famousDishes: lifestyle.famousDishes,
      reasonableFoodArea: lifestyle.reasonableFoodArea,
      period: "AFTERNOON",
      style: params.budgetConstrained ? "BUDGET" : params.travelStyle,
      travellersCount: params.travellersCount,
      currency: params.currency,
      vegetarianPref,
      allocatedPerMealCost: params.allocatedPerMealCost,
    })
  );

  // 3. Afternoon Heritage / Sightseeing Block (14:30 - 16:30)
  const afternoonPick = pickAttractionForPeriod("AFTERNOON");
  if (!relaxedPace || afternoonPick) {
    if (afternoonPick) {
      curatedStopsCount += 1;
      activities.push(
        mapAttractionToDraft({
          attraction: afternoonPick.attraction,
          period: "AFTERNOON",
          startTime: "14:30",
          endTime: afternoonPick.attraction.typicalDurationMinutes >= 120 ? "16:30" : "16:15",
          durationMinutes: Math.min(130, afternoonPick.attraction.typicalDurationMinutes),
          travellersCount: params.travellersCount,
          currency: params.currency,
          budgetConstrained: params.budgetConstrained,
          isPublicLandmark: afternoonPick.isPublic,
          explicitCoords: afternoonPick.explicitCoords,
        })
      );
    } else if (!relaxedPace) {
      unverifiedStopsCount += 1;
      activities.push(
        buildGenericThematicExploreStop({
          dayNumber: params.dayNumber,
          destinationName: params.destinationName,
          period: "AFTERNOON",
          interests: params.interests,
        })
      );
    }
  }

  // 4. Evening Scenic / Heritage / Walk (17:15 - 19:00)
  const eveningPick = pickAttractionForPeriod("EVENING");
  if (eveningPick) {
    curatedStopsCount += 1;
    activities.push(
      mapAttractionToDraft({
        attraction: eveningPick.attraction,
        period: "EVENING",
        startTime: "17:15",
        endTime: "19:00",
        durationMinutes: Math.min(105, eveningPick.attraction.typicalDurationMinutes),
        travellersCount: params.travellersCount,
        currency: params.currency,
        budgetConstrained: params.budgetConstrained,
        isPublicLandmark: eveningPick.isPublic,
        explicitCoords: eveningPick.explicitCoords,
      })
    );
  } else if (!relaxedPace || activities.length < 3) {
    unverifiedStopsCount += 1;
    activities.push(
      buildGenericThematicExploreStop({
        dayNumber: params.dayNumber,
        destinationName: params.destinationName,
        period: "EVENING",
        interests: params.interests,
      })
    );
  }

  // 5. Evening Famous Food Dinner Category (19:30 - 20:45)
  const dinnerFood =
    params.curatedDest?.foodGuides[
      params.dayNumber % Math.max(1, params.curatedDest.foodGuides.length)
    ] ?? lunchFood;
  if (dinnerFood) curatedStopsCount += 1;
  else unverifiedStopsCount += 1;

  activities.push(
    buildFoodStopDraft({
      destinationName: params.destinationName,
      foodGuide: dinnerFood,
      famousDishes: lifestyle.famousDishes,
      reasonableFoodArea: lifestyle.reasonableFoodArea,
      period: "EVENING",
      style: params.budgetConstrained ? "BUDGET" : params.travelStyle,
      travellersCount: params.travellersCount,
      currency: params.currency,
      vegetarianPref,
      allocatedPerMealCost: params.allocatedPerMealCost,
    })
  );

  const orderedActivities = attachInterStopDistances(activities);

  const firstTitle = orderedActivities[0]?.title ?? params.destinationName;
  const dayTitle =
    morningPick && eveningPick
      ? `${morningPick.attraction.areaLabel.split(",")[0] ?? morningPick.attraction.title} & Evening Walk`
      : morningPick
        ? `${morningPick.attraction.title.split("(")[0]?.trim() ?? morningPick.attraction.title} Highlights`
        : `Day ${params.dayNumber} — ${params.destinationName.split(",")[0]} Temples, History & Food`;

  const dayTip =
    params.curatedDest?.practicalTips[
      (params.dayNumber - 1) % Math.max(1, params.curatedDest.practicalTips.length)
    ] ??
    `${lifestyle.stayZones[0]?.zoneName ?? "Central city"} offers clean budget stays and quick transit access. Verify live timings in Google Maps.`;

  return {
    day: {
      dayNumber: params.dayNumber,
      date: params.date,
      title: dayTitle,
      summary: `Balanced ${relaxedPace ? "relaxed-pace" : "budget-conscious"} plan featuring ${firstTitle} with famous local cuisine stops and inter-stop navigation links.`,
      practicalTip: dayTip,
      activities: orderedActivities,
    },
    curatedStopsCount,
    unverifiedStopsCount,
  };
}

/**
 * Fits all 7 expense categories cleanly within the user's stated budget whenever
 * baseline estimates exceed their target cap—suggesting budget lodges, affordable
 * local meals, public transit, and free temples/heritage stops transparently.
 */
function buildExpensesForTrip(params: {
  curatedDest: CuratedDestination | null;
  destinationId: string;
  destinationName: string;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  currency: string;
  travelStyle: TravelStyle;
  prefLower: string;
}): {
  expenses: PlannedExpenseDraft[];
  budgetGuidanceTips: string[];
  budgetConstrained: boolean;
  allocatedPerMealCost: number;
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
  const lifestyle = getDestinationLifestyleGuide({
    destinationId: params.destinationId,
    destinationName: params.destinationName,
  });
  const topLodgeZone = lifestyle.stayZones[0]?.zoneName ?? "Central Railway/Bus Zone";

  if (estInr.total <= userBudgetInr) {
    const foodTotal = convertFromInrEstimate(estInr.food, params.currency);
    const allocatedPerMealCost = roundMoney(foodTotal / Math.max(2, params.durationDays * 2));
    return {
      budgetConstrained: false,
      allocatedPerMealCost,
      budgetGuidanceTips: [
        `Clean Budget/Good-Living Stay Areas: ${lifestyle.stayZones.map((s) => s.zoneName).join(" or ")} — verify live room rates directly in Google Maps.`,
        `Famous Regional Food (${lifestyle.reasonableFoodArea}): ${lifestyle.famousDishes.slice(0, 3).join(", ")}.`,
      ],
      expenses: [
        {
          category: "ACCOMMODATION",
          estimatedAmount: convertFromInrEstimate(estInr.accommodation, params.currency),
          notes: `Estimated ${params.travelStyle.toLowerCase()} lodging near ${topLodgeZone} (${nights} night${nights === 1 ? "" : "s"}, ${rooms} room${rooms === 1 ? "" : "s"}).`,
        },
        {
          category: "LOCAL_TRANSPORT",
          estimatedAmount: convertFromInrEstimate(estInr.localTransport, params.currency),
          notes: `Estimated local buses, metro, and shared autos across ${params.durationDays} days.`,
        },
        {
          category: "FOOD",
          estimatedAmount: foodTotal,
          notes: `Estimated daily meals around ${lifestyle.reasonableFoodArea} for ${params.travellersCount}.`,
        },
        {
          category: "ATTRACTIONS",
          estimatedAmount: convertFromInrEstimate(estInr.attractions, params.currency),
          notes: "Temples (mostly free darshan) & public monument/museum allowances.",
        },
        {
          category: "ACTIVITIES",
          estimatedAmount: convertFromInrEstimate(estInr.activities, params.currency),
          notes: "Local heritage walks & optional park/craft experiences.",
        },
        {
          category: "SHOPPING",
          estimatedAmount: convertFromInrEstimate(estInr.shopping, params.currency),
          notes: "Optional bazaar souvenirs (adjustable anytime in Budget tab).",
        },
        {
          category: "MISCELLANEOUS",
          estimatedAmount: convertFromInrEstimate(estInr.misc, params.currency),
          notes: "Water, cloakroom lockers, and contingency buffer.",
        },
      ],
    };
  }

  // Budget-Fit Allocation Mode: fit ALL 7 categories cleanly inside userBudget
  const weights: Array<{ category: ExpenseCategory; ratio: number }> = [
    { category: "ACCOMMODATION", ratio: 0.4 },
    { category: "FOOD", ratio: 0.28 },
    { category: "LOCAL_TRANSPORT", ratio: 0.16 },
    { category: "ATTRACTIONS", ratio: 0.06 },
    { category: "ACTIVITIES", ratio: 0.04 },
    { category: "SHOPPING", ratio: 0.03 },
    { category: "MISCELLANEOUS", ratio: 0.03 },
  ];

  const isSmallUnitCurrency =
    params.currency.toUpperCase() === "INR" || params.currency.toUpperCase() === "JPY";

  const allocatedByCategory = new Map<ExpenseCategory, number>();
  let runningTotal = 0;

  for (let i = 0; i < weights.length; i++) {
    const item = weights[i]!;
    if (i === weights.length - 1) {
      allocatedByCategory.set(
        item.category,
        Math.max(0, roundMoney(params.totalBudget - runningTotal))
      );
    } else {
      const raw = params.totalBudget * item.ratio;
      const amt = isSmallUnitCurrency ? Math.floor(raw / 10) * 10 : Math.floor(raw * 100) / 100;
      allocatedByCategory.set(item.category, amt);
      runningTotal = roundMoney(runningTotal + amt);
    }
  }

  const accomAmt = allocatedByCategory.get("ACCOMMODATION") ?? 0;
  const foodAmt = allocatedByCategory.get("FOOD") ?? 0;
  const transportAmt = allocatedByCategory.get("LOCAL_TRANSPORT") ?? 0;
  const attractionsAmt = allocatedByCategory.get("ATTRACTIONS") ?? 0;
  const activitiesAmt = allocatedByCategory.get("ACTIVITIES") ?? 0;
  const shoppingAmt = allocatedByCategory.get("SHOPPING") ?? 0;
  const miscAmt = allocatedByCategory.get("MISCELLANEOUS") ?? 0;

  const perNightStay = Math.round(accomAmt / Math.max(1, nights * rooms));
  const perMealTotal = Math.round(foodAmt / Math.max(2, params.durationDays * 2));
  const perPersonDayFoodInr = Math.round(
    convertToInrEstimate(foodAmt, params.currency) /
      Math.max(1, params.durationDays * params.travellersCount)
  );

  const tips: string[] = [
    `Budget-Fit Stay Strategy (~${perNightStay} ${params.currency}/night): Check clean budget family lodges or shared rooms in ${topLodgeZone} using Google Maps links.`,
    `Budget Food Strategy: Enjoy ${lifestyle.famousDishes.slice(0, 2).join(" & ")} at hygienic local messes/tiffin centers near ${lifestyle.reasonableFoodArea}.`,
    `Local Transit Strategy: Prefer public city buses, metro, or shared autos and prioritize free temples, parks, and open forts.`,
  ];
  if (perPersonDayFoodInr < 220) {
    tips.push(
      `Ultra-Tight Budget Notice: For ~${params.totalBudget} ${params.currency} across ${params.durationDays} days and ${params.travellersCount} travellers, consider temple choultry/dormitory lodges and public bus passes to stay strictly within budget.`
    );
  }

  return {
    budgetConstrained: true,
    allocatedPerMealCost: perMealTotal,
    budgetGuidanceTips: tips,
    expenses: [
      {
        category: "ACCOMMODATION",
        estimatedAmount: accomAmt,
        notes: `Budget-fit stay near ${topLodgeZone} (~${perNightStay} ${params.currency}/night for ${nights} night${nights === 1 ? "" : "s"}). Compare live reviews in Google Maps.`,
      },
      {
        category: "LOCAL_TRANSPORT",
        estimatedAmount: transportAmt,
        notes: "Budget-fit public buses, metro, and short shared-auto transfers.",
      },
      {
        category: "FOOD",
        estimatedAmount: foodAmt,
        notes: `Budget-fit regional tiffins & local meals near ${lifestyle.reasonableFoodArea} (~${perMealTotal} ${params.currency}/meal group est.).`,
      },
      {
        category: "ATTRACTIONS",
        estimatedAmount: attractionsAmt,
        notes: "Prioritizes free public temples, ghats, parks & low-entry historic forts.",
      },
      {
        category: "ACTIVITIES",
        estimatedAmount: activitiesAmt,
        notes: "Free self-guided heritage walks & public viewpoints.",
      },
      {
        category: "SHOPPING",
        estimatedAmount: shoppingAmt,
        notes: "Minimal optional bazaar/prasad budget kept within cap.",
      },
      {
        category: "MISCELLANEOUS",
        estimatedAmount: miscAmt,
        notes: "Drinking water, lockers & emergency reserve inside total budget.",
      },
    ],
  };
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

  // For any unlisted place worldwide, fetch REAL free public temples/historical monuments via keyless OpenStreetMap
  const publicLookup =
    curatedDest === null
      ? await lookupPublicLandmarksForCity(input.destinationName)
      : null;

  const publicLandmarks =
    publicLookup?.landmarks.map(mapPublicLandmarkToCuratedCandidate) ?? [];

  const normalizedPlaceId =
    curatedDest !== null
      ? `curated:${curatedDest.id}`
      : input.destinationPlaceId ||
        `custom:${normalizeText(input.destinationName).replace(/\s+/g, "-") || "destination"}`;

  const displayDestination =
    curatedDest?.fullName ?? publicLookup?.resolvedName ?? input.destinationName.trim();

  const prefCombined = [
    input.additionalPreferences ?? "",
    userPreferences?.preferredCuisines.join(" ") ?? "",
    userPreferences?.accessibilityNeeds.join(" ") ?? "",
    userPreferences?.additionalNotes ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const { expenses, budgetGuidanceTips, budgetConstrained, allocatedPerMealCost } =
    buildExpensesForTrip({
      curatedDest,
      destinationId: curatedDest?.id ?? normalizedPlaceId,
      destinationName: displayDestination,
      durationDays,
      travellersCount: input.travellersCount,
      totalBudget: input.totalBudget,
      currency: input.currency,
      travelStyle: input.travelStyle,
      prefLower: prefCombined,
    });

  const usedAttractionIds = new Set<string>();
  const plannedDays: PlannedDayDraft[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;

  for (let i = 0; i < durationDays; i++) {
    const dayNum = i + 1;
    const date = tripDates[i]!;
    const res = buildDayPlanInternal({
      curatedDest,
      publicLandmarks,
      destinationName: displayDestination,
      destinationPlaceId: normalizedPlaceId,
      dayNumber: dayNum,
      date,
      travellersCount: input.travellersCount,
      currency: input.currency,
      travelStyle: input.travelStyle,
      interests: input.interests,
      prefLower: prefCombined,
      usedAttractionIds,
      budgetConstrained,
      allocatedPerMealCost: budgetConstrained ? allocatedPerMealCost : null,
    });
    plannedDays.push(res.day);
    verifiedCount += res.curatedStopsCount;
    unverifiedCount += res.unverifiedStopsCount;
  }

  const warnings: string[] = [];
  if (!curatedDest && publicLandmarks.length === 0) {
    warnings.push(
      `Curated landmarks were not cached for "${displayDestination}", so a thematic temples/historical/food framework fitting your budget was generated. Use Google Maps links to verify venues.`
    );
  }
  if (budgetConstrained) {
    warnings.push(
      `All 7 categories were scaled cleanly inside your ${input.totalBudget} ${input.currency} cap prioritizing budget lodges, public transit, local tiffin meals, and free heritage/temple stops.`
    );
  }

  const matchedInterests = curatedDest
    ? input.interests.filter((i) => curatedDest.interests.includes(i))
    : input.interests;

  const lifestyle = getDestinationLifestyleGuide({
    destinationId: curatedDest?.id ?? normalizedPlaceId,
    destinationName: displayDestination,
  });

  const overviewDescription = curatedDest
    ? `${curatedDest.summary} Covers temples, heritage sites & signature food (${lifestyle.famousDishes.slice(0, 2).join(", ")}) suited to ${matchedInterests.join(", ") || input.interests.join(", ")}. Best season: ${curatedDest.bestSeason}`
    : `${durationDays}-day budget-tailored travel plan for ${displayDestination} covering local temples, historical landmarks, clean low-cost stay areas (${lifestyle.stayZones[0]?.zoneName}), and reasonable regional dining.`;

  const practicalTips = [
    ...budgetGuidanceTips,
    ...(curatedDest?.practicalTips ?? [lifestyle.localTransitSummary]),
    "All lodge prices, meal rates, and distances are planning estimates—verify live details directly in Google Maps.",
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
    budgetConstrained ? "Budget " : ""
  }${input.interests[0] ?? "Travel"} Plan`;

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
            promptVersion: "budget-aware-rule-v3",
            placesRetrievedCount: curatedDest
              ? curatedDest.attractions.length
              : publicLandmarks.length,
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
    destinationPlaceId: params.destinationPlaceId,
    dayNumber: params.dayNumber,
    date: params.date,
    travellersCount: params.travellersCount,
    currency: params.currency,
    travelStyle: params.travelStyle,
    interests: params.interests,
    prefLower: params.focusNote.toLowerCase(),
    usedAttractionIds: usedSet,
    budgetConstrained: params.travelStyle === "BUDGET" || params.focusNote.toLowerCase().includes("low cost"),
    allocatedPerMealCost: null,
    seedOffset: (Date.now() % 7) + params.dayNumber,
  });

  const warnings: string[] = [];
  if (!curatedDest) {
    warnings.push(
      `Generated an adaptable day plan for "${params.destinationName}" covering temples, heritage & local cuisine—verify venue names in Google Maps.`
    );
  } else if (res.unverifiedStopsCount > 0) {
    warnings.push(
      "Additional curated landmarks were already used on other days, so open exploration slots were included to avoid repeating stops."
    );
  }

  return {
    day: {
      ...res.day,
      title: params.focusNote.trim() ? `Refreshed: ${res.day.title}` : res.day.title,
    },
    warnings,
    verifiedCount: res.curatedStopsCount,
    unverifiedCount: res.unverifiedStopsCount,
  };
}
