import {
  DEFAULT_COST_BASELINE_INR,
  type CuratedFoodGuideItem,
  type StyleDailyCostBaselineInr,
} from "@/lib/planner/destinations";
import {
  GENERIC_DINING_ARCHETYPES,
  stripMealTitlePrefix,
  type DiningTier,
  type MealFit,
} from "@/lib/planner/dining-archetypes";
import type { TravelStyle } from "@/lib/validation/trip";

export { stripMealTitlePrefix, type DiningTier, type MealFit };

export type MealType = "LUNCH" | "DINNER";

/**
 * Documented thresholds used by `resolveDiningTier` to align meal selections
 * with user travel style, explicit preferences, and actual per-person daily budget.
 */
export const DINING_TIER_THRESHOLDS = {
  /** Below 75% of a destination's moderate daily per-person baseline shifts down toward BUDGET dining. */
  BUDGET_CEILING_VS_MODERATE_RATIO: 0.75,
  /** At or above 115% of budget daily baseline counts as budget headroom above bare-minimum travel. */
  BUDGET_HEADROOM_MULTIPLIER: 1.15,
  /** Above 180% of moderate daily baseline (or >= 90% of luxury baseline) supports LUXURY dining. */
  LUXURY_FLOOR_VS_MODERATE_RATIO: 1.8,
  LUXURY_BASELINE_MATCH_RATIO: 0.9,
} as const;

const ORDERED_TIERS: readonly DiningTier[] = ["BUDGET", "MODERATE", "LUXURY"];

const ADJACENT_TIER_MAP: Record<DiningTier, DiningTier[]> = {
  BUDGET: ["MODERATE"],
  MODERATE: ["BUDGET", "LUXURY"],
  LUXURY: ["MODERATE"],
};

export function computeDailyPerPersonBaselineInr(b: StyleDailyCostBaselineInr): number {
  return (
    Math.round(b.accommodationPerRoomNight / 2) +
    b.foodPerPersonDay +
    b.localTransportPerPersonDay +
    b.attractionsPerPersonDay +
    b.activitiesPerPersonDay +
    b.shoppingPerPersonDay +
    b.miscPerPersonDay
  );
}

export interface ResolveDiningTierPrefs {
  budgetConstrained?: boolean;
  avoidExpensive?: boolean;
  prefLower?: string;
}

/**
 * Resolves the appropriate dining tier ("BUDGET" | "MODERATE" | "LUXURY") from the
 * user's travel style, daily per-person budget (in INR), destination cost baseline,
 * and preference flags. Budget alone shifts the chosen travel style by at most 1 step.
 */
