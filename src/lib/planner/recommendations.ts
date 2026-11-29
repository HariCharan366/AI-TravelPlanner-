import {
  convertFromInrEstimate,
  convertToInrEstimate,
  roundMoney,
} from "@/lib/budget/calculator";
import {
  CURATED_DESTINATIONS,
  type CuratedDestination,
  type StyleDailyCostBaselineInr,
} from "@/lib/planner/destinations";
import type { TravelStyle } from "@/lib/validation/trip";

export type BudgetFitLevel = "FITS_COMFORTABLY" | "CLOSE_FIT" | "OVER_BUDGET";

export interface DestinationCostBreakdownInr {
  accommodation: number;
  localTransport: number;
  food: number;
  attractions: number;
  activities: number;
  shopping: number;
  misc: number;
  total: number;
}

export interface DestinationRecommendation {
  destinationId: string;
  name: string;
  fullName: string;
  country: string;
  region: string;
  summary: string;
  bestSeason: string;
  idealDurationDays: { min: number; max: number };
  interests: string[];
  matchScore: number;
  estimatedTotalCost: number;
  estimatedPerPersonCost: number;
  currency: string;
  budgetFit: BudgetFitLevel;
  budgetFitLabel: string;
  budgetDelta: number;
  reasons: string[];
  budgetTip: string | null;
}

export function estimateDestinationTotalInr(params: {
  baseline: StyleDailyCostBaselineInr;
  durationDays: number;
  travellersCount: number;
  lowCostFocus?: boolean;
}): DestinationCostBreakdownInr {
  const days = Math.max(1, params.durationDays);
  const nights = Math.max(1, days - 1);
  const rooms = Math.max(1, Math.ceil(params.travellersCount / 2));
  const shoppingMultiplier = params.lowCostFocus ? 0.5 : 1;

  const accommodation = roundMoney(params.baseline.accommodationPerRoomNight * rooms * nights);
  const localTransport = roundMoney(
    params.baseline.localTransportPerPersonDay * params.travellersCount * days
  );
  const food = roundMoney(params.baseline.foodPerPersonDay * params.travellersCount * days);
  const attractions = roundMoney(
    params.baseline.attractionsPerPersonDay * params.travellersCount * days
  );
  const activities = roundMoney(
    params.baseline.activitiesPerPersonDay * params.travellersCount * days
  );
  const shopping = roundMoney(
    params.baseline.shoppingPerPersonDay * params.travellersCount * days * shoppingMultiplier
  );
  const misc = roundMoney(params.baseline.miscPerPersonDay * params.travellersCount * days);

  const total = roundMoney(
    accommodation + localTransport + food + attractions + activities + shopping + misc
  );

  return {
    accommodation,
    localTransport,
    food,
    attractions,
    activities,
    shopping,
    misc,
    total,
  };
}

