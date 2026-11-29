import type { ExpenseCategory } from "@/lib/validation/trip";

export interface ExpenseLineItem {
  category: ExpenseCategory;
  label: string;
  estimatedAmount: number;
  userEditedAmount: number | null;
  effectiveAmount: number;
  isUserOverride: boolean;
  notes: string | null;
}

export type BudgetStatusCode = "WITHIN_BUDGET" | "NEAR_LIMIT" | "OVER_BUDGET";

export interface BudgetSummary {
  totalBudget: number;
  estimatedTotalCost: number;
  remainingBudget: number;
  overBudgetAmount: number;
  isOverBudget: boolean;
  budgetStatus: BudgetStatusCode;
  budgetStatusLabel: string;
  perPersonEstimatedCost: number;
  utilizationPercent: number;
  currency: string;
  categories: ExpenseLineItem[];
  highestCostDrivers: Array<{
    category: ExpenseCategory;
    label: string;
    amount: number;
    sharePercent: number;
  }>;
  excludedExpenses: string[];
  disclaimer: string;
}

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ACCOMMODATION: "Accommodation",
  LOCAL_TRANSPORT: "Transportation",
  FOOD: "Food",
  ATTRACTIONS: "Attractions",
  ACTIVITIES: "Activities",
  SHOPPING: "Shopping",
  MISCELLANEOUS: "Miscellaneous",
};

export const EXPENSE_CATEGORY_ORDER: ExpenseCategory[] = [
  "ACCOMMODATION",
  "LOCAL_TRANSPORT",
  "FOOD",
  "ATTRACTIONS",
  "ACTIVITIES",
  "SHOPPING",
  "MISCELLANEOUS",
];

