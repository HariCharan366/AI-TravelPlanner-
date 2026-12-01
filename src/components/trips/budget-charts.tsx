"use client";

import { useSyncExternalStore } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BudgetSummary, DailyBudgetBreakdownItem } from "@/lib/budget/calculator";
import { formatCurrency } from "@/lib/utils";

const CATEGORY_COLORS = [
  "#0f766e",
  "#0284c7",
  "#d97706",
  "#7c3aed",
  "#059669",
  "#db2777",
  "#64748b",
];

const emptySubscribe = () => () => {};

export function BudgetCharts({
  budgetSummary,
  dailyBreakdown,
}: {
  budgetSummary: BudgetSummary;
  dailyBreakdown: DailyBudgetBreakdownItem[];
}) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const totalActive = budgetSummary.categories.reduce(
    (s, c) => s + Math.max(0, c.effectiveAmount),
    0
  );

  const pieData = budgetSummary.categories
    .filter((c) => c.effectiveAmount > 0)
    .map((c, idx) => ({
      name: c.label,
      pct: totalActive > 0 ? Math.round((c.effectiveAmount / totalActive) * 100) : 0,
      value: Math.round(c.effectiveAmount * 100) / 100,
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length]!,
    }));

  const barData = dailyBreakdown.map((d) => ({
    day: `Day ${d.dayNumber}`,
    Stay: Math.round(d.dailyAccommodationShare),
    Food: Math.round(d.dailyFoodShare),
    Transit: Math.round(d.dailyTransportShare),
    Stops: Math.round(d.scheduledActivitiesCost),
  }));

  if (!isClient) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="h-[310px] animate-pulse bg-secondary/20" />
        <Card className="h-[310px] animate-pulse bg-secondary/20" />
      </div>
    );
  }

  return (
    <div data-testid="budget-charts" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Expense Share by Category</CardTitle>
          <CardDescription>
            Visual allocation across all active budget categories ({budgetSummary.currency}).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pieData.length === 0 ? (
            <p className="py-12 text-center text-xs text-muted-foreground">
              Add non-zero expense amounts to view the category breakdown chart.
            </p>
          ) : (
            <div className="flex flex-col items-center gap-3 sm:flex-row">
              <div className="h-[210px] w-full sm:w-1/2">
                <ResponsiveContainer width="100%" height={210}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                      isAnimationActive={false}
                    >
                      {pieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) =>
                        formatCurrency(Number(val ?? 0), budgetSummary.currency)
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="w-full space-y-1.5 text-xs sm:w-1/2">
                {pieData.map((entry) => (
                  <div key={entry.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate text-muted-foreground">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: entry.color }}
                      />
                      <span className="truncate">
                        {entry.name} ({entry.pct}%)
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold text-foreground">
                      {formatCurrency(entry.value, budgetSummary.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Daily Cost Stack</CardTitle>
          <CardDescription>
            Estimated daily allocation across stay, food, transit, and scheduled activities.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {barData.length === 0 ? (
            <p className="py-12 text-center text-xs text-muted-foreground">
              Daily bar breakdown appears once itinerary days are scheduled.
            </p>
          ) : (
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height={210}>
                <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={48} />
                  <Tooltip
                    formatter={(val) =>
                      formatCurrency(Number(val ?? 0), budgetSummary.currency)
                    }
                  />
                  <Bar dataKey="Stay" stackId="a" fill="#0f766e" radius={[0, 0, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="Food" stackId="a" fill="#d97706" radius={[0, 0, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="Transit" stackId="a" fill="#0284c7" radius={[0, 0, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="Stops" stackId="a" fill="#7c3aed" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