export function resolveDiningTier(
  style: TravelStyle,
  perPersonPerDayBudgetInr: number,
  baseline: Record<TravelStyle, StyleDailyCostBaselineInr> = DEFAULT_COST_BASELINE_INR,
  prefs: ResolveDiningTierPrefs = {}
): DiningTier {
  const prefLower = prefs.prefLower ?? "";
  const explicitAvoidExpensive =
    Boolean(prefs.avoidExpensive) ||
    prefLower.includes("avoid expensive") ||
    prefLower.includes("cheap meal") ||
    prefLower.includes("budget dining");

  if (explicitAvoidExpensive) {
    return "BUDGET";
  }

  const budgetDailyInr = computeDailyPerPersonBaselineInr(baseline.BUDGET);
  const moderateDailyInr = computeDailyPerPersonBaselineInr(baseline.MODERATE);
  const luxuryDailyInr = computeDailyPerPersonBaselineInr(baseline.LUXURY);

  const lowCeiling = Math.max(
    budgetDailyInr * DINING_TIER_THRESHOLDS.BUDGET_HEADROOM_MULTIPLIER,
    moderateDailyInr * DINING_TIER_THRESHOLDS.BUDGET_CEILING_VS_MODERATE_RATIO
  );
  const luxuryFloor = Math.min(
    luxuryDailyInr * DINING_TIER_THRESHOLDS.LUXURY_BASELINE_MATCH_RATIO,
    moderateDailyInr * DINING_TIER_THRESHOLDS.LUXURY_FLOOR_VS_MODERATE_RATIO
  );

  const styleIdx = ORDERED_TIERS.indexOf(style);
  let targetIdx = styleIdx;

  if (prefs.budgetConstrained || perPersonPerDayBudgetInr <= lowCeiling) {
    targetIdx = 0; // BUDGET
  } else if (perPersonPerDayBudgetInr >= luxuryFloor) {
    targetIdx = 2; // LUXURY
  } else if (style === "BUDGET" && perPersonPerDayBudgetInr >= moderateDailyInr * 1.15) {
    targetIdx = 1; // generous budget upgrades BUDGET by 1 step
  }

  // Clamp shift from the user's selected style to at most 1 step
  const clampedIdx = Math.max(0, Math.min(2, styleIdx + Math.sign(targetIdx - styleIdx)));
  return ORDERED_TIERS[clampedIdx] ?? "MODERATE";
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export interface PickedMealCandidate {
  guide: CuratedFoodGuideItem;
  isGenericArchetype: boolean;
  effectiveTier: DiningTier;
}

function instantiateArchetypes(params: {
  destinationName: string;
  reasonableFoodArea: string;
}): Array<PickedMealCandidate> {
  const cityShort = params.destinationName.split(",")[0]?.trim() || params.destinationName;
  const area = params.reasonableFoodArea || `Central ${cityShort}`;

  return GENERIC_DINING_ARCHETYPES.map((arch) => ({
    isGenericArchetype: true,
    effectiveTier: arch.tier,
    guide: {
      id: arch.id,
      title: arch.titleTemplate.replace(/\{city\}/g, cityShort),
      cuisineType: arch.cuisineType,
      description: arch.descriptionTemplate
        .replace(/\{city\}/g, cityShort)
        .replace(/\{area\}/g, area),
      areaLabel: area,
      vegetarianFriendly: arch.vegetarianFriendly,
      tier: arch.tier,
      mealFit: arch.mealFit,
      entryScope: "area",
      budgetCostPerPersonInr:
        arch.tier === "BUDGET" ? arch.costPerPersonInr : Math.round(arch.costPerPersonInr * 0.6),
      moderateCostPerPersonInr:
        arch.tier === "MODERATE" ? arch.costPerPersonInr : arch.costPerPersonInr,
      luxuryCostPerPersonInr:
        arch.tier === "LUXURY" ? arch.costPerPersonInr : Math.round(arch.costPerPersonInr * 1.6),
      mapSearchQuery: arch.mapSearchTemplate.replace(/\{city\}/g, cityShort),
    },
  }));
}

function mealFitCompatible(fit: MealFit, mealType: MealType): boolean {
  return fit === mealType || fit === "EITHER";
}

function sortCandidatesForPicker(
  list: PickedMealCandidate[],
  mealType: MealType,
  vegetarianPref: boolean,
  foodFocused: boolean
): PickedMealCandidate[] {
  return [...list].sort((a, b) => {
    // 1. Vegetarian preference takes first priority when enabled
    if (vegetarianPref && a.guide.vegetarianFriendly !== b.guide.vegetarianFriendly) {
      return a.guide.vegetarianFriendly ? -1 : 1;
    }
    // 2. Exact mealFit (LUNCH or DINNER) ranked ahead of EITHER
    const aExactFit = a.guide.mealFit === mealType ? 1 : 0;
    const bExactFit = b.guide.mealFit === mealType ? 1 : 0;
    if (aExactFit !== bExactFit) {
      return bExactFit - aExactFit;
    }
    // 3. When Food is a highlighted interest, surface verified named venues ahead of broad categories
    if (foodFocused) {
      const aVenue = a.guide.entryScope === "venue" ? 1 : 0;
      const bVenue = b.guide.entryScope === "venue" ? 1 : 0;
      if (aVenue !== bVenue) {
        return bVenue - aVenue;
      }
    }
    return a.guide.id.localeCompare(b.guide.id);
  });
}

/**
 * Selects a distinct meal venue/area candidate for lunch or dinner without same-day
 * overlap or trip-wide repetition until the pool is exhausted.
 * Mutates `usedIds` with the chosen candidate's id.
 */
export function pickMealVenue(params: {
  guides: CuratedFoodGuideItem[];
  tier: DiningTier;
  mealType: MealType;
  dayNumber: number;
  usedIds: Set<string>;
  sameDayIds?: Set<string>;
  excludedIds?: Set<string>;
  vegetarianPref: boolean;
  interests: string[];
  seedOffset?: number;
  destinationName?: string;
  reasonableFoodArea?: string;
}): PickedMealCandidate {
  const destinationName = params.destinationName ?? "Destination";
  const reasonableFoodArea = params.reasonableFoodArea ?? `Central ${destinationName}`;
  const foodFocused = params.interests.some((i) => i.toLowerCase().includes("food"));
  const seedOffset = params.seedOffset ?? 0;
  const adjacentTiers = ADJACENT_TIER_MAP[params.tier];

  const curatedCandidates: PickedMealCandidate[] = params.guides.map((guide) => ({
    guide,
    isGenericArchetype: false,
    effectiveTier: guide.tier,
  }));
  const archetypeCandidates = instantiateArchetypes({
    destinationName,
    reasonableFoodArea,
  });

  // Priority buckets:
  // 1. Curated exact tier + compatible mealFit
  // 2. Curated exact tier + any mealFit
  // 3. Curated adjacent tier + compatible mealFit
  // 4. Curated adjacent tier + any mealFit
  // 5. Generic archetypes exact tier + compatible mealFit
  // 6. Generic archetypes exact tier + any mealFit
  // 7. Generic archetypes adjacent tier
  // 8. Any remaining curated item
  // 9. Any remaining archetype item
  const buckets: PickedMealCandidate[][] = [
    curatedCandidates.filter(
      (c) => c.guide.tier === params.tier && mealFitCompatible(c.guide.mealFit, params.mealType)
    ),
    curatedCandidates.filter((c) => c.guide.tier === params.tier),
    curatedCandidates.filter(
      (c) =>
        adjacentTiers.includes(c.guide.tier) && mealFitCompatible(c.guide.mealFit, params.mealType)
    ),
    curatedCandidates.filter((c) => adjacentTiers.includes(c.guide.tier)),
    archetypeCandidates.filter(
      (c) => c.guide.tier === params.tier && mealFitCompatible(c.guide.mealFit, params.mealType)
    ),
    archetypeCandidates.filter((c) => c.guide.tier === params.tier),
    archetypeCandidates.filter((c) => adjacentTiers.includes(c.guide.tier)),
    curatedCandidates,
    archetypeCandidates,
  ];

  const filterUnused = (pool: PickedMealCandidate[], honorExcluded: boolean) =>
    pool.filter((c) => {
      if (params.usedIds.has(c.guide.id)) return false;
      if (params.sameDayIds?.has(c.guide.id)) return false;
      if (honorExcluded && params.excludedIds?.has(c.guide.id)) return false;
      return true;
    });

  const chooseFromPool = (pool: PickedMealCandidate[]): PickedMealCandidate => {
    const sorted = sortCandidatesForPicker(
      pool,
      params.mealType,
      params.vegetarianPref,
      foodFocused
    );
    const keyHash = stableHash(destinationName.toLowerCase());
    const mealOffset = params.mealType === "DINNER" ? 1 : 0;
    const idx =
      (keyHash + Math.max(0, params.dayNumber - 1) * 2 + mealOffset + seedOffset) % sorted.length;
    const chosen = sorted[idx]!;
    params.usedIds.add(chosen.guide.id);
    params.sameDayIds?.add(chosen.guide.id);
    return chosen;
  };

  // When vegetarianPref is requested, try to pick a vegetarianFriendly venue across the
  // bucket hierarchy first before falling back to non-vegetarian options.
  const pickAcrossBuckets = (honorExcluded: boolean, vegOnly: boolean): PickedMealCandidate | null => {
    for (let b = 0; b < buckets.length; b += 1) {
      const baseUnused = filterUnused(buckets[b]!, honorExcluded);
      const filtered = vegOnly
        ? baseUnused.filter((c) => c.guide.vegetarianFriendly)
        : baseUnused;
      if (filtered.length > 0) {
        if (b === 0 && seedOffset > 0 && filtered.length === 1) {
          const widerBase = filterUnused(buckets[1]!, honorExcluded);
          const wider = vegOnly
            ? widerBase.filter((c) => c.guide.vegetarianFriendly)
            : widerBase;
          if (wider.length > 1) {
            return chooseFromPool(wider);
          }
        }
        return chooseFromPool(filtered);
      }
    }
    return null;
  };

  // Pass A: honor excludedIds (e.g. Regenerate Day), preferring vegetarianFriendly when requested
  if (params.vegetarianPref) {
    const vegPick = pickAcrossBuckets(true, true);
    if (vegPick) return vegPick;
  }
  const primaryPick = pickAcrossBuckets(true, false);
  if (primaryPick) return primaryPick;

  // Pass B: relax excludedIds if all unused items were previously excluded
  if (params.excludedIds && params.excludedIds.size > 0) {
    if (params.vegetarianPref) {
      const vegFallback = pickAcrossBuckets(false, true);
      if (vegFallback) return vegFallback;
    }
    const excludedFallback = pickAcrossBuckets(false, false);
    if (excludedFallback) return excludedFallback;
  }

  // Pass C: entire curated + archetype pool exhausted on very long trips; allow reuse while
  // strictly preventing same-day lunch == dinner duplicate
  const allCandidates = [...curatedCandidates, ...archetypeCandidates];
  const sameTierRecycle = allCandidates.filter(
    (c) => c.guide.tier === params.tier && !params.sameDayIds?.has(c.guide.id)
  );
  const nonSameDay =
    sameTierRecycle.length > 0
      ? sameTierRecycle
      : allCandidates.filter((c) => !params.sameDayIds?.has(c.guide.id));
  return chooseFromPool(nonSameDay.length > 0 ? nonSameDay : allCandidates);
}

/**
 * Formats an honest tier-aligned meal title and description without using
 * "Reasonable" or "budget dining zone" wording for MODERATE or LUXURY meals.
 */
export function formatMealStopText(params: {
  tier: DiningTier;
  mealType: MealType;
  guide: CuratedFoodGuideItem;
  famousDishes: string[];
  vegetarianPref: boolean;
  travellersCount: number;
}): {
  title: string;
  description: string;
  costBasis: string;
} {
  const mealLabel = params.mealType === "LUNCH" ? "Lunch" : "Dinner";
  const dishesSummary = params.famousDishes.slice(0, 3).join(", ");
  const vegNote = params.vegetarianPref ? " Vegetarian-friendly focus." : "";

  if (params.tier === "BUDGET") {
    return {
      title: `Budget ${mealLabel}: ${params.guide.title}`,
      description: `${params.guide.description} Local, low-cost dishes: ${dishesSummary}. Neighborhood: ${params.guide.areaLabel}.${vegNote} Verify live hours and prices on Google Maps.`,
      costBasis: `Local, low-cost dining estimate for ${params.travellersCount}`,
    };
  }

  if (params.tier === "LUXURY") {
    const luxuryPrefix =
      params.mealType === "LUNCH" ? "Signature Lunch" : "Fine Dining Dinner";
    return {
      title: `${luxuryPrefix}: ${params.guide.title}`,
      description: `${params.guide.description} Elevated regional specialties: ${dishesSummary}. District: ${params.guide.areaLabel}.${vegNote} Verify reservations, menus, and prices on Google Maps.`,
      costBasis: `Fine-dining meal estimate for ${params.travellersCount}`,
    };
  }

  return {
    title: `${mealLabel}: ${params.guide.title}`,
    description: `${params.guide.description} Regional specialties: ${dishesSummary}. Dining area: ${params.guide.areaLabel}.${vegNote} Verify live hours and prices on Google Maps.`,
    costBasis: `Mid-range dining estimate for ${params.travellersCount}`,
  };
}
