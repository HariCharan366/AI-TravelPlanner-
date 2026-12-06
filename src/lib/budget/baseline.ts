import { roundMoney } from "@/lib/budget/calculator";
import type { StyleDailyCostBaselineInr } from "@/lib/planner/destinations";

export interface DestinationCostBreakdownInr {
  accommodation: number;
  localTransport: number;
  food: number;
  attractions: number;
  activities: number;
  shopping: number;
  misc: number;
  total: number;
  rooms: number;
  nights: number;
}

/**
 * Single source of truth for estimating baseline destination expenses in INR
 * from `dailyCostsInr` or `DEFAULT_COST_BASELINE_INR`.
 * Shared by trip generation (`generator.ts`), recommendations, and UI/API style estimators.
 */
export function estimateDestinationTotalInr(params: {
  baseline: StyleDailyCostBaselineInr;
  durationDays: number;
  travellersCount: number;
  lowCostFocus?: boolean;
}): DestinationCostBreakdownInr {
  const days = Math.max(1, Math.round(params.durationDays));
  const nights = days <= 1 ? 0 : days - 1;
  const pax = Math.max(1, Math.round(params.travellersCount));
  const rooms = Math.max(1, Math.ceil(pax / 2));
  const shoppingMultiplier = params.lowCostFocus ? 0.5 : 1;

  const accommodation = roundMoney(params.baseline.accommodationPerRoomNight * rooms * nights);
  const localTransport = roundMoney(params.baseline.localTransportPerPersonDay * pax * days);
  const food = roundMoney(params.baseline.foodPerPersonDay * pax * days);
  const attractions = roundMoney(params.baseline.attractionsPerPersonDay * pax * days);
  const activities = roundMoney(params.baseline.activitiesPerPersonDay * pax * days);
  const shopping = roundMoney(
    params.baseline.shoppingPerPersonDay * pax * days * shoppingMultiplier
  );
  const misc = roundMoney(params.baseline.miscPerPersonDay * pax * days);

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
    rooms,
    nights,
  };
}
