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

export interface BudgetSummary {
  totalBudget: number;
  estimatedTotalCost: number;
  remainingBudget: number;
  overBudgetAmount: number;
  isOverBudget: boolean;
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
  FOOD: "Food & Dining",
  LOCAL_TRANSPORT: "Local Transportation",
  ACTIVITIES: "Attractions & Activities",
  SHOPPING: "Shopping",
  MISCELLANEOUS: "Miscellaneous",
};

const CATEGORY_ORDER: ExpenseCategory[] = [
  "ACCOMMODATION",
  "FOOD",
  "LOCAL_TRANSPORT",
  "ACTIVITIES",
  "SHOPPING",
  "MISCELLANEOUS",
];

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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

  const categories: ExpenseLineItem[] = CATEGORY_ORDER.map((cat) => {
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
    perPersonEstimatedCost,
    utilizationPercent,
    currency: params.currency.toUpperCase(),
    categories,
    highestCostDrivers,
    excludedExpenses: params.excludedExpenses ?? [
      "Long-distance flights or intercity rail to the destination",
      "Visa fees, travel insurance, and personal medical expenses",
      "Real-time surge pricing or seasonal hotel rate fluctuations",
    ],
    disclaimer:
      "All generated amounts are planning estimates rather than guaranteed live prices. Confirm current fares, menus, and ticket fees directly with providers before booking.",
  };
}