function scoreDestination(
  dest: CuratedDestination,
  input: {
    totalBudget: number;
    currency: string;
    durationDays: number;
    travellersCount: number;
    travelStyle: TravelStyle;
    interests: string[];
    additionalPreferences: string;
  }
): DestinationRecommendation {
  const prefLower = input.additionalPreferences.toLowerCase();
  const lowCostFocus =
    prefLower.includes("avoid expensive") ||
    prefLower.includes("cheap") ||
    prefLower.includes("budget");

  const baseline = dest.dailyCostsInr[input.travelStyle];
  const estInr = estimateDestinationTotalInr({
    baseline,
    durationDays: input.durationDays,
    travellersCount: input.travellersCount,
    lowCostFocus,
  });

  const userBudgetInr = convertToInrEstimate(input.totalBudget, input.currency);
  const estimatedTotalCost = convertFromInrEstimate(estInr.total, input.currency);
  const estimatedPerPersonCost = roundMoney(estimatedTotalCost / Math.max(1, input.travellersCount));
  const budgetRatio = userBudgetInr > 0 ? estInr.total / userBudgetInr : 2;
  const budgetDelta = roundMoney(input.totalBudget - estimatedTotalCost);

  let budgetFit: BudgetFitLevel = "FITS_COMFORTABLY";
  let budgetFitLabel = "Fits Comfortably";
  let budgetScore = 45;
  let budgetTip: string | null = null;

  if (budgetRatio <= 0.9) {
    budgetFit = "FITS_COMFORTABLY";
    budgetFitLabel = "Fits Comfortably";
    budgetScore = 45;
  } else if (budgetRatio <= 1.08) {
    budgetFit = "CLOSE_FIT";
    budgetFitLabel = "Close Budget Fit";
    budgetScore = 36;
    budgetTip = "Very close to your cap—reducing optional shopping or using Budget stays keeps a safer buffer.";
  } else {
    budgetFit = "OVER_BUDGET";
    budgetFitLabel = "Exceeds Budget Cap";
    budgetScore = Math.max(5, Math.round(28 - (budgetRatio - 1) * 20));
    const budgetTierEst = convertFromInrEstimate(
      estimateDestinationTotalInr({
        baseline: dest.dailyCostsInr.BUDGET,
        durationDays: input.durationDays,
        travellersCount: input.travellersCount,
        lowCostFocus: true,
      }).total,
      input.currency
    );
    budgetTip =
      budgetTierEst <= input.totalBudget
        ? `Switching to Budget style drops the estimate to ~${budgetTierEst.toLocaleString()} ${input.currency}.`
        : `Consider shortening the trip or increasing budget cap beyond this ${input.durationDays}-day estimate.`;
  }

  // Interest overlap score (up to 35 points)
  const matchedInterests = input.interests.filter((i) => dest.interests.includes(i));
  const interestRatio =
    input.interests.length > 0 ? matchedInterests.length / input.interests.length : 0.5;
  const interestScore = Math.round(interestRatio * 35);

  // Duration suitability (up to 15 points)
  let durationScore = 8;
  const ideal = dest.idealDurationDays;
  if (input.durationDays >= ideal.min && input.durationDays <= ideal.max) {
    durationScore = 15;
  } else if (
    Math.abs(input.durationDays - ideal.min) <= 1 ||
    Math.abs(input.durationDays - ideal.max) <= 1
  ) {
    durationScore = 11;
  }

  // Preference keyword synergy (up to 5 points)
  let prefScore = 2;
  if (prefLower.includes("vegetarian") && dest.foodGuides.some((f) => f.vegetarianFriendly)) {
    prefScore += 2;
  }
  if (
    prefLower.includes("relaxed") &&
    dest.attractions.filter((a) => a.relaxedPaceFriendly).length >= 2
  ) {
    prefScore += 1;
  }

  const matchScore = Math.min(99, Math.max(20, budgetScore + interestScore + durationScore + prefScore));

  const reasons: string[] = [];
  if (matchedInterests.length > 0) {
    reasons.push(
      `Matches ${matchedInterests.length} of your interests (${matchedInterests.slice(0, 4).join(", ")})`
    );
  } else {
    reasons.push(`Offers diverse sightseeing across ${dest.interests.slice(0, 3).join(", ")}`);
  }

  if (budgetFit === "FITS_COMFORTABLY") {
    reasons.push(
      `Estimated local cost fits within your stated budget for ${input.travellersCount} traveller${input.travellersCount === 1 ? "" : "s"}`
    );
  } else if (budgetFit === "CLOSE_FIT") {
    reasons.push(`Estimated local cost sits right near your target ${input.currency} cap`);
  } else {
    reasons.push(
      `Typical ${input.travelStyle.toLowerCase()} estimate runs above your cap for ${input.durationDays} days`
    );
  }

  if (input.durationDays >= ideal.min && input.durationDays <= ideal.max) {
    reasons.push(`Well-suited to a ${input.durationDays}-day itinerary (${ideal.min}–${ideal.max} days recommended)`);
  } else {
    reasons.push(`Usually planned for ${ideal.min}–${ideal.max} days; adapted to ${input.durationDays} days`);
  }

  return {
    destinationId: dest.id,
    name: dest.name,
    fullName: dest.fullName,
    country: dest.country,
    region: dest.region,
    summary: dest.summary,
    bestSeason: dest.bestSeason,
    idealDurationDays: dest.idealDurationDays,
    interests: dest.interests,
    matchScore,
    estimatedTotalCost,
    estimatedPerPersonCost,
    currency: input.currency.toUpperCase(),
    budgetFit,
    budgetFitLabel,
    budgetDelta,
    reasons,
    budgetTip,
  };
}

export function recommendDestinations(params: {
  totalBudget: number;
  currency: string;
  durationDays: number;
  travellersCount: number;
  travelStyle: TravelStyle;
  interests: string[];
  additionalPreferences?: string;
  limit?: number;
}): DestinationRecommendation[] {
  const scored = CURATED_DESTINATIONS.map((dest) =>
    scoreDestination(dest, {
      totalBudget: params.totalBudget,
      currency: params.currency,
      durationDays: params.durationDays,
      travellersCount: params.travellersCount,
      travelStyle: params.travelStyle,
      interests: params.interests,
      additionalPreferences: params.additionalPreferences ?? "",
    })
  );

  scored.sort((a, b) => b.matchScore - a.matchScore);
  return scored.slice(0, params.limit ?? 6);
}
