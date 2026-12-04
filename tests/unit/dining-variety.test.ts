import { describe, expect, it } from "vitest";
import { validateAndCritiqueItinerary } from "@/lib/ai/critic";
import type { AiItineraryPlan } from "@/lib/ai/schemas";
import { CURATED_DESTINATIONS, DEFAULT_COST_BASELINE_INR } from "@/lib/planner/destinations";
import {
  formatMealStopText,
  pickMealVenue,
  resolveDiningTier,
} from "@/lib/planner/dining-picker";
import { generateSingleDayPreview } from "@/lib/planner/generator";

describe("Dining Variety, Tier Resolution, Regeneration & Critic Rules", () => {
  it("never repeats a restaurant across 1-10 day trips or pairs identical lunch/dinner on any day across all 29 curated cities and non-curated cities", () => {
    const cityInputs = [
      ...CURATED_DESTINATIONS.map((d) => ({
        name: d.fullName,
        guides: d.foodGuides,
      })),
      {
        name: "Nellore, Andhra Pradesh, India",
        guides: [],
      },
    ];

    for (const city of cityInputs) {
      for (const tier of ["BUDGET", "MODERATE", "LUXURY"] as const) {
        const usedIds = new Set<string>();
        const seenAcrossTrip = new Set<string>();

        for (let day = 1; day <= 10; day += 1) {
          const sameDayIds = new Set<string>();
          const lunch = pickMealVenue({
            guides: city.guides,
            tier,
            mealType: "LUNCH",
            dayNumber: day,
            usedIds,
            sameDayIds,
            vegetarianPref: false,
            interests: ["Food", "Culture"],
            destinationName: city.name,
            reasonableFoodArea: `Central ${city.name.split(",")[0]}`,
          });
          const dinner = pickMealVenue({
            guides: city.guides,
            tier,
            mealType: "DINNER",
            dayNumber: day,
            usedIds,
            sameDayIds,
            vegetarianPref: false,
            interests: ["Food", "Culture"],
            destinationName: city.name,
            reasonableFoodArea: `Central ${city.name.split(",")[0]}`,
          });

          expect(lunch.guide.id).not.toBe(dinner.guide.id);
          expect(seenAcrossTrip.has(lunch.guide.id)).toBe(false);
          expect(seenAcrossTrip.has(dinner.guide.id)).toBe(false);
          seenAcrossTrip.add(lunch.guide.id);
          seenAcrossTrip.add(dinner.guide.id);
        }

        expect(seenAcrossTrip.size).toBe(20);
      }
    }
  });

  it("selects completely different venues and tier-appropriate labels for BUDGET vs LUXURY on the same city", () => {
    const jaipur = CURATED_DESTINATIONS.find((d) => d.id === "jaipur-india")!;
    const budgetDay = generateSingleDayPreview({
      destinationName: jaipur.fullName,
      destinationPlaceId: `curated:${jaipur.id}`,
      dayNumber: 1,
      date: new Date("2026-12-10T00:00:00Z"),
      travellersCount: 2,
      currency: "INR",
      travelStyle: "BUDGET",
      interests: ["Culture", "Food"],
      existingUsedRefs: [],
      totalBudget: 12000,
      durationDays: 3,
      seedOffset: 0,
      focusNote: "",
    });
    const luxuryDay = generateSingleDayPreview({
      destinationName: jaipur.fullName,
      destinationPlaceId: `curated:${jaipur.id}`,
      dayNumber: 1,
      date: new Date("2026-12-10T00:00:00Z"),
      travellersCount: 2,
      currency: "INR",
      travelStyle: "LUXURY",
      interests: ["Culture", "Food"],
      existingUsedRefs: [],
      totalBudget: 120000,
      durationDays: 3,
      seedOffset: 0,
      focusNote: "",
    });

    const budgetMeals = budgetDay.day.activities.filter((a) => a.category === "RESTAURANT");
    const luxuryMeals = luxuryDay.day.activities.filter((a) => a.category === "RESTAURANT");
    expect(budgetMeals).toHaveLength(2);
    expect(luxuryMeals).toHaveLength(2);

    const budgetRefs = new Set(budgetMeals.map((m) => m.googlePlaceId));
    const luxuryRefs = new Set(luxuryMeals.map((m) => m.googlePlaceId));
    for (const ref of luxuryRefs) {
      expect(budgetRefs.has(ref)).toBe(false);
    }

    expect(budgetMeals[0]!.title).toMatch(/^Budget Lunch:/);
    expect(budgetMeals[1]!.title).toMatch(/^Budget Dinner:/);
    expect(budgetMeals[0]!.description).toContain("Local, low-cost");

    expect(luxuryMeals[0]!.title).toMatch(/^Signature Lunch:/);
    expect(luxuryMeals[1]!.title).toMatch(/^Fine Dining Dinner:/);
    for (const m of luxuryMeals) {
      expect(m.title).not.toMatch(/Reasonable/i);
      expect(m.description).not.toMatch(/budget dining zone|budget-friendly/i);
    }

    const budgetFoodSum = budgetMeals.reduce((s, m) => s + m.estimatedCost, 0);
    const luxuryFoodSum = luxuryMeals.reduce((s, m) => s + m.estimatedCost, 0);
    expect(luxuryFoodSum).toBeGreaterThan(budgetFoodSum * 2);
  });

  it("enforces documented thresholds and at-most-1-step budget shift in resolveDiningTier", () => {
    const baseline = CURATED_DESTINATIONS.find((d) => d.id === "jaipur-india")!.dailyCostsInr;

    expect(resolveDiningTier("MODERATE", 2500, baseline, { budgetConstrained: true })).toBe(
      "BUDGET"
    );
    expect(
      resolveDiningTier("LUXURY", 9000, baseline, { prefLower: "avoid expensive meals" })
    ).toBe("BUDGET");
    expect(resolveDiningTier("LUXURY", 14000, baseline, {})).toBe("LUXURY");
    expect(resolveDiningTier("MODERATE", 7000, baseline, {})).toBe("MODERATE");
    expect(resolveDiningTier("MODERATE", 18000, baseline, {})).toBe("LUXURY");
    // Budget shifts chosen style by at most 1 step
    expect(resolveDiningTier("BUDGET", 25000, baseline, {})).toBe("MODERATE");
    expect(resolveDiningTier("LUXURY", 1800, baseline, { budgetConstrained: true })).toBe(
      "MODERATE"
    );
    expect(resolveDiningTier("BUDGET", 2400, DEFAULT_COST_BASELINE_INR, {})).toBe("BUDGET");
  });

  it("prioritizes vegetarianFriendly venues when vegetarianPref is enabled", () => {
    for (const destId of ["jaipur-india", "goa-india", "kochi-india", "tokyo-japan"]) {
      const dest = CURATED_DESTINATIONS.find((d) => d.id === destId)!;
      const usedIds = new Set<string>();
      const pick = pickMealVenue({
        guides: dest.foodGuides,
        tier: "MODERATE",
        mealType: "DINNER",
        dayNumber: 1,
        usedIds,
        vegetarianPref: true,
        interests: ["Culture"],
        destinationName: dest.fullName,
      });
      expect(pick.guide.vegetarianFriendly).toBe(true);
    }
  });

  it("is deterministic for identical inputs and switches dining venues on Regenerate Day", () => {
    const jaipur = CURATED_DESTINATIONS.find((d) => d.id === "jaipur-india")!;

    const firstA = pickMealVenue({
      guides: jaipur.foodGuides,
      tier: "MODERATE",
      mealType: "LUNCH",
      dayNumber: 1,
      usedIds: new Set<string>(),
      vegetarianPref: false,
      interests: ["Culture"],
      seedOffset: 0,
      destinationName: jaipur.fullName,
    });
    const firstB = pickMealVenue({
      guides: jaipur.foodGuides,
      tier: "MODERATE",
      mealType: "LUNCH",
      dayNumber: 1,
      usedIds: new Set<string>(),
      vegetarianPref: false,
      interests: ["Culture"],
      seedOffset: 0,
      destinationName: jaipur.fullName,
    });
    expect(firstA.guide.id).toBe(firstB.guide.id);

    const initialDay = generateSingleDayPreview({
      destinationName: jaipur.fullName,
      destinationPlaceId: `curated:${jaipur.id}`,
      dayNumber: 1,
      date: new Date("2026-12-10T00:00:00Z"),
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["Culture", "Food"],
      existingUsedRefs: [],
      seedOffset: 0,
      focusNote: "",
    });
    const prevFoodRefs = initialDay.day.activities
      .filter((a) => a.category === "RESTAURANT")
      .map((a) => a.googlePlaceId!)
      .filter(Boolean);

    const regeneratedDay = generateSingleDayPreview({
      destinationName: jaipur.fullName,
      destinationPlaceId: `curated:${jaipur.id}`,
      dayNumber: 1,
      date: new Date("2026-12-10T00:00:00Z"),
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["Culture", "Food"],
      existingUsedRefs: [],
      excludedFoodRefs: prevFoodRefs,
      seedOffset: 1,
      focusNote: "Relaxed heritage focus",
    });

    const newFoodRefs = regeneratedDay.day.activities
      .filter((a) => a.category === "RESTAURANT")
      .map((a) => a.googlePlaceId!);
    for (const ref of newFoodRefs) {
      expect(prevFoodRefs.includes(ref)).toBe(false);
    }
  });

  it("formats honest tier labels via formatMealStopText without leaked budget phrases", () => {
    const jaipur = CURATED_DESTINATIONS.find((d) => d.id === "jaipur-india")!;
    const guide = jaipur.foodGuides.find((g) => g.tier === "LUXURY")!;
    const lux = formatMealStopText({
      tier: "LUXURY",
      mealType: "DINNER",
      guide,
      famousDishes: ["Dal Baati Churma"],
      vegetarianPref: true,
      travellersCount: 2,
    });
    expect(lux.title).toContain("Fine Dining Dinner:");
    expect(lux.description).not.toMatch(/Reasonable|budget dining zone/i);
  });

  it("rejects same-day identical lunch/dinner, repeated cross-day restaurants, and tier mismatches in Critic", () => {
    const makeDayMealsPlan = (
      day1Lunch: string,
      day1Dinner: string,
      day2Lunch: string,
      day2Dinner: string,
      mealDesc = "Curated regional restaurant in central district."
    ): AiItineraryPlan => ({
      title: "Jaipur 2-Day Plan",
      overviewDescription: "Heritage and culinary circuit in Jaipur.",
      practicalTips: ["Start early at hillside forts."],
      days: [
        {
          dayNumber: 1,
          title: "Day 1: Forts",
          summary: "Morning fort visit and two dining stops.",
          practicalTip: "Stay hydrated.",
          activities: [
            {
              period: "MORNING",
              category: "ATTRACTION",
              title: "Amber Fort",
              description: "Historic hilltop fort.",
              startTime: "09:00",
              endTime: "11:30",
              durationMinutes: 150,
              estimatedCost: 500,
              cuisineType: null,
              reason: "Major monument.",
            },
            {
              period: "AFTERNOON",
              category: "RESTAURANT",
              title: day1Lunch,
              description: mealDesc,
              startTime: "12:30",
              endTime: "13:45",
              durationMinutes: 75,
              estimatedCost: 800,
              cuisineType: "Rajasthani",
              reason: "Midday lunch.",
            },
            {
              period: "EVENING",
              category: "RESTAURANT",
              title: day1Dinner,
              description: mealDesc,
              startTime: "19:30",
              endTime: "20:45",
              durationMinutes: 75,
              estimatedCost: 900,
              cuisineType: "Rajasthani",
              reason: "Evening dinner.",
            },
          ],
        },
        {
          dayNumber: 2,
          title: "Day 2: Old City",
          summary: "Observatory walk and two distinct dining venues.",
          practicalTip: "Walk central bazaars.",
          activities: [
            {
              period: "MORNING",
              category: "ATTRACTION",
              title: "Jantar Mantar",
              description: "Historic astronomical instruments.",
              startTime: "09:00",
              endTime: "11:00",
              durationMinutes: 120,
              estimatedCost: 400,
              cuisineType: null,
              reason: "Central heritage.",
            },
            {
              period: "AFTERNOON",
              category: "RESTAURANT",
              title: day2Lunch,
              description: mealDesc,
              startTime: "12:30",
              endTime: "13:45",
              durationMinutes: 75,
              estimatedCost: 800,
              cuisineType: "Rajasthani",
              reason: "Day 2 lunch.",
            },
            {
              period: "EVENING",
              category: "RESTAURANT",
              title: day2Dinner,
              description: mealDesc,
              startTime: "19:30",
              endTime: "20:45",
              durationMinutes: 75,
              estimatedCost: 900,
              cuisineType: "Rajasthani",
              reason: "Day 2 dinner.",
            },
          ],
        },
      ],
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 8000, notes: "1 night hotel" },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 1800, notes: "Auto/cabs" },
        { category: "FOOD", estimatedAmount: 3400, notes: "Distinct meals" },
        { category: "ATTRACTIONS", estimatedAmount: 900, notes: "Entry tickets" },
        { category: "ACTIVITIES", estimatedAmount: 500, notes: "Guides" },
        { category: "SHOPPING", estimatedAmount: 500, notes: "Crafts" },
        { category: "MISCELLANEOUS", estimatedAmount: 300, notes: "Water" },
      ],
    });

    // 1. Same-day identical lunch & dinner
    const sameDayBad = validateAndCritiqueItinerary({
      plan: makeDayMealsPlan(
        "Lunch: LMB Johari Bazaar",
        "Dinner: LMB Johari Bazaar",
        "Lunch: Handi Restaurant",
        "Dinner: Bar Palladio"
      ),
      durationDays: 2,
      totalBudget: 25000,
      budgetConstrained: false,
      diningTier: "MODERATE",
    });
    expect(sameDayBad.passed).toBe(false);
    expect(sameDayBad.issues.some((i) => /lunch and dinner must differ/i.test(i))).toBe(true);

    // 2. Repeated restaurant across different days
    const crossDayRepeat = validateAndCritiqueItinerary({
      plan: makeDayMealsPlan(
        "Lunch: Handi Restaurant",
        "Dinner: LMB Johari Bazaar",
        "Lunch: Rawat Kachori",
        "Dinner: Handi Restaurant"
      ),
      durationDays: 2,
      totalBudget: 25000,
      budgetConstrained: false,
      diningTier: "MODERATE",
    });
    expect(crossDayRepeat.passed).toBe(false);
    expect(crossDayRepeat.issues.some((i) => /Repeated dining venue/i.test(i))).toBe(true);

    // 3. Tier mismatch (budget street stall on LUXURY plan)
    const tierMismatch = validateAndCritiqueItinerary({
      plan: makeDayMealsPlan(
        "Roadside Stall Thali",
        "Suvarna Mahal",
        "1135 AD",
        "Bar Palladio",
        "Cheap meal street stall near bus stand."
      ),
      durationDays: 2,
      totalBudget: 50000,
      budgetConstrained: false,
      diningTier: "LUXURY",
    });
    expect(tierMismatch.passed).toBe(false);
    expect(tierMismatch.issues.some((i) => /conflicts with resolved LUXURY/i.test(i))).toBe(true);

    // 4. Distinct tier-appropriate venues pass
    const valid = validateAndCritiqueItinerary({
      plan: makeDayMealsPlan(
        "Signature Lunch: 1135 AD",
        "Fine Dining Dinner: Suvarna Mahal",
        "Signature Lunch: Spice Court Courtyard",
        "Fine Dining Dinner: Bar Palladio"
      ),
      durationDays: 2,
      totalBudget: 50000,
      budgetConstrained: false,
      diningTier: "LUXURY",
    });
    expect(valid.passed).toBe(true);
    expect(valid.issues).toEqual([]);
  });
});
