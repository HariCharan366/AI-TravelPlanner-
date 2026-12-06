import {
  convertFromInrEstimate,
  roundMoney,
} from "@/lib/budget/calculator";
import { estimateDestinationTotalInr } from "@/lib/budget/baseline";
import {
  DEFAULT_COST_BASELINE_INR,
  findCuratedDestination,
  type CuratedDestination,
} from "@/lib/planner/destinations";
import { recommendDestinations } from "@/lib/planner/recommendations";
import {
  calculateExpectedTravelPlan,
  type ResolvedIntercityMode,
} from "@/lib/planner/transit-and-costs";
import { formatCurrency } from "@/lib/utils";
import type { IntercityTransportMode, TravelStyle } from "@/lib/validation/trip";

export { estimateDestinationTotalInr } from "@/lib/budget/baseline";

export const STYLE_ESTIMATE_LOW_FACTOR = 0.88; // -12%
export const STYLE_ESTIMATE_HIGH_FACTOR = 1.15; // +15%

export type EstimateConfidence = "CURATED" | "GENERAL";
export type BudgetEstimateStatus = "FITS_COMFORTABLY" | "TIGHT" | "BELOW_ESTIMATE";

export interface StyleCategoryBreakdown {
  stay: number;
  food: number;
  localTransport: number;
  intercityTransport: number;
  attractions: number;
  activities: number;
  shopping: number;
  misc: number;
}

export interface StyleBudgetEstimate {
  style: TravelStyle;
  estimatedTotal: number;
  lowTotal: number;
  highTotal: number;
  perPersonPerDay: number;
  rooms: number;
  nights: number;
  breakdown: StyleCategoryBreakdown;
  hasIntercityTransport: boolean;
  resolvedIntercityMode: ResolvedIntercityMode;
  intercityModeLabel: string | null;
  intercityTrainEstimate: number | null;
  intercityBusEstimate: number | null;
  intercityFlightEstimate: number | null;
}

export interface BudgetByStyleResult {
  destinationId: string | null;
  destinationName: string;
  confidence: EstimateConfidence;
  currency: string;
  durationDays: number;
  travellersCount: number;
  hasOrigin: boolean;
  originName: string | null;
  estimates: Record<TravelStyle, StyleBudgetEstimate>;
}

export interface BudgetFixApplyAction {
  type: "SET_STYLE" | "SET_DAYS" | "SET_BUDGET" | "SET_TRANSPORT";
  value: string | number;
  label: string;
}

export interface BudgetFixSuggestion {
  id: string;
  title: string;
  explanation: string;
  applyAction?: BudgetFixApplyAction;
}

export interface EstimateBudgetByStyleInput {
  destinationId?: string | null;
  destinationName: string;
  destinationCoords?: { lat: number; lng: number } | null;
  durationDays: number;
  travellersCount: number;
  currency: string;
  originName?: string | null;
  originCoords?: { lat: number; lng: number } | null;
  intercityTransportMode?: IntercityTransportMode;
  departureDate?: string | null;
  returnDate?: string | null;
}

const ALL_STYLES: TravelStyle[] = ["BUDGET", "MODERATE", "LUXURY"];

function formatStyleTitle(style: TravelStyle): string {
  switch (style) {
    case "BUDGET":
      return "Budget";
    case "LUXURY":
      return "Luxury";
    case "MODERATE":
    default:
      return "Moderate";
  }
}