// Approximate static currency conversion rates relative to 1 INR (for planning estimates only).
const APPROX_INR_PER_UNIT: Record<string, number> = {
  INR: 1,
  USD: 84,
  EUR: 90,
  GBP: 106,
  JPY: 0.56,
  CAD: 61,
  AUD: 55,
  SGD: 63,
  CHF: 96,
  AED: 23,
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Converts a baseline INR estimate into the user's selected display currency
 * using approximate static planning rates (explicitly marked as non-live).
 */
export function convertFromInrEstimate(amountInr: number, targetCurrency: string): number {
  const upper = targetCurrency.toUpperCase();
  const unitRateInr = APPROX_INR_PER_UNIT[upper] ?? 1;
  const converted = amountInr / unitRateInr;
  if (upper === "JPY" || upper === "INR") {
    return Math.round(converted / 10) * 10;
  }
  return roundMoney(converted);
}

export function convertToInrEstimate(amount: number, sourceCurrency: string): number {
  const upper = sourceCurrency.toUpperCase();
  const unitRateInr = APPROX_INR_PER_UNIT[upper] ?? 1;
  return roundMoney(amount * unitRateInr);
}

export interface RawExpenseInput {
  category: ExpenseCategory;
  estimatedAmount: number;
  userEditedAmount?: number | null;
  isUserOverride?: boolean;
  notes?: string | null;
}

export function calculateBudgetSummary(params: {
  totalBudget: number;
  travellersCount: number;
  currency: string;
  expenses: RawExpenseInput[];
  excludedExpenses?: string[];
}): BudgetSummary {
  const safeBudget = Math.max(0, roundMoney(params.totalBudget));
  const safeTravellers = Math.max(1, Math.floor(params.travellersCount));

  const mapByCategory = new Map<ExpenseCategory, RawExpenseInput>();
  for (const item of params.expenses) {
    mapByCategory.set(item.category, item);
  }

  const categories: ExpenseLineItem[] = EXPENSE_CATEGORY_ORDER.map((cat) => {
    const row = mapByCategory.get(cat);
    const est = Math.max(0, roundMoney(row?.estimatedAmount ?? 0));
    const edited =
      row?.userEditedAmount !== undefined && row?.userEditedAmount !== null
        ? Math.max(0, roundMoney(row.userEditedAmount))
        : null;
    const isOverride = Boolean(row?.isUserOverride && edited !== null);
    const effective = isOverride && edited !== null ? edited : est;
    return {
      category: cat,
      label: EXPENSE_CATEGORY_LABELS[cat],
      estimatedAmount: est,
      userEditedAmount: edited,
      effectiveAmount: effective,
      isUserOverride: isOverride,
      notes: row?.notes ?? null,
    };
  });

  const estimatedTotalCost = roundMoney(
    categories.reduce((acc, item) => acc + item.effectiveAmount, 0)
  );
  const remainingBudget = roundMoney(safeBudget - estimatedTotalCost);
  const isOverBudget = estimatedTotalCost > safeBudget;
  const overBudgetAmount = isOverBudget ? roundMoney(estimatedTotalCost - safeBudget) : 0;
  const perPersonEstimatedCost = roundMoney(estimatedTotalCost / safeTravellers);
  const utilizationPercent =
    safeBudget > 0 ? Math.round((estimatedTotalCost / safeBudget) * 1000) / 10 : 0;

  let budgetStatus: BudgetStatusCode = "WITHIN_BUDGET";
  let budgetStatusLabel = "Within Budget (Est.)";
  if (isOverBudget) {
    budgetStatus = "OVER_BUDGET";
    budgetStatusLabel = "Over Budget (Est.)";
  } else if (utilizationPercent >= 90) {
    budgetStatus = "NEAR_LIMIT";
    budgetStatusLabel = "Close to Budget Cap";
  }

  const highestCostDrivers = [...categories]
    .filter((c) => c.effectiveAmount > 0)
    .sort((a, b) => b.effectiveAmount - a.effectiveAmount)
    .slice(0, 3)
    .map((c) => ({
      category: c.category,
      label: c.label,
      amount: c.effectiveAmount,
      sharePercent:
        estimatedTotalCost > 0
          ? Math.round((c.effectiveAmount / estimatedTotalCost) * 1000) / 10
          : 0,
    }));

  return {
    totalBudget: safeBudget,
    estimatedTotalCost,
    remainingBudget,
    overBudgetAmount,
    isOverBudget,
    budgetStatus,
    budgetStatusLabel,
    perPersonEstimatedCost,
    utilizationPercent,
    currency: params.currency.toUpperCase(),
    categories,
    highestCostDrivers,
    excludedExpenses: params.excludedExpenses ?? [
      "Long-distance flights or intercity rail/bus tickets to reach the destination",
      "Visa fees, travel insurance, and personal emergency expenses",
      "Live hotel rates, seasonal surge pricing, and real-time exchange fee spreads",
    ],
    disclaimer:
      "All generated amounts are approximate planning estimates—never guaranteed live prices. Confirm hotel rates, entry tickets, and transport fares directly with providers before booking.",
  };
}

export interface DailyBudgetBreakdownItem {
  dayNumber: number;
  date: string;
  dayTitle: string;
  dailyAccommodationShare: number;
  dailyFoodShare: number;
  dailyTransportShare: number;
  scheduledActivitiesCost: number;
  dailyShoppingMiscShare: number;
  estimatedDayTotal: number;
}

export function calculateDailyBudgetBreakdown(params: {
  budgetSummary: BudgetSummary;
  days: Array<{
    dayNumber: number;
    date: string;
    title: string;
    activities: Array<{ estimatedCost: number; category?: string }>;
  }>;
}): DailyBudgetBreakdownItem[] {
  const numDays = Math.max(1, params.days.length);
  const byCat = new Map(params.budgetSummary.categories.map((c) => [c.category, c.effectiveAmount]));

  const accomPerDay = roundMoney((byCat.get("ACCOMMODATION") ?? 0) / numDays);
  const foodPerDay = roundMoney((byCat.get("FOOD") ?? 0) / numDays);
  const transportPerDay = roundMoney((byCat.get("LOCAL_TRANSPORT") ?? 0) / numDays);
  const attractionsAndActBudgetPerDay = roundMoney(
    ((byCat.get("ATTRACTIONS") ?? 0) + (byCat.get("ACTIVITIES") ?? 0)) / numDays
  );
  const extraPerDay = roundMoney(
    ((byCat.get("SHOPPING") ?? 0) + (byCat.get("MISCELLANEOUS") ?? 0)) / numDays
  );

  return params.days.map((day) => {
    // Avoid double-counting RESTAURANT stops alongside dailyFoodShare when category is present
    const sightActs = day.activities.filter((act) => act.category !== "RESTAURANT");
    const scheduledSightSum = roundMoney(
      sightActs.reduce((sum, act) => sum + Math.max(0, Number(act.estimatedCost) || 0), 0)
    );
    const daySightEstimate =
      scheduledSightSum > 0 ? scheduledSightSum : attractionsAndActBudgetPerDay;
    const total = roundMoney(
      accomPerDay + foodPerDay + transportPerDay + extraPerDay + daySightEstimate
    );

    return {
      dayNumber: day.dayNumber,
      date: day.date,
      dayTitle: day.title,
      dailyAccommodationShare: accomPerDay,
      dailyFoodShare: foodPerDay,
      dailyTransportShare: transportPerDay,
      scheduledActivitiesCost: daySightEstimate,
      dailyShoppingMiscShare: extraPerDay,
      estimatedDayTotal: total,
    };
  });
}
