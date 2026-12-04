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
  DEFAULT_COST_BASELINE_INR,
  findCuratedDestination,
  normalizeText,
  type CuratedAttractionItem,
  type CuratedDestination,
} from "@/lib/planner/destinations";
import {
  formatMealStopText,
  pickMealVenue,
  resolveDiningTier,
  type DiningTier,
  type PickedMealCandidate,
} from "@/lib/planner/dining-picker";
import {
  calculateHaversineDistanceMeters,
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import {
  lookupCityCoordinates,
  lookupPublicLandmarksForCity,
  type OsmTransitFlags,
  type PublicLandmarkItem,
} from "@/lib/planner/public-places";
import {
  calculateExpectedTravelPlan,
  estimateStopToStopTransfer,
  findTransitProfile,
  type ExpectedTravelCalculation,
  type JourneyScheduleWindow,
} from "@/lib/planner/transit-and-costs";
import { estimateDestinationTotalInr } from "@/lib/planner/recommendations";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { runMultiStepAiTripPipeline } from "@/lib/ai/pipeline";
import { describeAiReasonCode } from "@/lib/ai/reason-codes";
import type { AiItineraryPlan } from "@/lib/ai/schemas";
import type {
  ActivityCategory,
  ActivityPeriod,
  ActivitySourceType,
  CreateTripInput,
  ExpenseCategory,
  IntercityTransportMode,
  TravelStyle,
} from "@/lib/validation/trip";

export type GenerateTripRequestInput = Omit<CreateTripInput, "intercityTransportMode"> & {
  intercityTransportMode?: IntercityTransportMode;
};

export const INTERNAL_PLANNER_VERSION = "TravelMate-RuleEngine-v2";

export interface GeneratedTripResult {
  tripId: string;
  warnings: string[];
  deduplicated: boolean;
  providerUsed?: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  reasonCode?: string | null;
  fallbackReason?: string | null;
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
  travelMinutesFromPrev: number | null;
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

function scoreAttractionCandidate(
  item: CuratedAttractionItem,
  params: {
    interests: string[];
    prefLower: string;
    seedOffset: number;
    idx: number;
    budgetConstrained: boolean;
  }
): { score: number; matchesPreference: boolean } {
  let score = 0;
  let matchesPreference = false;
  for (const interest of params.interests) {
    if (item.interests.includes(interest)) {
      score += 25;
      matchesPreference = true;
    }
  }

  const hay = `${item.title} ${item.description} ${item.interests.join(" ")}`.toLowerCase();

  // Respect explicit avoidances in additional preferences
  if (
    (params.prefLower.includes("no shopping") || params.prefLower.includes("avoid shopping")) &&
    (item.interests.includes("Shopping") || hay.includes("bazaar") || hay.includes("market"))
  ) {
    return { score: -100, matchesPreference: false };
  }
  if (
    (params.prefLower.includes("no beach") || params.prefLower.includes("avoid beach")) &&
    (item.interests.includes("Beaches") || hay.includes("beach"))
  ) {
    return { score: -100, matchesPreference: false };
  }

  // Highlight iconic temples, historical monuments, and forts when heritage/history/culture is wanted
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
    score += 18;
  }

  const textMatchBonus = params.prefLower
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !["prefer", "places", "avoid", "only", "want"].includes(w))
    .reduce((acc, word) => {
      if (hay.includes(word)) {
        matchesPreference = true;
        return acc + 18;
      }
      return acc;
    }, 0);

  return {
    score: score + textMatchBonus - ((params.idx + params.seedOffset) % 5),
    matchesPreference,
  };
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
      travelMinutesFromPrev: null,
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
      travelMinutesFromPrev: null,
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
    travelMinutesFromPrev: null,
    travelDistanceMeters: null,
    googlePlaceId: null,
    sourceType: "UNVERIFIED_SUGGESTION",
    isVerifiedPlace: false,
    cuisineType: null,
    coords: null,
  };
}