function buildSingleStyleEstimate(params: {
  style: TravelStyle;
  curatedDest: CuratedDestination | null;
  input: EstimateBudgetByStyleInput;
  days: number;
  pax: number;
  currency: string;
  hasOrigin: boolean;
}): StyleBudgetEstimate {
  const baselineTable = params.curatedDest?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR;
  const baseInr = estimateDestinationTotalInr({
    baseline: baselineTable[params.style],
    durationDays: params.days,
    travellersCount: params.pax,
    lowCostFocus: params.style === "BUDGET",
  });

  let intercityTransport = 0;
  let resolvedIntercityMode: ResolvedIntercityMode = "LOCAL_ONLY";
  let intercityModeLabel: string | null = null;
  let intercityTrainEstimate: number | null = null;
  let intercityBusEstimate: number | null = null;
  let intercityFlightEstimate: number | null = null;

  if (params.hasOrigin && params.input.originName?.trim()) {
    const travelPlan = calculateExpectedTravelPlan({
      originName: params.input.originName.trim(),
      originCoords: params.input.originCoords ?? null,
      destinationId: params.curatedDest?.id ?? params.input.destinationId ?? "",
      destinationName: params.curatedDest?.fullName ?? params.input.destinationName.trim(),
      destinationCoords: params.input.destinationCoords ?? null,
      durationDays: params.days,
      travellersCount: params.pax,
      currency: params.currency,
      travelStyle: params.style,
      intercityTransportMode: params.input.intercityTransportMode ?? "AUTO",
      departureDate: params.input.departureDate ?? null,
      returnDate: params.input.returnDate ?? null,
      budgetConstrained: params.style === "BUDGET",
    });

    intercityTransport = roundMoney(travelPlan.intercityAllocatedCost);
    resolvedIntercityMode = travelPlan.resolvedIntercityMode;
    intercityModeLabel = travelPlan.transportSummaryLine;
    intercityTrainEstimate = travelPlan.trainEstimate.available
      ? travelPlan.trainEstimate.estimatedRoundTripCost
      : null;
    intercityBusEstimate = travelPlan.busEstimate.available
      ? travelPlan.busEstimate.estimatedRoundTripCost
      : null;
    intercityFlightEstimate = travelPlan.flightEstimate.available
      ? travelPlan.flightEstimate.estimatedRoundTripCost
      : null;
  }

  const stay = convertFromInrEstimate(baseInr.accommodation, params.currency);
  const food = convertFromInrEstimate(baseInr.food, params.currency);
  const localTransport = convertFromInrEstimate(baseInr.localTransport, params.currency);
  const attractions = convertFromInrEstimate(baseInr.attractions, params.currency);
  const activities = convertFromInrEstimate(baseInr.activities, params.currency);
  const shopping = convertFromInrEstimate(baseInr.shopping, params.currency);
  const misc = convertFromInrEstimate(baseInr.misc, params.currency);

  const estimatedTotal = roundMoney(
    stay + food + localTransport + intercityTransport + attractions + activities + shopping + misc
  );
  const lowTotal = roundMoney(estimatedTotal * STYLE_ESTIMATE_LOW_FACTOR);
  const highTotal = roundMoney(estimatedTotal * STYLE_ESTIMATE_HIGH_FACTOR);
  const perPersonPerDay = roundMoney(estimatedTotal / Math.max(1, params.days * params.pax));

  return {
    style: params.style,
    estimatedTotal,
    lowTotal,
    highTotal,
    perPersonPerDay,
    rooms: baseInr.rooms,
    nights: baseInr.nights,
    breakdown: {
      stay,
      food,
      localTransport,
      intercityTransport,
      attractions,
      activities,
      shopping,
      misc,
    },
    hasIntercityTransport: params.hasOrigin,
    resolvedIntercityMode,
    intercityModeLabel,
    intercityTrainEstimate,
    intercityBusEstimate,
    intercityFlightEstimate,
  };
}

/**
 * Estimates total & category-level budgets across all 3 travel styles (BUDGET, MODERATE, LUXURY)
 * using the exact same baseline tables (`dailyCostsInr` / `DEFAULT_COST_BASELINE_INR`) and room/night
 * formulas used by `generator.ts`, plus optional intercity round-trip transit when an origin is supplied.
 */
export function estimateBudgetByStyle(input: EstimateBudgetByStyleInput): BudgetByStyleResult {
  const days = Math.max(1, Math.min(30, Math.round(input.durationDays)));
  const pax = Math.max(1, Math.min(20, Math.round(input.travellersCount)));
  const currency = (input.currency || "INR").toUpperCase();
  const hasOrigin = Boolean(input.originName?.trim());

  const curatedDest =
    findCuratedDestination(input.destinationId ?? "") ??
    findCuratedDestination(input.destinationName);

  const estimates = {} as Record<TravelStyle, StyleBudgetEstimate>;
  for (const style of ALL_STYLES) {
    estimates[style] = buildSingleStyleEstimate({
      style,
      curatedDest,
      input,
      days,
      pax,
      currency,
      hasOrigin,
    });
  }

  return {
    destinationId: curatedDest?.id ?? input.destinationId ?? null,
    destinationName: curatedDest?.fullName ?? input.destinationName.trim(),
    confidence: curatedDest ? "CURATED" : "GENERAL",
    currency,
    durationDays: days,
    travellersCount: pax,
    hasOrigin,
    originName: hasOrigin ? input.originName!.trim() : null,
    estimates,
  };
}

/**
 * Compares a user-entered budget against the selected style's range.
 */
export function getBudgetFitStatus(params: {
  enteredBudget: number | null | undefined;
  styleEstimate: StyleBudgetEstimate;
}): BudgetEstimateStatus | null {
  if (
    params.enteredBudget == null ||
    !Number.isFinite(params.enteredBudget) ||
    params.enteredBudget <= 0
  ) {
    return null;
  }

  if (params.enteredBudget >= params.styleEstimate.estimatedTotal) {
    return "FITS_COMFORTABLY";
  }
  if (params.enteredBudget >= params.styleEstimate.lowTotal) {
    return "TIGHT";
  }
  return "BELOW_ESTIMATE";
}

