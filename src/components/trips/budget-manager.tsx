"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { calculateBudgetSummary, type BudgetSummary } from "@/lib/budget/calculator";
import { formatCurrency, cn } from "@/lib/utils";
import type { ExpenseCategory } from "@/lib/validation/trip";

export function BudgetManager({
  tripId,
  travellersCount,
  budgetSummary,
  onBudgetUpdated,
  onJumpToItinerary,
}: {
  tripId: string;
  travellersCount: number;
  budgetSummary: BudgetSummary;
  onBudgetUpdated: (next: BudgetSummary) => void;
  onJumpToItinerary: () => void;
}) {
  const [draftValues, setDraftValues] = useState<Record<ExpenseCategory, string>>(() => {
    const init = {} as Record<ExpenseCategory, string>;
    for (const item of budgetSummary.categories) {
      init[item.category] = String(item.effectiveAmount);
    }
    return init;
  });

  const [draftNotes, setDraftNotes] = useState<Record<ExpenseCategory, string>>(() => {
    const init = {} as Record<ExpenseCategory, string>;
    for (const item of budgetSummary.categories) {
      init[item.category] = item.notes ?? "";
    }
    return init;
  });

  const [saving, setSaving] = useState(false);

  // Instant client recalculation preview as the user edits category numbers
  const livePreview = useMemo(() => {
    return calculateBudgetSummary({
      totalBudget: budgetSummary.totalBudget,
      travellersCount,
      currency: budgetSummary.currency,
      excludedExpenses: budgetSummary.excludedExpenses,
      expenses: budgetSummary.categories.map((cat) => {
        const parsed = Number(draftValues[cat.category]);
        const amount = Number.isFinite(parsed) && parsed >= 0 ? parsed : cat.effectiveAmount;
        return {
          category: cat.category,
          estimatedAmount: cat.estimatedAmount,
          userEditedAmount: amount,
          isUserOverride: true,
          notes: draftNotes[cat.category] ?? cat.notes,
        };
      }),
    });
  }, [budgetSummary, travellersCount, draftValues, draftNotes]);

  const hasUnsavedChanges = budgetSummary.categories.some((cat) => {
    const val = Number(draftValues[cat.category]);
    const note = draftNotes[cat.category] ?? "";
    return (
      (Number.isFinite(val) && Math.abs(val - cat.effectiveAmount) > 0.009) ||
      note !== (cat.notes ?? "")
    );
  });

  async function handleSaveExpenses(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = budgetSummary.categories.map((cat) => {
        const num = Number(draftValues[cat.category]);
        return {
          category: cat.category,
          userEditedAmount: Number.isFinite(num) && num >= 0 ? num : 0,
          notes: draftNotes[cat.category] || null,
        };
      });

      const res = await fetch(`/api/trips/${tripId}/expenses`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expenses: payload }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        budgetSummary?: BudgetSummary;
        error?: string;
      };
      if (!res.ok || !json.budgetSummary) {
        toast.error(json.error ?? "Failed to save updated expense estimates.");
        return;
      }
      onBudgetUpdated(json.budgetSummary);
      toast.success("Expense estimates saved and totals recalculated.");
    } catch {
      toast.error("Network error while saving expense estimates.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Your Total Budget</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(livePreview.totalBudget, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Target cap in {livePreview.currency}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Estimated Total Cost</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(livePreview.estimatedTotalCost, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {livePreview.utilizationPercent}% of planned budget (estimate)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              {livePreview.isOverBudget ? "Estimated Overrun" : "Remaining Estimated Budget"}
            </CardDescription>
            <CardTitle
              className={cn(
                "text-2xl",
                livePreview.isOverBudget ? "text-amber-700" : "text-emerald-700"
              )}
            >
              {livePreview.isOverBudget
                ? `+${formatCurrency(livePreview.overBudgetAmount, livePreview.currency)}`
                : formatCurrency(livePreview.remainingBudget, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {livePreview.isOverBudget ? "Above user budget" : "Buffer remaining"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Estimated Per-Person Cost</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(livePreview.perPersonEstimatedCost, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Split across {travellersCount} {travellersCount === 1 ? "traveller" : "travellers"}
          </CardContent>
        </Card>
      </div>

      {/* Over-Budget Warning or Under-Budget Guidance */}
      {livePreview.isOverBudget ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950 sm:flex-row sm:items-center"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-5 w-5 text-amber-700" />
              Estimated expenses exceed your target budget by{" "}
              {formatCurrency(livePreview.overBudgetAmount, livePreview.currency)}
            </div>
            <p className="text-sm text-amber-900">
              Largest cost drivers:{" "}
              {livePreview.highestCostDrivers
                .map((d) => `${d.label} (${formatCurrency(d.amount, livePreview.currency)}, ${d.sharePercent}%)`)
                .join(" · ")}
              . Consider adjusting accommodation or dining estimates, or regenerating a day with a
              lower-cost focus.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onJumpToItinerary} className="shrink-0">
            Review Days
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
          <span>
            Current category estimates sit within your stated budget with{" "}
            <strong>{formatCurrency(livePreview.remainingBudget, livePreview.currency)}</strong>{" "}
            estimated headroom.
          </span>
        </div>
      )}

      {/* Editable Category Table + Visual Distribution */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Category Expense Breakdown (Estimates)</CardTitle>
            <CardDescription>
              Edit any category estimate below to immediately preview updated totals, then save to
              PostgreSQL.
            </CardDescription>
          </div>
          <Badge variant="outline">Currency: {livePreview.currency}</Badge>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSaveExpenses} className="space-y-5">
            <div className="space-y-4">
              {livePreview.categories.map((cat) => {
                const share =
                  livePreview.estimatedTotalCost > 0
                    ? Math.round((cat.effectiveAmount / livePreview.estimatedTotalCost) * 100)
                    : 0;
                return (
                  <div
                    key={cat.category}
                    className="grid grid-cols-1 items-center gap-3 rounded-xl border border-border bg-background/60 p-4 md:grid-cols-12"
                  >
                    <div className="space-y-1.5 md:col-span-4">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{cat.label}</span>
                        {cat.isUserOverride ? (
                          <Badge variant="secondary">User Adjusted</Badge>
                        ) : (
                          <Badge variant="outline">AI Estimate</Badge>
                        )}
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.min(100, share)}%` }}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">{share}% of estimated total</p>
                    </div>

                    <div className="space-y-1 md:col-span-3">
                      <label
                        htmlFor={`exp-amount-${cat.category}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Estimated Amount ({livePreview.currency})
                      </label>
                      <Input
                        id={`exp-amount-${cat.category}`}
                        type="number"
                        min={0}
                        step="any"
                        value={draftValues[cat.category] ?? "0"}
                        onChange={(e) =>
                          setDraftValues((prev) => ({
                            ...prev,
                            [cat.category]: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div className="space-y-1 md:col-span-5">
                      <label
                        htmlFor={`exp-notes-${cat.category}`}
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Estimate Basis / Notes
                      </label>
                      <Input
                        id={`exp-notes-${cat.category}`}
                        type="text"
                        value={draftNotes[cat.category] ?? ""}
                        onChange={(e) =>
                          setDraftNotes((prev) => ({
                            ...prev,
                            [cat.category]: e.target.value,
                          }))
                        }
                        placeholder="Add basis or booking notes..."
                        maxLength={300}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                {hasUnsavedChanges
                  ? "You have unsaved budget changes."
                  : "All budget estimates are saved."}
              </p>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving Budget...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Save Budget Estimates
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Transparency & Exclusions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Info className="h-4 w-4 text-primary" />
            Estimate Transparency &amp; Excluded Expenses
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>{livePreview.disclaimer}</p>
          <div>
            <p className="font-medium text-foreground">Typically excluded from local trip estimates:</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs">
              {livePreview.excludedExpenses.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