function buildFoodStopDraft(params: {
  pickedMeal: PickedMealCandidate;
  famousDishes: string[];
  period: "AFTERNOON" | "EVENING";
  diningTier: DiningTier;
  budgetConstrained: boolean;
  travellersCount: number;
  currency: string;
  vegetarianPref: boolean;
  allocatedPerMealCost: number | null;
}): PlannedActivityDraft {
  const mealType = params.period === "AFTERNOON" ? "LUNCH" : "DINNER";
  const timeBlock =
    params.period === "AFTERNOON"
      ? { startTime: "12:30", endTime: "13:45", durationMinutes: 75 }
      : { startTime: "19:30", endTime: "20:45", durationMinutes: 75 };

  const guide = params.pickedMeal.guide;
  const tierInr =
    params.diningTier === "BUDGET"
      ? guide.budgetCostPerPersonInr
      : params.diningTier === "LUXURY"
        ? guide.luxuryCostPerPersonInr
        : guide.moderateCostPerPersonInr;

  const rawCost = convertFromInrEstimate(tierInr * params.travellersCount, params.currency);
  // Only cap against allocatedPerMealCost when the trip is genuinely budget-constrained.
  const mealCost =
    params.budgetConstrained && params.allocatedPerMealCost !== null
      ? Math.min(rawCost, params.allocatedPerMealCost)
      : rawCost;

  const formatted = formatMealStopText({
    tier: params.diningTier,
    mealType,
    guide,
    famousDishes: params.famousDishes,
    vegetarianPref: params.vegetarianPref,
    travellersCount: params.travellersCount,
  });

  return {
    orderIndex: 0,
    period: params.period,
    category: "RESTAURANT",
    title: formatted.title,
    description: formatted.description,
    startTime: timeBlock.startTime,
    endTime: timeBlock.endTime,
    durationMinutes: timeBlock.durationMinutes,
    estimatedCost: mealCost,
    costBasis: formatted.costBasis,
    travelMinutesFromPrev: null,
    travelDistanceMeters: null,
    googlePlaceId: params.pickedMeal.isGenericArchetype
      ? `archetype-food:${guide.id}`
      : `curated-food:${guide.id}`,
    sourceType: params.pickedMeal.isGenericArchetype ? "UNVERIFIED_SUGGESTION" : "CURATED_GUIDE",
    isVerifiedPlace: !params.pickedMeal.isGenericArchetype,
    cuisineType: params.vegetarianPref
      ? `${guide.cuisineType} (Veg-Friendly)`
      : guide.cuisineType,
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
    travelMinutesFromPrev: null,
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

function parseHHMMToMinutes(hhmm: string): number {
  const parts = hhmm.split(":").map(Number);
  return (parts[0] ?? 9) * 60 + (parts[1] ?? 0);
}

function attachInterStopDistances(
  activities: PlannedActivityDraft[],
  transferParams: {
    dayNumber: number;
    destinationId: string;
    destinationName: string;
    travellersCount: number;
    travelStyle: TravelStyle;
    currency: string;
    budgetConstrained: boolean;
  }
): PlannedActivityDraft[] {
  let prevSightCoords: { lat: number; lng: number } | null = null;
  let prevSightTitle: string | null = null;

  return activities.map((act, idx) => {
    let distMeters: number | null = null;
    let minutesFromPrev: number | null = null;

    if (act.coords && prevSightCoords && prevSightTitle) {
      distMeters = calculateHaversineDistanceMeters(
        prevSightCoords.lat,
        prevSightCoords.lng,
        act.coords.lat,
        act.coords.lng
      );
      if (distMeters >= 150) {
        const hop = estimateStopToStopTransfer({
          dayNumber: transferParams.dayNumber,
          fromTitle: prevSightTitle,
          toTitle: act.title,
          distanceMeters: distMeters,
          destinationId: transferParams.destinationId,
          destinationName: transferParams.destinationName,
          travellersCount: transferParams.travellersCount,
          travelStyle: transferParams.travelStyle,
          currency: transferParams.currency,
          budgetConstrained: transferParams.budgetConstrained,
        });
        minutesFromPrev = hop.travelMinutes;
      }
    }
    if (act.coords) {
      prevSightCoords = act.coords;
      prevSightTitle = act.title;
    }

    return {
      ...act,
      orderIndex: idx,
      travelDistanceMeters: distMeters && distMeters >= 150 ? distMeters : null,
      travelMinutesFromPrev: minutesFromPrev,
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
  durationDays?: number;
  date: Date;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  prefLower: string;
  usedAttractionIds: Set<string>;
  usedFoodIds: Set<string>;
  excludedFoodIds?: Set<string>;
  diningTier: DiningTier;
  budgetConstrained: boolean;
  allocatedPerMealCost: number | null;
  journeyWindow?: JourneyScheduleWindow;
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

  const totalDays = params.durationDays ?? 1;
  const isFirstDay = params.dayNumber === 1;
  const isLastDay = params.dayNumber === totalDays;

  const dayStartMinutes =
    isFirstDay && params.journeyWindow
      ? parseHHMMToMinutes(params.journeyWindow.day1ArrivalStartTime)
      : 8 * 60 + 30;
  const dayEndMinutes =
    isLastDay && params.journeyWindow
      ? parseHHMMToMinutes(params.journeyWindow.lastDayReturnCutoffTime)
      : 21 * 60;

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

  const scoredPool = candidatePool
    .filter((entry) => !params.usedAttractionIds.has(entry.attraction.id))
    .map((entry, idx) => {
      const res = scoreAttractionCandidate(entry.attraction, {
        interests: params.interests,
        prefLower: params.prefLower,
        seedOffset: params.seedOffset ?? 0,
        idx,
        budgetConstrained: params.budgetConstrained,
      });
      return { entry, score: res.score, matchesPreference: res.matchesPreference };
    })
    .filter((item) => item.score > -50);

  // Filter strictly to user's preferred locations when matching candidates exist
  const preferredMatches = scoredPool
    .filter((item) => item.matchesPreference)
    .sort((a, b) => b.score - a.score);
  const nonPreferredFallback = scoredPool.sort((a, b) => b.score - a.score);

  const availableAttractions = (
    preferredMatches.length > 0 ? preferredMatches : nonPreferredFallback
  ).map((s) => s.entry);
  const sameDayFoodIds = new Set<string>();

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
  const hasCuratedOrPublicPool = candidatePool.length > 0;
  let morningPick: (typeof candidatePool)[number] | null = null;
  let eveningPick: (typeof candidatePool)[number] | null = null;

  // 1. Morning Preferred Block (included only if arrival allows completing before lunch)
  if (dayStartMinutes <= 10 * 60 + 15 && dayEndMinutes >= 11 * 60 + 30) {
    morningPick = pickAttractionForPeriod("MORNING");
    if (morningPick) {
      curatedStopsCount += 1;
      const start = dayStartMinutes >= 600 ? "10:00" : "09:00";
      const end =
        dayStartMinutes >= 600
          ? "11:45"
          : morningPick.attraction.typicalDurationMinutes >= 135
            ? "11:30"
            : "11:00";
      activities.push(
        mapAttractionToDraft({
          attraction: morningPick.attraction,
          period: "MORNING",
          startTime: start,
          endTime: end,
          durationMinutes: Math.min(150, morningPick.attraction.typicalDurationMinutes),
          travellersCount: params.travellersCount,
          currency: params.currency,
          budgetConstrained: params.budgetConstrained,
          isPublicLandmark: morningPick.isPublic,
          explicitCoords: morningPick.explicitCoords,
        })
      );
    } else if (!hasCuratedOrPublicPool) {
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
  }

  // 2. Afternoon Lunch Dining Block (12:30 - 13:45)
  if (dayStartMinutes <= 12 * 60 + 45 && dayEndMinutes >= 13 * 60 + 30) {
    const lunchPick = pickMealVenue({
      guides: params.curatedDest?.foodGuides ?? [],
      tier: params.diningTier,
      mealType: "LUNCH",
      dayNumber: params.dayNumber,
      usedIds: params.usedFoodIds,
      sameDayIds: sameDayFoodIds,
      excludedIds: params.excludedFoodIds,
      vegetarianPref,
      interests: params.interests,
      seedOffset: params.seedOffset ?? 0,
      destinationName: params.destinationName,
      reasonableFoodArea: lifestyle.reasonableFoodArea,
    });
    if (!lunchPick.isGenericArchetype) curatedStopsCount += 1;
    else unverifiedStopsCount += 1;

    activities.push(
      buildFoodStopDraft({
        pickedMeal: lunchPick,
        famousDishes: lifestyle.famousDishes,
        period: "AFTERNOON",
        diningTier: params.diningTier,
        budgetConstrained: params.budgetConstrained,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
        allocatedPerMealCost: params.allocatedPerMealCost,
      })
    );
  }

  // 3. Afternoon Preferred Sightseeing Block (14:30 - 16:30)
  if (dayStartMinutes <= 15 * 60 && dayEndMinutes >= 16 * 60) {
    const afternoonPick = pickAttractionForPeriod("AFTERNOON");
    if (afternoonPick) {
      curatedStopsCount += 1;
      activities.push(
        mapAttractionToDraft({
          attraction: afternoonPick.attraction,
          period: "AFTERNOON",
          startTime: dayStartMinutes >= 14 * 60 + 15 ? "14:45" : "14:30",
          endTime:
            dayStartMinutes >= 14 * 60 + 15
              ? "16:30"
              : afternoonPick.attraction.typicalDurationMinutes >= 120
                ? "16:30"
                : "16:15",
          durationMinutes: Math.min(125, afternoonPick.attraction.typicalDurationMinutes),
          travellersCount: params.travellersCount,
          currency: params.currency,
          budgetConstrained: params.budgetConstrained,
          isPublicLandmark: afternoonPick.isPublic,
          explicitCoords: afternoonPick.explicitCoords,
        })
      );
    } else if (!hasCuratedOrPublicPool && !relaxedPace) {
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

  // 4. Evening Preferred Block (only if Day N return deadline leaves evening hours free)
  if (dayEndMinutes >= 18 * 60 + 15) {
    eveningPick = pickAttractionForPeriod("EVENING");
    if (eveningPick) {
      curatedStopsCount += 1;
      activities.push(
        mapAttractionToDraft({
          attraction: eveningPick.attraction,
          period: "EVENING",
          startTime: "17:00",
          endTime: dayEndMinutes <= 18 * 60 + 30 ? "18:20" : "18:45",
          durationMinutes: Math.min(105, eveningPick.attraction.typicalDurationMinutes),
          travellersCount: params.travellersCount,
          currency: params.currency,
          budgetConstrained: params.budgetConstrained,
          isPublicLandmark: eveningPick.isPublic,
          explicitCoords: eveningPick.explicitCoords,
        })
      );
    } else if (!hasCuratedOrPublicPool && !relaxedPace && activities.length < 3) {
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
  }

  // 5. Evening Dinner Dining Block (included only when return journey hasn't already departed)
  if (dayEndMinutes >= 20 * 60) {
    const dinnerPick = pickMealVenue({
      guides: params.curatedDest?.foodGuides ?? [],
      tier: params.diningTier,
      mealType: "DINNER",
      dayNumber: params.dayNumber,
      usedIds: params.usedFoodIds,
      sameDayIds: sameDayFoodIds,
      excludedIds: params.excludedFoodIds,
      vegetarianPref,
      interests: params.interests,
      seedOffset: params.seedOffset ?? 0,
      destinationName: params.destinationName,
      reasonableFoodArea: lifestyle.reasonableFoodArea,
    });
    if (!dinnerPick.isGenericArchetype) curatedStopsCount += 1;
    else unverifiedStopsCount += 1;

    activities.push(
      buildFoodStopDraft({
        pickedMeal: dinnerPick,
        famousDishes: lifestyle.famousDishes,
        period: "EVENING",
        diningTier: params.diningTier,
        budgetConstrained: params.budgetConstrained,
        travellersCount: params.travellersCount,
        currency: params.currency,
        vegetarianPref,
        allocatedPerMealCost: params.allocatedPerMealCost,
      })
    );
  }

  // Safety net if very tight journey left zero sight blocks
  if (!activities.some((a) => a.category !== "RESTAURANT")) {
    const fallbackSight = pickAttractionForPeriod("AFTERNOON");
    if (fallbackSight) {
      curatedStopsCount += 1;
      activities.push(
        mapAttractionToDraft({
          attraction: fallbackSight.attraction,
          period: "AFTERNOON",
          startTime: "14:30",
          endTime: "16:15",
          durationMinutes: 105,
          travellersCount: params.travellersCount,
          currency: params.currency,
          budgetConstrained: params.budgetConstrained,
          isPublicLandmark: fallbackSight.isPublic,
          explicitCoords: fallbackSight.explicitCoords,
        })
      );
    } else {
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

  const orderedActivities = attachInterStopDistances(activities, {
    dayNumber: params.dayNumber,
    destinationId: params.curatedDest?.id ?? params.destinationPlaceId,
    destinationName: params.destinationName,
    travellersCount: params.travellersCount,
    travelStyle: params.travelStyle,
    currency: params.currency,
    budgetConstrained: params.budgetConstrained,
  });

  const firstTitle = orderedActivities[0]?.title ?? params.destinationName;
  const dayTitle =
    morningPick && eveningPick
      ? `${morningPick.attraction.areaLabel.split(",")[0] ?? morningPick.attraction.title} & Evening Walk`
      : morningPick
        ? `${morningPick.attraction.title.split("(")[0]?.trim() ?? morningPick.attraction.title} Highlights`
        : `Day ${params.dayNumber} — ${params.destinationName.split(",")[0]} Preferred Sights & Food`;

  const journeyNote =
    params.journeyWindow?.hasIntercityTravel && (isFirstDay || isLastDay)
      ? isFirstDay && isLastDay
        ? `Window: Arrive ~${params.journeyWindow.day1ArrivalStartTime}, wrap by ~${params.journeyWindow.lastDayReturnCutoffTime} to complete round-trip in 1 day. `
        : isFirstDay
          ? `Arrival transit completes ~${params.journeyWindow.day1ArrivalStartTime} before starting Day 1 sights. `
          : `Sightseeing finishes by ~${params.journeyWindow.lastDayReturnCutoffTime} so return home completes within Day ${totalDays}. `
      : "";

  const baseTip =
    params.curatedDest?.practicalTips[
      (params.dayNumber - 1) % Math.max(1, params.curatedDest.practicalTips.length)
    ] ??
    `${lifestyle.stayZones[0]?.zoneName ?? "Central city"} offers clean budget stays and quick transit access.`;

  const dayTip = `${journeyNote}${baseTip}`.trim();

  return {
    day: {
      dayNumber: params.dayNumber,
      date: params.date,
      title: dayTitle,
      summary: `Preferred ${params.interests.slice(0, 2).join(" & ") || "travel"} focus featuring ${firstTitle} with stop-to-stop transit calculations.`,
      practicalTip: dayTip,
      activities: orderedActivities,
    },
    curatedStopsCount,
    unverifiedStopsCount,
  };
}

/**
 * Fits all 7 expense categories cleanly within the user's stated budget whenever
 * baseline estimates (now including expected Bus/Train + local transit) exceed their cap,
 * and embeds transparent calculation formulas in every category note.
 */
function buildExpensesForTrip(params: {
  curatedDest: CuratedDestination | null;
  destinationId: string;
  destinationName: string;
  originName?: string | null;
  originCoords?: { lat: number; lng: number } | null;
  destinationCoords?: {
    lat: number;
    lng: number;
    osmTransitFlags?: OsmTransitFlags;
  } | null;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  currency: string;
  travelStyle: TravelStyle;
  intercityTransportMode?: IntercityTransportMode;
  departureDate?: string | null;
  returnDate?: string | null;
  prefLower: string;
  totalStopDistanceMeters?: number;
  scheduledAttractionCostSum?: number;
  plannedDaysForHops?: Array<{
    dayNumber: number;
    activities: Array<{ title: string; travelDistanceMeters: number | null }>;
  }>;
}): {
  expenses: PlannedExpenseDraft[];
  budgetGuidanceTips: string[];
  budgetConstrained: boolean;
  overBudgetFromFlight: boolean;
  diningTier: DiningTier;
  allocatedPerMealCost: number;
  travelPlan: ExpectedTravelCalculation;
  excludedExpenses: string[];
} {
  const baselineTable = params.curatedDest?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR;
  const baseline = baselineTable[params.travelStyle];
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

  const days = Math.max(1, params.durationDays);
  const nights = days <= 1 ? 0 : days - 1;
  const rooms = Math.max(1, Math.ceil(params.travellersCount / 2));

  // First evaluate travel plan at user's chosen style & requested intercity mode
  const rawTravelPlan = calculateExpectedTravelPlan({
    originName: params.originName,
    originCoords: params.originCoords,
    destinationId: params.destinationId,
    destinationName: params.destinationName,
    destinationCoords: params.destinationCoords,
    durationDays: days,
    travellersCount: params.travellersCount,
    currency: params.currency,
    travelStyle: params.travelStyle,
    intercityTransportMode: params.intercityTransportMode ?? "AUTO",
    departureDate: params.departureDate,
    returnDate: params.returnDate,
    totalBudget: params.totalBudget,
    totalStopDistanceMeters: params.totalStopDistanceMeters,
    budgetConstrained: false,
    plannedDaysForHops: params.plannedDaysForHops,
  });

  const intercityInr = convertToInrEstimate(rawTravelPlan.intercityAllocatedCost, params.currency);
  const localTransitInr = convertToInrEstimate(
    rawTravelPlan.localTransitAllocatedCost,
    params.currency
  );
  // Adjust 1-day stay cleanly to 0 overnight nights
  const adjustedAccomInr = nights === 0 ? 0 : estInr.accommodation;
  const totalBaselineWithTravelInr =
    adjustedAccomInr +
    intercityInr +
    localTransitInr +
    estInr.food +
    estInr.attractions +
    estInr.activities +
    estInr.shopping +
    estInr.misc;

  const userBudgetInr = convertToInrEstimate(params.totalBudget, params.currency);
  const perPersonPerDayBudgetInr =
    userBudgetInr / Math.max(1, days * params.travellersCount);
  const userSelectedActiveFlight =
    (params.intercityTransportMode ?? "AUTO") === "FLIGHT" &&
    rawTravelPlan.resolvedIntercityMode === "FLIGHT";
  const exceedsBudgetRaw = totalBaselineWithTravelInr > userBudgetInr;
  // Never silently scale down user-selected FLIGHT costs; surface honest over-budget totals instead.
  const overBudgetFromFlight = userSelectedActiveFlight && exceedsBudgetRaw;
  const isBudgetConstrained = exceedsBudgetRaw && !userSelectedActiveFlight;
  const diningTier = resolveDiningTier(
    params.travelStyle,
    perPersonPerDayBudgetInr,
    baselineTable,
    {
      budgetConstrained: exceedsBudgetRaw,
      prefLower: params.prefLower,
    }
  );
  const lifestyle = getDestinationLifestyleGuide({
    destinationId: params.destinationId,
    destinationName: params.destinationName,
  });
  const topLodgeZone = lifestyle.stayZones[0]?.zoneName ?? "Central Railway/Bus Zone";

  if (!isBudgetConstrained) {
    const accomTotal = convertFromInrEstimate(adjustedAccomInr, params.currency);
    const transportTotal = roundMoney(
      rawTravelPlan.intercityAllocatedCost + rawTravelPlan.localTransitAllocatedCost
    );
    const foodTotal = convertFromInrEstimate(estInr.food, params.currency);
    const baselineAttractions = convertFromInrEstimate(estInr.attractions, params.currency);
    const scheduledSights = params.scheduledAttractionCostSum ?? 0;
    const attractionsTotal =
      scheduledSights > 0
        ? Math.max(scheduledSights, Math.min(baselineAttractions, roundMoney(scheduledSights * 1.25)))
        : baselineAttractions;

    const perNightRoom = nights > 0 ? Math.round(accomTotal / Math.max(1, nights * rooms)) : 0;
    const perPersonDayFood = Math.round(foodTotal / Math.max(1, days * params.travellersCount));
    const allocatedPerMealCost = roundMoney(foodTotal / Math.max(2, days * 2));

    const excludedExpenses = params.originName?.trim()
      ? rawTravelPlan.resolvedIntercityMode === "FLIGHT"
        ? [
            "Airport checked baggage upgrades, seat selection, and peak-season dynamic airfare surges (verify live on Google Flights)",
            "Personal shopping splurges, travel insurance, and medical emergencies",
            "Live hotel tariff fluctuations",
          ]
        : [
            `Flight/AC-tier upgrades beyond expected ${rawTravelPlan.recommendedIntercityMode === "TRAIN" ? "Train" : "Bus"} estimate (${rawTravelPlan.trainEstimate.rangeLabel})`,
            "Personal shopping splurges, travel insurance, and medical emergencies",
            "Seasonal festival surge tariffs (verify live IRCTC/RTC/hotel rates before booking)",
          ]
      : [
          "Long-distance rail, bus, or flight tickets (enter Starting Location to calculate Bus/Train/Flight fares)",
          "Personal shopping splurges, travel insurance, and medical emergencies",
          "Live hotel surge tariffs and peak-season price changes",
        ];

    const extraTips = overBudgetFromFlight
      ? [
          `Flight Over-Budget Alert: Estimated round-trip airfare + transfers (${rawTravelPlan.flightEstimate.rangeLabel}) push total estimated expenses past your ${params.totalBudget} ${params.currency} budget. Consider Train/Bus or expanding your budget.`,
        ]
      : [];

    return {
      budgetConstrained: false,
      overBudgetFromFlight,
      diningTier,
      allocatedPerMealCost,
      travelPlan: rawTravelPlan,
      excludedExpenses,
      budgetGuidanceTips: [
        ...extraTips,
        rawTravelPlan.transportSummaryLine,
        nights > 0
          ? `Clean Stay Zones (~${perNightRoom} ${params.currency}/night): ${lifestyle.stayZones.map((s) => s.zoneName).join(" or ")} — verify live rooms in Google Maps.`
          : `Same-day trip: 0 hotel nights budgeted (${lifestyle.stayZones[0]?.zoneName ?? "central town"} available for day refresh).`,
        `Famous Regional Food (${lifestyle.reasonableFoodArea}): ${lifestyle.famousDishes.slice(0, 3).join(", ")}.`,
      ],
      expenses: [
        {
          category: "ACCOMMODATION",
          estimatedAmount: accomTotal,
          notes:
            nights > 0
              ? `${nights} night${nights === 1 ? "" : "s"} x ${rooms} room @ ~${perNightRoom} ${params.currency}/night near ${topLodgeZone}.`
              : "0 overnight nights (same-day return trip; edit if booking day-rest room).",
        },
        {
          category: "LOCAL_TRANSPORT",
          estimatedAmount: transportTotal,
          notes: `${rawTravelPlan.transportSummaryLine} ${rawTravelPlan.unavailableModesNote}`.slice(
            0,
            290
          ),
        },
        {
          category: "FOOD",
          estimatedAmount: foodTotal,
          notes: `${days}d x ${params.travellersCount} pax @ ~${perPersonDayFood} ${params.currency}/person/day near ${lifestyle.reasonableFoodArea}.`,
        },
        {
          category: "ATTRACTIONS",
          estimatedAmount: attractionsTotal,
          notes: `Scheduled entry allowance across ${days}d (temples mostly free public darshan; monument gates est.).`,
        },
        {
          category: "ACTIVITIES",
          estimatedAmount: convertFromInrEstimate(estInr.activities, params.currency),
          notes: `${days}d heritage/park walk & optional local boat/cable/craft allowance.`,
        },
        {
          category: "SHOPPING",
          estimatedAmount: convertFromInrEstimate(estInr.shopping, params.currency),
          notes: "Optional bazaar souvenirs & local sweets allowance.",
        },
        {
          category: "MISCELLANEOUS",
          estimatedAmount: convertFromInrEstimate(estInr.misc, params.currency),
          notes: `${days}d drinking water, footwear lockers, & contingency buffer.`,
        },
      ],
    };
  }

  // Budget-Fit Allocation Mode (with travel mode exploration at destination + origin)
  const constrainedTravelPlan = calculateExpectedTravelPlan({
    originName: params.originName,
    originCoords: params.originCoords,
    destinationId: params.destinationId,
    destinationName: params.destinationName,
    destinationCoords: params.destinationCoords,
    durationDays: days,
    travellersCount: params.travellersCount,
    currency: params.currency,
    travelStyle: "BUDGET",
    intercityTransportMode: params.intercityTransportMode ?? "AUTO",
    departureDate: params.departureDate,
    returnDate: params.returnDate,
    totalBudget: params.totalBudget,
    totalStopDistanceMeters: params.totalStopDistanceMeters,
    budgetConstrained: true,
    plannedDaysForHops: params.plannedDaysForHops,
  });

  const hasOrigin = Boolean(params.originName?.trim());
  const weights: Array<{ category: ExpenseCategory; ratio: number }> =
    nights === 0
      ? [
          { category: "ACCOMMODATION", ratio: 0.0 },
          { category: "LOCAL_TRANSPORT", ratio: hasOrigin ? 0.42 : 0.34 },
          { category: "FOOD", ratio: hasOrigin ? 0.36 : 0.4 },
          { category: "ATTRACTIONS", ratio: 0.08 },
          { category: "ACTIVITIES", ratio: 0.06 },
          { category: "SHOPPING", ratio: 0.04 },
          { category: "MISCELLANEOUS", ratio: 0.04 },
        ]
      : hasOrigin
        ? [
            { category: "ACCOMMODATION", ratio: 0.36 },
            { category: "FOOD", ratio: 0.26 },
            { category: "LOCAL_TRANSPORT", ratio: 0.22 },
            { category: "ATTRACTIONS", ratio: 0.06 },
            { category: "ACTIVITIES", ratio: 0.04 },
            { category: "SHOPPING", ratio: 0.03 },
            { category: "MISCELLANEOUS", ratio: 0.03 },
          ]
        : [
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

  const perNightStay = nights > 0 ? Math.round(accomAmt / Math.max(1, nights * rooms)) : 0;
  const perMealTotal = Math.round(foodAmt / Math.max(2, days * 2));
  const perPersonDayFood = Math.round(foodAmt / Math.max(1, days * params.travellersCount));
  const perPersonDayFoodInr = Math.round(
    convertToInrEstimate(foodAmt, params.currency) / Math.max(1, days * params.travellersCount)
  );

  const intercityShareEst = Math.min(
    transportAmt,
    constrainedTravelPlan.intercityAllocatedCost
  );
  const localShareEst = Math.max(0, roundMoney(transportAmt - intercityShareEst));

  const tips: string[] = [
    constrainedTravelPlan.transportSummaryLine,
    constrainedTravelPlan.unavailableModesNote,
    nights > 0
      ? `Budget-Fit Stay Strategy (${nights}n x ${rooms} rm = ~${perNightStay} ${params.currency}/night): Clean family lodges near ${topLodgeZone}.`
      : "Same-day plan: 0 overnight nights budgeted so full funds go to travel, temples, and food.",
    `Budget Food Strategy (~${perPersonDayFood} ${params.currency}/person/day): Enjoy ${lifestyle.famousDishes.slice(0, 2).join(" & ")} near ${lifestyle.reasonableFoodArea}.`,
  ];
  if (perPersonDayFoodInr < 220) {
    tips.push(
      `Ultra-Tight Budget Notice: For ${params.totalBudget} ${params.currency} across ${days}d and ${params.travellersCount} pax, consider temple choultry/dormitories and public RTC buses/MEMU trains.`
    );
  }

  const excludedExpenses = params.originName?.trim()
    ? [
        `Private cabs/AC Sleeper upgrades beyond expected ${constrainedTravelPlan.recommendedIntercityMode === "TRAIN" ? "Second-Class/MEMU Train" : "State RTC Bus"} allocation`,
        "Personal shopping splurges, travel insurance, and medical emergencies",
        "Peak-season dynamic hotel/ticket price spikes (verify live rates ahead)",
      ]
    : [
        "Intercity travel to destination (enter Starting Location for Train/Bus calculations)",
        "Travel insurance, personal shopping upgrades, and emergencies",
        "Peak-season dynamic tariffs (confirm live fares in Google Maps / IRCTC)",
      ];

  return {
    budgetConstrained: true,
    overBudgetFromFlight: false,
    diningTier,
    allocatedPerMealCost: perMealTotal,
    travelPlan: constrainedTravelPlan,
    excludedExpenses,
    budgetGuidanceTips: tips,
    expenses: [
      {
        category: "ACCOMMODATION",
        estimatedAmount: accomAmt,
        notes:
          nights > 0
            ? `${nights} night${nights === 1 ? "" : "s"} x ${rooms} rm @ ~${perNightStay} ${params.currency}/night near ${topLodgeZone}.`
            : "0 hotel nights (same-day trip).",
      },
      {
        category: "LOCAL_TRANSPORT",
        estimatedAmount: transportAmt,
        notes: params.originName?.trim()
          ? `Intercity Bus/Train (~${intercityShareEst} ${params.currency}) + ${days}d local ${constrainedTravelPlan.existingLocalModes
              .slice(0, 2)
              .map((m) => m.mode)
              .join("/")} (~${localShareEst} ${params.currency}).`.slice(0, 290)
          : `${days}d local ${constrainedTravelPlan.existingLocalModes
              .slice(0, 2)
              .map((m) => m.mode)
              .join("/")} budget (~${Math.round(transportAmt / days)} ${params.currency}/day).`.slice(
              0,
              290
            ),
      },
      {
        category: "FOOD",
        estimatedAmount: foodAmt,
        notes: `${days}d x ${params.travellersCount} pax (~${perPersonDayFood} ${params.currency}/person/day) for tiffins & meals near ${lifestyle.reasonableFoodArea}.`.slice(
          0,
          290
        ),
      },
      {
        category: "ATTRACTIONS",
        estimatedAmount: attractionsAmt,
        notes: `Free temples, public forts & nominal entry gates across ${days}d.`,
      },
      {
        category: "ACTIVITIES",
        estimatedAmount: activitiesAmt,
        notes: `Self-guided heritage/nature walks & public viewpoints (${days}d).`,
      },
      {
        category: "SHOPPING",
        estimatedAmount: shoppingAmt,
        notes: "Optional local prasad/crafts buffer kept inside budget cap.",
      },
      {
        category: "MISCELLANEOUS",
        estimatedAmount: miscAmt,
        notes: "Water, cloakroom lockers & contingency inside cap.",
      },
    ],
  };
}

const inFlightTripGenerations = new Map<string, Promise<GeneratedTripResult>>();

function buildTripRequestFingerprint(userId: string, input: GenerateTripRequestInput): string {
  const sortedInterests = [...input.interests].map((s) => s.toLowerCase()).sort().join(",");
  return [
    userId,
    input.destinationName.trim().toLowerCase(),
    input.destinationPlaceId?.trim().toLowerCase() ?? "",
    input.originName?.trim().toLowerCase() ?? "",
    input.intercityTransportMode ?? "AUTO",
    input.departureDate,
    input.returnDate,
    String(input.travellersCount),
    String(input.totalBudget),
    input.currency,
    input.travelStyle,
    sortedInterests,
    input.additionalPreferences?.trim().toLowerCase() ?? "",
  ].join("|");
}

export async function generateAndSaveTrip(params: {
  userId: string;
  input: GenerateTripRequestInput;
}): Promise<GeneratedTripResult> {
  const fingerprint = buildTripRequestFingerprint(params.userId, params.input);
  const inFlight = inFlightTripGenerations.get(fingerprint);
  if (inFlight) {
    const firstResult = await inFlight;
    return { ...firstResult, warnings: [], deduplicated: true };
  }

  const runPromise = generateAndSaveTripInternal(params).finally(() => {
    inFlightTripGenerations.delete(fingerprint);
  });
  inFlightTripGenerations.set(fingerprint, runPromise);
  return runPromise;
}

async function loadDeduplicatedTripResult(
  db: Pick<typeof prisma, "tripGenerationMetadata">,
  tripId: string
): Promise<GeneratedTripResult> {
  const meta = await db.tripGenerationMetadata.findFirst({
    where: { tripId, generationType: "FULL_TRIP" },
    orderBy: { createdAt: "desc" },
    select: {
      providerUsed: true,
      model: true,
      fallbackUsed: true,
      errorCode: true,
      criticIssues: true,
    },
  });
  if (!meta) {
    return { tripId, warnings: [], deduplicated: true };
  }
  const fallbackReason = meta.fallbackUsed
    ? meta.criticIssues[0]
      ? `${describeAiReasonCode(meta.errorCode)} [${meta.criticIssues[0]}]`
      : describeAiReasonCode(meta.errorCode)
    : null;
  return {
    tripId,
    warnings: [],
    deduplicated: true,
    providerUsed: meta.providerUsed,
    modelUsed: meta.model,
    fallbackUsed: meta.fallbackUsed,
    reasonCode: meta.fallbackUsed ? (meta.errorCode ?? null) : null,
    fallbackReason,
  };
}

async function findRecentMatchingTrip(
  db: Pick<typeof prisma, "trip">,
  params: {
    userId: string;
    input: GenerateTripRequestInput;
    departureDate: Date;
    returnDate: Date;
    windowMs?: number;
  }
): Promise<string | null> {
  const { userId, input, departureDate, returnDate, windowMs = 5 * 60 * 1000 } = params;
  const recentCandidates = await db.trip.findMany({
    where: {
      userId,
      departureDate,
      returnDate,
      travellersCount: input.travellersCount,
      totalBudget: input.totalBudget,
      currency: input.currency,
      travelStyle: input.travelStyle,
      intercityTransportMode: input.intercityTransportMode ?? "AUTO",
      createdAt: { gte: new Date(Date.now() - windowMs) },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      destinationName: true,
      destinationPlaceId: true,
      originName: true,
      interests: true,
      additionalPreferences: true,
    },
    take: 5,
  });

  const inputCity = (input.destinationName.split(",")[0] ?? input.destinationName)
    .trim()
    .toLowerCase();
  const inputInterestsKey = [...input.interests].map((s) => s.toLowerCase()).sort().join(",");
  const inputOriginKey = (input.originName ?? "").trim().toLowerCase();
  const inputPrefsKey = (input.additionalPreferences ?? "").trim().toLowerCase();

  const matchingRecent = recentCandidates.find((row) => {
    const rowCity = (row.destinationName.split(",")[0] ?? row.destinationName)
      .trim()
      .toLowerCase();
    const samePlaceId =
      Boolean(input.destinationPlaceId) && row.destinationPlaceId === input.destinationPlaceId;
    const sameDestination =
      row.destinationName.trim().toLowerCase() === input.destinationName.trim().toLowerCase() ||
      rowCity === inputCity ||
      samePlaceId;
    const rowInterestsKey = [...row.interests].map((s) => s.toLowerCase()).sort().join(",");
    const rowOriginKey = (row.originName ?? "").trim().toLowerCase();
    const rowPrefsKey = (row.additionalPreferences ?? "").trim().toLowerCase();
    return (
      sameDestination &&
      rowInterestsKey === inputInterestsKey &&
      rowOriginKey === inputOriginKey &&
      rowPrefsKey === inputPrefsKey
    );
  });

  return matchingRecent?.id ?? null;
}

async function generateAndSaveTripInternal(params: {
  userId: string;
  input: GenerateTripRequestInput;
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
      return loadDeduplicatedTripResult(prisma, existing.id);
    }
  }

  const departureDate = parseIsoDateOnly(input.departureDate);
  const returnDate = parseIsoDateOnly(input.returnDate);
  const durationDays = calculateDurationDays(departureDate, returnDate);
  const tripDates = buildTripDateList(departureDate, durationDays);

  // Prevent accidental double-submits (back button, slow redirect, double trigger) within 5 minutes
  const recentMatchId = await findRecentMatchingTrip(prisma, {
    userId,
    input,
    departureDate,
    returnDate,
  });
  if (recentMatchId) {
    return loadDeduplicatedTripResult(prisma, recentMatchId);
  }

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

  // For any unlisted place worldwide (or origin/destination lacking static hub coords), resolve coords cleanly via keyless OpenStreetMap
  const knownDestLat = findTransitProfile(curatedDest?.id ?? input.destinationName).lat;
  const knownOriginLat = input.originName?.trim()
    ? findTransitProfile(input.originName).lat
    : 1;
  const [publicLookup, destGeoFallback, originGeo] = await Promise.all([
    curatedDest === null ? lookupPublicLandmarksForCity(input.destinationName) : Promise.resolve(null),
    curatedDest !== null && knownDestLat === 0
      ? lookupCityCoordinates(input.destinationName)
      : Promise.resolve(null),
    input.originName?.trim() && knownOriginLat === 0
      ? lookupCityCoordinates(input.originName)
      : Promise.resolve(null),
  ]);

  const publicLandmarks =
    publicLookup?.landmarks.map(mapPublicLandmarkToCuratedCandidate) ?? [];

  const destinationCoords = publicLookup?.coords
    ? {
        lat: publicLookup.coords.lat,
        lng: publicLookup.coords.lng,
        osmTransitFlags: publicLookup.osmTransitFlags ?? undefined,
      }
    : destGeoFallback
      ? { lat: destGeoFallback.lat, lng: destGeoFallback.lng }
      : null;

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

  // Pass 1: determine budget constraints & meal caps with travel hub analysis
  const initialCostPlan = buildExpensesForTrip({
    curatedDest,
    destinationId: curatedDest?.id ?? normalizedPlaceId,
    destinationName: displayDestination,
    originName: input.originName,
    originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
    destinationCoords,
    durationDays,
    travellersCount: input.travellersCount,
    totalBudget: input.totalBudget,
    currency: input.currency,
    travelStyle: input.travelStyle,
    intercityTransportMode: input.intercityTransportMode ?? "AUTO",
    departureDate: input.departureDate,
    returnDate: input.returnDate,
    prefLower: prefCombined,
  });

  const aiRate = checkRateLimit({
    key: `ai-gen:${userId}`,
    limit: 8,
    windowMs: 10 * 60 * 1000,
  });

  const recommendedTransportTotal =
    initialCostPlan.expenses.find((e) => e.category === "LOCAL_TRANSPORT")?.estimatedAmount ?? 0;

  const vegetarianPref =
    prefCombined.includes("vegetarian") || prefCombined.includes("vegan");
  const tierPerPersonMealInr =
    initialCostPlan.diningTier === "BUDGET"
      ? { min: 140, max: 320 }
      : initialCostPlan.diningTier === "LUXURY"
        ? { min: 1100, max: 3200 }
        : { min: 380, max: 850 };
  const perMealMinCur = convertFromInrEstimate(
    tierPerPersonMealInr.min * input.travellersCount,
    input.currency
  );
  const perMealMaxCur = convertFromInrEstimate(
    tierPerPersonMealInr.max * input.travellersCount,
    input.currency
  );
  const perMealBudgetRangeLabel = `${perMealMinCur}-${perMealMaxCur} ${input.currency} for ${input.travellersCount} pax (${initialCostPlan.diningTier})`;

  const aiResult = await runMultiStepAiTripPipeline({
    input,
    displayDestination,
    durationDays,
    curatedDest,
    publicLandmarks: publicLookup?.landmarks ?? [],
    journeyWindow: initialCostPlan.travelPlan.journeyWindow,
    intercityModeUsed: initialCostPlan.travelPlan.resolvedIntercityMode,
    intercityModeLabel:
      initialCostPlan.travelPlan.resolvedIntercityMode === "FLIGHT" &&
      initialCostPlan.travelPlan.flightEstimate.available
        ? initialCostPlan.travelPlan.flightEstimate.label
        : undefined,
    budgetConstrained: initialCostPlan.budgetConstrained,
    perUserAiRateAllowed: aiRate.allowed,
    recommendedTransportTotal,
    diningTier: initialCostPlan.diningTier,
    perMealBudgetRangeLabel,
    vegetarianPref,
    recommendedDiningGuides: curatedDest?.foodGuides.map((f) => ({
      title: f.title,
      tier: f.tier,
      mealFit: f.mealFit,
      cuisineType: f.cuisineType,
      vegetarianFriendly: f.vegetarianFriendly,
      areaLabel: f.areaLabel,
    })),
  });

  const plannedDays: PlannedDayDraft[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;
  let expenses = initialCostPlan.expenses;
  let budgetGuidanceTips = initialCostPlan.budgetGuidanceTips;
  let budgetConstrained = initialCostPlan.budgetConstrained;
  let computedExclusions = initialCostPlan.excludedExpenses;
  let finalTravelPlan = initialCostPlan.travelPlan;
  let aiPlanOverride: AiItineraryPlan | null = null;

  if (!aiResult.usedFallback) {
    aiPlanOverride = aiResult.plan;
    const curatedPool = curatedDest?.attractions ?? [];
    const osmPool = publicLookup?.landmarks ?? [];

    for (let i = 0; i < durationDays; i++) {
      const dayNum = i + 1;
      const date = tripDates[i]!;
      const aiDay =
        aiResult.plan.days.find((d) => d.dayNumber === dayNum) ?? aiResult.plan.days[i];
      if (!aiDay) continue;

      const rawDrafts: PlannedActivityDraft[] = aiDay.activities.map((act, idx) => {
        const normTitle = normalizeText(act.title);
        const curatedMatch = curatedPool.find((c) => {
          const ct = normalizeText(c.title);
          return ct === normTitle || ct.includes(normTitle) || normTitle.includes(ct);
        });
        const osmMatch = !curatedMatch
          ? osmPool.find((o) => {
              const ot = normalizeText(o.title);
              return ot === normTitle || ot.includes(normTitle) || normTitle.includes(ot);
            })
          : undefined;

        const isVerified = Boolean(curatedMatch || osmMatch);
        if (isVerified) verifiedCount += 1;
        else unverifiedCount += 1;

        const curatedProps = curatedMatch
          ? getActivityProperties({
              googlePlaceId: `curated:${curatedMatch.id}`,
              category: curatedMatch.category,
              title: curatedMatch.title,
            })
          : null;

        const coords =
          curatedProps && curatedProps.lat !== undefined && curatedProps.lng !== undefined
            ? { lat: curatedProps.lat, lng: curatedProps.lng }
            : osmMatch
              ? { lat: osmMatch.lat, lng: osmMatch.lng }
              : null;

        return {
          orderIndex: idx,
          period: act.period,
          category: act.category,
          title: act.title,
          description: `${act.description} (${act.reason})`,
          startTime: act.startTime,
          endTime: act.endTime,
          durationMinutes: act.durationMinutes,
          estimatedCost: roundMoney(act.estimatedCost),
          costBasis: `${aiResult.telemetry.providerUsed} AI estimate — verify live rates before booking`,
          travelMinutesFromPrev: null,
          travelDistanceMeters: null,
          googlePlaceId: curatedMatch
            ? `curated:${curatedMatch.id}`
            : osmMatch
              ? osmMatch.osmId
              : null,
          sourceType: isVerified ? "CURATED_GUIDE" : "UNVERIFIED_SUGGESTION",
          isVerifiedPlace: isVerified,
          cuisineType: act.cuisineType ?? null,
          coords,
        };
      });

      const withDistances = attachInterStopDistances(rawDrafts, {
        dayNumber: dayNum,
        destinationId: curatedDest?.id ?? normalizedPlaceId,
        destinationName: displayDestination,
        travellersCount: input.travellersCount,
        travelStyle: input.travelStyle,
        currency: input.currency,
        budgetConstrained: initialCostPlan.budgetConstrained,
      });

      plannedDays.push({
        dayNumber: dayNum,
        date,
        title: aiDay.title,
        summary: aiDay.summary,
        practicalTip: aiDay.practicalTip,
        activities: withDistances,
      });
    }

    const aiStopDistMeters = plannedDays
      .flatMap((d) => d.activities)
      .reduce((sum, a) => sum + (a.travelDistanceMeters ?? 0), 0);
    finalTravelPlan = calculateExpectedTravelPlan({
      originName: input.originName,
      originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
      destinationId: curatedDest?.id ?? normalizedPlaceId,
      destinationName: displayDestination,
      destinationCoords,
      durationDays,
      travellersCount: input.travellersCount,
      currency: input.currency,
      travelStyle: input.travelStyle,
      intercityTransportMode: input.intercityTransportMode ?? "AUTO",
      departureDate: input.departureDate,
      returnDate: input.returnDate,
      totalBudget: input.totalBudget,
      totalStopDistanceMeters: aiStopDistMeters,
      budgetConstrained: initialCostPlan.budgetConstrained,
      plannedDaysForHops: plannedDays,
    });
    expenses = aiResult.plan.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: roundMoney(e.estimatedAmount),
      notes: e.notes,
    }));
    // When user explicitly selected FLIGHT, keep LOCAL_TRANSPORT reflecting full flight estimate if budget would exceed
    if (
      (input.intercityTransportMode ?? "AUTO") === "FLIGHT" &&
      finalTravelPlan.resolvedIntercityMode === "FLIGHT"
    ) {
      const targetTransportMin = roundMoney(
        finalTravelPlan.intercityAllocatedCost + finalTravelPlan.localTransitAllocatedCost
      );
      expenses = expenses.map((e) =>
        e.category === "LOCAL_TRANSPORT" && e.estimatedAmount < targetTransportMin
          ? {
              ...e,
              estimatedAmount: targetTransportMin,
              notes: `${finalTravelPlan.transportSummaryLine}`.slice(0, 290),
            }
          : e
      );
    }
  }

  if (plannedDays.length === 0) {
    const usedAttractionIds = new Set<string>();
    const usedFoodIds = new Set<string>();
    verifiedCount = 0;
    unverifiedCount = 0;

    for (let i = 0; i < durationDays; i++) {
      const dayNum = i + 1;
      const date = tripDates[i]!;
      const res = buildDayPlanInternal({
        curatedDest,
        publicLandmarks,
        destinationName: displayDestination,
        destinationPlaceId: normalizedPlaceId,
        dayNumber: dayNum,
        durationDays,
        date,
        travellersCount: input.travellersCount,
        currency: input.currency,
        travelStyle: input.travelStyle,
        interests: input.interests,
        prefLower: prefCombined,
        usedAttractionIds,
        usedFoodIds,
        diningTier: initialCostPlan.diningTier,
        budgetConstrained: initialCostPlan.budgetConstrained,
        allocatedPerMealCost: initialCostPlan.budgetConstrained
          ? initialCostPlan.allocatedPerMealCost
          : null,
        journeyWindow: initialCostPlan.travelPlan.journeyWindow,
      });
      plannedDays.push(res.day);
      verifiedCount += res.curatedStopsCount;
      unverifiedCount += res.unverifiedStopsCount;
    }

    // Pass 2: refine travel & attractions using actual planned inter-stop distances + entry fees
    const totalStopDistanceMeters = plannedDays
      .flatMap((d) => d.activities)
      .reduce((sum, a) => sum + (a.travelDistanceMeters ?? 0), 0);
    const scheduledAttractionCostSum = plannedDays
      .flatMap((d) => d.activities)
      .filter((a) => a.category !== "RESTAURANT")
      .reduce((sum, a) => sum + a.estimatedCost, 0);

    const pass2 = buildExpensesForTrip({
      curatedDest,
      destinationId: curatedDest?.id ?? normalizedPlaceId,
      destinationName: displayDestination,
      originName: input.originName,
      originCoords: originGeo ? { lat: originGeo.lat, lng: originGeo.lng } : null,
      destinationCoords,
      durationDays,
      travellersCount: input.travellersCount,
      totalBudget: input.totalBudget,
      currency: input.currency,
      travelStyle: input.travelStyle,
      intercityTransportMode: input.intercityTransportMode ?? "AUTO",
      departureDate: input.departureDate,
      returnDate: input.returnDate,
      prefLower: prefCombined,
      totalStopDistanceMeters,
      scheduledAttractionCostSum,
      plannedDaysForHops: plannedDays,
    });
    expenses = pass2.expenses;
    budgetGuidanceTips = pass2.budgetGuidanceTips;
    budgetConstrained = pass2.budgetConstrained;
    computedExclusions = pass2.excludedExpenses;
    finalTravelPlan = pass2.travelPlan;
  }

  const warnings: string[] = [];
  if (finalTravelPlan.modeFallbackWarning) {
    warnings.push(finalTravelPlan.modeFallbackWarning);
  }
  if (finalTravelPlan.journeyWindow.feasibilityStatus === "NEEDS_FLIGHT_OR_MORE_DAYS") {
    warnings.push(finalTravelPlan.journeyWindow.summaryLine);
  }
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

  const overviewDescription = aiPlanOverride
    ? aiPlanOverride.overviewDescription
    : curatedDest
      ? `${curatedDest.summary} Covers temples, heritage sites & signature food (${lifestyle.famousDishes.slice(0, 2).join(", ")}) suited to ${matchedInterests.join(", ") || input.interests.join(", ")}. Best season: ${curatedDest.bestSeason}`
      : `${durationDays}-day budget-tailored travel plan for ${displayDestination} covering local temples, historical landmarks, clean low-cost stay areas (${lifestyle.stayZones[0]?.zoneName}), and reasonable regional dining.`;

  const practicalTips = aiPlanOverride
    ? [...budgetGuidanceTips.slice(0, 2), ...aiPlanOverride.practicalTips].slice(0, 6)
    : [
        ...budgetGuidanceTips,
        ...(curatedDest?.practicalTips ?? [lifestyle.localTransitSummary]),
        "All lodge prices, meal rates, and distances are planning estimates—verify live details directly in Google Maps.",
      ].slice(0, 6);

  const summaryCalc = calculateBudgetSummary({
    totalBudget: input.totalBudget,
    travellersCount: input.travellersCount,
    currency: input.currency,
    excludedExpenses: computedExclusions,
    expenses: expenses.map((e) => ({
      category: e.category,
      estimatedAmount: e.estimatedAmount,
      notes: e.notes,
    })),
  });

  if (summaryCalc.isOverBudget) {
    warnings.push(
      `Estimated total (${summaryCalc.estimatedTotalCost} ${summaryCalc.currency}) exceeds your stated budget of ${input.totalBudget} ${input.currency} by ${summaryCalc.overBudgetAmount} ${summaryCalc.currency}.`
    );
  }

  const tripTitle = aiPlanOverride
    ? aiPlanOverride.title
    : `${curatedDest?.name ?? displayDestination.split(",")[0]} ${durationDays}-Day ${
        budgetConstrained ? "Budget " : ""
      }${input.interests[0] ?? "Travel"} Plan`;

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      // Per-user transaction advisory lock serializes concurrent Vercel lambdas before insert
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

      if (input.idempotencyKey) {
        const existingByKey = await tx.trip.findUnique({
          where: {
            userId_idempotencyKey: {
              userId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          select: { id: true },
        });
        if (existingByKey) {
          const deduped = await loadDeduplicatedTripResult(tx, existingByKey.id);
          return {
            id: deduped.tripId,
            deduplicated: true,
            providerUsed: deduped.providerUsed,
            modelUsed: deduped.modelUsed,
            fallbackUsed: deduped.fallbackUsed,
            reasonCode: deduped.reasonCode ?? null,
            fallbackReason: deduped.fallbackReason ?? null,
          };
        }
      }

      const concurrentDupId = await findRecentMatchingTrip(tx, {
        userId,
        input,
        departureDate,
        returnDate,
      });
      if (concurrentDupId) {
        const deduped = await loadDeduplicatedTripResult(tx, concurrentDupId);
        return {
          id: deduped.tripId,
          deduplicated: true,
          providerUsed: deduped.providerUsed,
          modelUsed: deduped.modelUsed,
          fallbackUsed: deduped.fallbackUsed,
          reasonCode: deduped.reasonCode ?? null,
          fallbackReason: deduped.fallbackReason ?? null,
        };
      }

      const inserted = await tx.trip.create({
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
          intercityTransportMode: input.intercityTransportMode ?? "AUTO",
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
              model: aiPlanOverride
                ? aiResult.telemetry.modelUsed
                : INTERNAL_PLANNER_VERSION,
              promptVersion: aiPlanOverride
                ? aiResult.telemetry.promptVersion
                : "budget-aware-rule-v3",
              providerUsed: aiPlanOverride ? aiResult.telemetry.providerUsed : "rule-based",
              retriesCount: aiResult.telemetry.retriesCount,
              criticPassed: aiResult.telemetry.criticPassed,
              fallbackUsed: !aiPlanOverride,
              cacheHit: aiResult.telemetry.cacheHit,
              criticIssues: aiResult.telemetry.criticIssues,
              placesRetrievedCount: curatedDest
                ? curatedDest.attractions.length
                : publicLandmarks.length,
              verifiedActivitiesCount: verifiedCount,
              unverifiedActivitiesCount: unverifiedCount,
              routesComputedCount: 0,
              warnings,
              latencyMs: Date.now() - startedAt,
              status: warnings.length > 0 ? "PARTIAL" : "SUCCESS",
              errorCode: aiPlanOverride
                ? null
                : (aiResult.telemetry.reasonCode ?? aiResult.telemetry.errorCode),
            },
          },
        },
        select: { id: true },
      });
      return {
        id: inserted.id,
        deduplicated: false,
        providerUsed: aiPlanOverride ? aiResult.telemetry.providerUsed : "rule-based",
        modelUsed: aiPlanOverride ? aiResult.telemetry.modelUsed : INTERNAL_PLANNER_VERSION,
        fallbackUsed: !aiPlanOverride,
        reasonCode: aiPlanOverride ? null : aiResult.telemetry.reasonCode,
        fallbackReason: aiPlanOverride ? null : aiResult.telemetry.fallbackReason,
      };
    });

    return {
      tripId: txResult.id,
      warnings: txResult.deduplicated ? [] : warnings,
      deduplicated: txResult.deduplicated,
      providerUsed: txResult.providerUsed,
      modelUsed: txResult.modelUsed,
      fallbackUsed: txResult.fallbackUsed,
      reasonCode: txResult.reasonCode,
      fallbackReason: txResult.fallbackReason,
    };
  } catch (err) {
    const prismaCode =
      err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (prismaCode === "P2002" && input.idempotencyKey) {
      const raced = await prisma.trip.findUnique({
        where: {
          userId_idempotencyKey: {
            userId,
            idempotencyKey: input.idempotencyKey,
          },
        },
        select: { id: true },
      });
      if (raced) {
        return loadDeduplicatedTripResult(prisma, raced.id);
      }
    }
    throw err;
  }
}

export function generateSingleDayPreview(params: {
  destinationName: string;
  destinationPlaceId: string;
  originName?: string | null;
  originCoords?: { lat: number; lng: number } | null;
  intercityTransportMode?: IntercityTransportMode;
  dayNumber: number;
  date: Date;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  existingUsedRefs: string[];
  excludedFoodRefs?: string[];
  totalBudget?: number;
  durationDays?: number;
  seedOffset?: number;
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

  const regenTravelPlan = params.originName?.trim()
    ? calculateExpectedTravelPlan({
        originName: params.originName,
        originCoords: params.originCoords ?? null,
        destinationId: curatedDest?.id ?? params.destinationPlaceId,
        destinationName: curatedDest?.fullName ?? params.destinationName,
        durationDays: params.durationDays ?? Math.max(2, params.dayNumber),
        travellersCount: params.travellersCount,
        currency: params.currency,
        travelStyle: params.travelStyle,
        intercityTransportMode: params.intercityTransportMode ?? "AUTO",
      })
    : undefined;

  const usedSet = new Set<string>();
  const usedFoodIds = new Set<string>();
  for (const ref of params.existingUsedRefs) {
    if (ref.startsWith("curated-food:")) {
      usedFoodIds.add(ref.slice("curated-food:".length));
    } else if (ref.startsWith("archetype-food:")) {
      usedFoodIds.add(ref.slice("archetype-food:".length));
    } else if (ref.startsWith("curated:")) {
      usedSet.add(ref.slice("curated:".length));
    } else {
      usedSet.add(ref);
    }
  }

  const excludedFoodIds = new Set<string>();
  for (const ref of params.excludedFoodRefs ?? []) {
    if (ref.startsWith("curated-food:")) {
      excludedFoodIds.add(ref.slice("curated-food:".length));
    } else if (ref.startsWith("archetype-food:")) {
      excludedFoodIds.add(ref.slice("archetype-food:".length));
    } else {
      excludedFoodIds.add(ref);
    }
  }

  const prefLower = params.focusNote.toLowerCase();
  const isBudgetConstrained =
    params.travelStyle === "BUDGET" ||
    prefLower.includes("low cost") ||
    prefLower.includes("cheaper") ||
    prefLower.includes("avoid expensive");
  const baselineTable = curatedDest?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR;
  const fallbackDailyPerPersonInr = baselineTable[params.travelStyle].foodPerPersonDay * 4;
  const perPersonPerDayBudgetInr =
    params.totalBudget !== undefined
      ? convertToInrEstimate(params.totalBudget, params.currency) /
        Math.max(1, (params.durationDays ?? 3) * params.travellersCount)
      : fallbackDailyPerPersonInr;

  const diningTier = resolveDiningTier(
    params.travelStyle,
    perPersonPerDayBudgetInr,
    baselineTable,
    {
      budgetConstrained: isBudgetConstrained,
      prefLower,
    }
  );

  const res = buildDayPlanInternal({
    curatedDest,
    destinationName: curatedDest?.fullName ?? params.destinationName,
    destinationPlaceId: params.destinationPlaceId,
    dayNumber: params.dayNumber,
    durationDays: params.durationDays,
    date: params.date,
    travellersCount: params.travellersCount,
    currency: params.currency,
    travelStyle: params.travelStyle,
    interests: params.interests,
    prefLower,
    usedAttractionIds: usedSet,
    usedFoodIds,
    excludedFoodIds,
    diningTier,
    budgetConstrained: isBudgetConstrained,
    allocatedPerMealCost: null,
    journeyWindow: regenTravelPlan?.journeyWindow,
    seedOffset: params.seedOffset ?? (Date.now() % 7) + params.dayNumber + 1,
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