/**
 * Generates ranked, deterministic suggestions ONLY when `enteredBudget < selectedStyle.lowTotal`
 * (never auto-changing inputs and returning empty array when the budget fits).
 */
export function suggestBudgetFixes(params: {
  selectedStyle: TravelStyle;
  enteredBudget: number | null | undefined;
  estimates: Record<TravelStyle, StyleBudgetEstimate>;
  durationDays: number;
  travellersCount: number;
  destinationId?: string | null;
  destinationName: string;
  destinationCoords?: { lat: number; lng: number } | null;
  currency?: string;
  originName?: string | null;
  originCoords?: { lat: number; lng: number } | null;
  intercityTransportMode?: IntercityTransportMode;
  interests?: string[];
}): BudgetFixSuggestion[] {
  const { selectedStyle, enteredBudget, estimates } = params;
  const selectedEst = estimates[selectedStyle];
  if (
    !selectedEst ||
    enteredBudget == null ||
    !Number.isFinite(enteredBudget) ||
    enteredBudget <= 0 ||
    enteredBudget >= selectedEst.lowTotal
  ) {
    return [];
  }

  const currency = (params.currency || "INR").toUpperCase();
  const days = Math.max(1, Math.min(30, Math.round(params.durationDays)));
  const pax = Math.max(1, Math.min(20, Math.round(params.travellersCount)));
  const curatedDest =
    findCuratedDestination(params.destinationId ?? "") ??
    findCuratedDestination(params.destinationName);

  const suggestions: BudgetFixSuggestion[] = [];

  // 1. Switch to a more economical style that fits (if user didn't already choose BUDGET)
  const cheaperCandidates: TravelStyle[] =
    selectedStyle === "LUXURY"
      ? ["MODERATE", "BUDGET"]
      : selectedStyle === "MODERATE"
        ? ["BUDGET"]
        : [];

  if (cheaperCandidates.length > 0) {
    const comfortablyFitting = cheaperCandidates.find(
      (s) => estimates[s].estimatedTotal <= enteredBudget
    );
    const rangeFitting =
      comfortablyFitting ??
      cheaperCandidates.find((s) => estimates[s].lowTotal <= enteredBudget);

    if (rangeFitting) {
      const target = estimates[rangeFitting];
      const label = formatStyleTitle(rangeFitting);
      suggestions.push({
        id: "switch-style",
        title: `Switch to ${label} (about ${formatCurrency(target.estimatedTotal, currency)})`,
        explanation: `${label} (${formatCurrency(target.lowTotal, currency)}–${formatCurrency(target.highTotal, currency)}) fits your ${formatCurrency(enteredBudget, currency)} budget without cutting trip days.`,
        applyAction: {
          type: "SET_STYLE",
          value: rangeFitting,
          label: `Switch to ${label}`,
        },
      });
    } else {
      const budgetEst = estimates.BUDGET;
      if (budgetEst.estimatedTotal < selectedEst.estimatedTotal) {
        suggestions.push({
          id: "switch-style",
          title: `Try Budget style (about ${formatCurrency(budgetEst.estimatedTotal, currency)})`,
          explanation: `Switching from ${formatStyleTitle(selectedStyle)} lowers the estimate from ${formatCurrency(selectedEst.estimatedTotal, currency)} to about ${formatCurrency(budgetEst.estimatedTotal, currency)}.`,
          applyAction: {
            type: "SET_STYLE",
            value: "BUDGET",
            label: "Switch to Budget",
          },
        });
      }
    }
  }

  // 2. Cheaper intercity transport mode when intercity share is large (>= 18% of total) and Flight is active
  if (
    selectedEst.hasIntercityTransport &&
    selectedEst.resolvedIntercityMode === "FLIGHT" &&
    selectedEst.breakdown.intercityTransport >= selectedEst.estimatedTotal * 0.18
  ) {
    const trainCost = selectedEst.intercityTrainEstimate;
    const busCost = selectedEst.intercityBusEstimate;
    let cheaperMode: "TRAIN" | "BUS" | null = null;
    let cheaperCost = selectedEst.breakdown.intercityTransport;

    if (trainCost !== null && trainCost < cheaperCost * 0.8) {
      cheaperMode = "TRAIN";
      cheaperCost = trainCost;
    }
    if (busCost !== null && busCost < cheaperCost * 0.9 && (cheaperMode === null || busCost < cheaperCost)) {
      cheaperMode = "BUS";
      cheaperCost = busCost;
    }

    if (cheaperMode) {
      const savings = roundMoney(selectedEst.breakdown.intercityTransport - cheaperCost);
      const modeName = cheaperMode === "TRAIN" ? "Train" : "Bus";
      suggestions.push({
        id: "cheaper-transport",
        title: `Switch travel mode to ${modeName}`,
        explanation: `Using ${modeName} (~${formatCurrency(cheaperCost, currency)}) instead of Flight (~${formatCurrency(selectedEst.breakdown.intercityTransport, currency)}) cuts round-trip transport by about ${formatCurrency(savings, currency)}.`,
        applyAction: {
          type: "SET_TRANSPORT",
          value: cheaperMode,
          label: `Switch to ${modeName}`,
        },
      });
    }
  }

  // 3. Fewer days: find the largest day count in [1, days - 1] whose selected-style lowTotal <= enteredBudget
  if (days > 1) {
    let bestDays: number | null = null;
    let bestDayEst: StyleBudgetEstimate | null = null;
    for (let d = days - 1; d >= 1; d -= 1) {
      const candidate = buildSingleStyleEstimate({
        style: selectedStyle,
        curatedDest,
        input: {
          destinationId: params.destinationId,
          destinationName: params.destinationName,
          destinationCoords: params.destinationCoords,
          durationDays: d,
          travellersCount: pax,
          currency,
          originName: params.originName,
          originCoords: params.originCoords,
          intercityTransportMode: params.intercityTransportMode,
        },
        days: d,
        pax,
        currency,
        hasOrigin: Boolean(params.originName?.trim()),
      });
      if (candidate.lowTotal <= enteredBudget) {
        bestDays = d;
        bestDayEst = candidate;
        break;
      }
    }

    if (bestDays !== null && bestDayEst !== null) {
      suggestions.push({
        id: "fewer-days",
        title: `Trim trip to ${bestDays} ${bestDays === 1 ? "day" : "days"}`,
        explanation: `At your ${formatCurrency(enteredBudget, currency)} budget, ${bestDays} ${bestDays === 1 ? "day" : "days"} is the longest ${formatStyleTitle(selectedStyle)} stay inside range (${formatCurrency(bestDayEst.lowTotal, currency)}–${formatCurrency(bestDayEst.highTotal, currency)}).`,
        applyAction: {
          type: "SET_DAYS",
          value: bestDays,
          label: `Use ${bestDays} ${bestDays === 1 ? "day" : "days"}`,
        },
      });
    }
  }

  // 4. Cheaper curated alternatives from existing recommendDestinations()
  const recommendations = recommendDestinations({
    totalBudget: enteredBudget,
    currency,
    durationDays: days,
    travellersCount: pax,
    travelStyle: selectedStyle,
    interests: params.interests && params.interests.length > 0 ? params.interests : ["Culture", "Food"],
    limit: 6,
  });

  const currentDestId = curatedDest?.id ?? null;
  const currentDestLower = params.destinationName.trim().toLowerCase();
  const altDestinations = recommendations
    .filter(
      (r) =>
        r.destinationId !== currentDestId &&
        !currentDestLower.includes(r.name.toLowerCase()) &&
        r.estimatedTotalCost <= selectedEst.estimatedTotal * 0.9 &&
        (r.budgetFit === "FITS_COMFORTABLY" || r.budgetFit === "CLOSE_FIT")
    )
    .slice(0, 2);

  if (altDestinations.length > 0) {
    const names = altDestinations
      .map((d) => `${d.name} (~${formatCurrency(d.estimatedTotalCost, currency)})`)
      .join(" or ");
    suggestions.push({
      id: "cheaper-destinations",
      title: `Consider more affordable curated destinations`,
      explanation: `For ${days} ${days === 1 ? "day" : "days"} in ${formatStyleTitle(selectedStyle)} style, ${names} fit closer to ${formatCurrency(enteredBudget, currency)}.`,
    });
  }

  // 5. Raise budget to at least the selected style's low estimate
  suggestions.push({
    id: "raise-budget",
    title: `Set budget to ${formatCurrency(selectedEst.lowTotal, currency)}`,
    explanation: `Raising your cap to ${formatCurrency(selectedEst.lowTotal, currency)} meets the minimum typical ${formatStyleTitle(selectedStyle)} estimate (${formatCurrency(selectedEst.lowTotal, currency)}–${formatCurrency(selectedEst.highTotal, currency)}).`,
    applyAction: {
      type: "SET_BUDGET",
      value: selectedEst.lowTotal,
      label: `Set budget to ${formatCurrency(selectedEst.lowTotal, currency)}`,
    },
  });

  return suggestions;
}

