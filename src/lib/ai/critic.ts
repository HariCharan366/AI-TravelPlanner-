import { EXPENSE_CATEGORIES } from "@/lib/validation/trip";
import type { AiItineraryPlan } from "@/lib/ai/schemas";
import type { JourneyScheduleWindow } from "@/lib/planner/transit-and-costs";

export interface CriticValidationResult {
  passed: boolean;
  issues: string[];
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Deterministic Critic / Validator checking generated AI itineraries for budget adherence,
 * cross-day duplicate sights, time overlaps, daily load bounds, and transit windows.
 */
import type { DiningTier } from "@/lib/planner/dining-archetypes";
import { stripMealTitlePrefix } from "@/lib/planner/dining-archetypes";

export function validateAndCritiqueItinerary(params: {
  plan: AiItineraryPlan;
  durationDays: number;
  totalBudget: number;
  budgetConstrained: boolean;
  journeyWindow?: JourneyScheduleWindow;
  avoidTerms?: string[];
  diningTier?: DiningTier;
}): CriticValidationResult {
  const issues: string[] = [];
  const { plan } = params;

  // 1. Exact day count & sequential dayNumbers
  if (plan.days.length !== params.durationDays) {
    issues.push(`Expected ${params.durationDays} days, received ${plan.days.length}.`);
  }
  const dayNumbers = plan.days.map((d) => d.dayNumber);
  for (let i = 1; i <= params.durationDays; i++) {
    if (!dayNumbers.includes(i)) {
      issues.push(`Missing Day ${i} in schedule.`);
    }
  }

  // 2. Budget Cap & 7-Category completeness
  const presentCats = new Set(plan.expenses.map((e) => e.category));
  for (const requiredCat of EXPENSE_CATEGORIES) {
    if (!presentCats.has(requiredCat)) {
      issues.push(`Missing expense category ${requiredCat}.`);
    }
  }

  const totalEstimated = plan.expenses.reduce((s, e) => s + e.estimatedAmount, 0);
  const maxAllowed = params.budgetConstrained
    ? params.totalBudget
    : Math.max(params.totalBudget * 1.05, params.totalBudget);
  if (totalEstimated > maxAllowed) {
    issues.push(
      `Total expenses (${Math.round(totalEstimated)}) exceed budget ceiling (${Math.round(maxAllowed)}).`
    );
  }

  // 3. No cross-day duplicate attractions or dining venues, same-day lunch != dinner, valid non-overlapping time slots
  const seenAttractionTitles = new Set<string>();
  const seenRestaurantCounts = new Map<string, { title: string; count: number }>();
  const arrivalStartMin = params.journeyWindow?.hasIntercityTravel
    ? toMinutes(params.journeyWindow.day1ArrivalStartTime)
    : 0;
  const departureCutoffMin = params.journeyWindow?.hasIntercityTravel
    ? toMinutes(params.journeyWindow.lastDayReturnCutoffTime)
    : 24 * 60;

  for (const day of plan.days) {
    if (day.activities.length > 6) {
      issues.push(`Day ${day.dayNumber} has unrealistic load (${day.activities.length} stops > 6).`);
    }

    let totalDayMinutes = 0;
    let prevEnd = -1;
    const dayRestaurantKeys = new Set<string>();

    const sorted = [...day.activities].sort(
      (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime)
    );

    for (const act of sorted) {
      const start = toMinutes(act.startTime);
      const end = toMinutes(act.endTime);
      if (end <= start) {
        issues.push(`Day ${day.dayNumber} stop "${act.title}" ends (${act.endTime}) before starting (${act.startTime}).`);
      }
      if (prevEnd > start) {
        issues.push(`Day ${day.dayNumber} has overlapping time slots around "${act.title}" (${act.startTime}).`);
      }
      prevEnd = end;
      totalDayMinutes += end - start;

      if (act.category !== "RESTAURANT") {
        const key = act.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (seenAttractionTitles.has(key)) {
          issues.push(`Duplicate attraction "${act.title}" across days.`);
        }
        seenAttractionTitles.add(key);
      } else {
        const venueKey = stripMealTitlePrefix(act.title)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
        if (venueKey) {
          const duplicateSameDay = dayRestaurantKeys.has(venueKey);
          if (duplicateSameDay) {
            issues.push(
              `Day ${day.dayNumber} schedules the same dining venue ("${act.title}") for multiple meals — lunch and dinner must differ.`
            );
          }
          dayRestaurantKeys.add(venueKey);

          const prevEntry = seenRestaurantCounts.get(venueKey);
          const nextCount = (prevEntry?.count ?? 0) + 1;
          seenRestaurantCounts.set(venueKey, {
            title: prevEntry?.title ?? act.title,
            count: nextCount,
          });
          if (!duplicateSameDay && nextCount === 2) {
            issues.push(
              `Repeated dining venue "${prevEntry?.title ?? act.title}" across multiple meals — choose a distinct restaurant per meal.`
            );
          }
        }

        const diningHay = `${act.title} ${act.description}`;
        if (
          params.diningTier === "LUXURY" &&
          /\b(budget tiffin|street stall|roadside stall|railway canteen|cheap meal|low-cost mess)\b/i.test(
            diningHay
          )
        ) {
          issues.push(
            `Day ${day.dayNumber} dining stop "${act.title}" conflicts with resolved LUXURY dining tier.`
          );
        } else if (
          params.diningTier === "BUDGET" &&
          /\b(fine dining|degustation|champagne|michelins?|tasting menu|five[- ]star)\b/i.test(
            diningHay
          )
        ) {
          issues.push(
            `Day ${day.dayNumber} dining stop "${act.title}" conflicts with resolved BUDGET dining tier.`
          );
        }
      }

      if (params.avoidTerms && params.avoidTerms.length > 0) {
        const hay = `${act.title} ${act.description}`.toLowerCase();
        for (const avoided of params.avoidTerms) {
          if (hay.includes(avoided)) {
            issues.push(`Day ${day.dayNumber} stop "${act.title}" conflicts with avoided preference "${avoided}".`);
          }
        }
      }

      if (day.dayNumber === 1 && arrivalStartMin > 0 && start + 30 < arrivalStartMin) {
        issues.push(
          `Day 1 stop "${act.title}" (${act.startTime}) starts before expected transit arrival (${params.journeyWindow?.day1ArrivalStartTime}).`
        );
      }

      if (
        day.dayNumber === params.durationDays &&
        departureCutoffMin < 23 * 60 &&
        end - 30 > departureCutoffMin
      ) {
        issues.push(
          `Last day stop "${act.title}" (${act.endTime}) finishes past return departure cutoff (${params.journeyWindow?.lastDayReturnCutoffTime}).`
        );
      }
    }

    if (totalDayMinutes > 660) {
      issues.push(
        `Day ${day.dayNumber} exceeds realistic active daily load (${Math.round(totalDayMinutes / 60)}h > 11h).`
      );
    }
  }

  return {
    passed: issues.length === 0,
    issues,
  };
}
