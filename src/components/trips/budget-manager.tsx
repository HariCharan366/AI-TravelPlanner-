"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bus,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Plane,
  Save,
  TrainFront,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  calculateBudgetSummary,
  calculateDailyBudgetBreakdown,
  type BudgetSummary,
} from "@/lib/budget/calculator";
import { buildGoogleMapsDirectionsUrl } from "@/lib/maps/links";
import { formatIntercityModeLabel } from "@/components/trips/transport-mode-selector";
import type { ExpectedTravelCalculation } from "@/lib/planner/transit-and-costs";
import type { CurrencyRatesResponse } from "@/lib/live/currency";
import { useSessionDraft } from "@/lib/draft-storage";
import { formatCurrency, cn, SUPPORTED_CURRENCIES } from "@/lib/utils";
import type { ExpenseCategory } from "@/lib/validation/trip";
import type { TripDayItem } from "@/components/trips/types";
import { BudgetCharts } from "@/components/trips/budget-charts";

export function BudgetManager({
  tripId,
  travellersCount,
  destinationName,
  originName,
  expectedTravelPlan,
  budgetSummary,
  travelStyle,
  budgetBelowStyleLow = false,
  days = [],
  onBudgetUpdated,
  onJumpToItinerary,
  onOpenEditDetails,
}: {
  tripId: string;
  travellersCount: number;
  destinationName?: string;
  originName?: string | null;
  expectedTravelPlan?: ExpectedTravelCalculation;
  budgetSummary: BudgetSummary;
  travelStyle?: string;
  budgetBelowStyleLow?: boolean;
  days?: TripDayItem[];
  onBudgetUpdated: (next: BudgetSummary) => void;
  onJumpToItinerary: () => void;
  onOpenEditDetails?: () => void;
}) {
  const budgetDraftKey = `trip:${tripId}:budget:v1`;
  const emptyBudgetDraft = useMemo(
    () => ({
      values: {} as Partial<Record<ExpenseCategory, string>>,
      notes: {} as Partial<Record<ExpenseCategory, string>>,
      displayCurrency: null as string | null,
    }),
    []
  );

  const {
    value: budgetDraft,
    updateDraft: updateBudgetDraft,
    clearDraft: clearBudgetDraft,
  } = useSessionDraft(budgetDraftKey, emptyBudgetDraft);

  const draftValues = useMemo(() => {
    const merged = {} as Record<ExpenseCategory, string>;
    for (const item of budgetSummary.categories) {
      merged[item.category] = budgetDraft.values[item.category] ?? String(item.effectiveAmount);
    }
    return merged;
  }, [budgetSummary.categories, budgetDraft.values]);

  const draftNotes = useMemo(() => {
    const merged = {} as Record<ExpenseCategory, string>;
    for (const item of budgetSummary.categories) {
      merged[item.category] = budgetDraft.notes[item.category] ?? item.notes ?? "";
    }
    return merged;
  }, [budgetSummary.categories, budgetDraft.notes]);

  const setDraftValues = (
    updater: (prev: Record<ExpenseCategory, string>) => Record<ExpenseCategory, string>
  ) =>
    updateBudgetDraft((curr) => ({
      values: updater({ ...draftValues, ...curr.values } as Record<ExpenseCategory, string>),
    }));

  const setDraftNotes = (
    updater: (prev: Record<ExpenseCategory, string>) => Record<ExpenseCategory, string>
  ) =>
    updateBudgetDraft((curr) => ({
      notes: updater({ ...draftNotes, ...curr.notes } as Record<ExpenseCategory, string>),
    }));

  const [saving, setSaving] = useState(false);
  const displayCurrency = budgetDraft.displayCurrency || budgetSummary.currency;
  const setDisplayCurrency = (nextCurrency: string) =>
    updateBudgetDraft({ displayCurrency: nextCurrency });
  const [fxData, setFxData] = useState<CurrencyRatesResponse | null>(null);
  const [fxLoading, setFxLoading] = useState(false);
  const inFlightFxBaseRef = useRef<string | null>(null);

  // Reload live FX rates automatically if a non-base display currency was restored on refresh
  useEffect(() => {
    if (
      !displayCurrency ||
      displayCurrency === budgetSummary.currency ||
      (fxData?.base === budgetSummary.currency && fxData.rates[displayCurrency]) ||
      inFlightFxBaseRef.current === budgetSummary.currency
    ) {
      return;
    }
    let cancelled = false;
    const baseCurrency = budgetSummary.currency;
    inFlightFxBaseRef.current = baseCurrency;
    fetch(`/api/live/currency?base=${encodeURIComponent(baseCurrency)}`)
      .then((res) => (res?.ok ? res.json() : null))
      .then((json: { ok?: boolean; fx?: CurrencyRatesResponse } | null) => {
        if (!cancelled && json?.ok && json.fx) {
          setFxData(json.fx);
        }
      })
      .catch(() => { })
      .finally(() => {
        if (inFlightFxBaseRef.current === baseCurrency) {
          inFlightFxBaseRef.current = null;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [displayCurrency, budgetSummary.currency, fxData]);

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

  async function handleCurrencyChange(nextCurrency: string) {
    setDisplayCurrency(nextCurrency);
    if (nextCurrency === livePreview.currency) {
      return;
    }
    if (fxData?.base === livePreview.currency && fxData.rates[nextCurrency]) {
      return;
    }
    const baseCurrency = livePreview.currency;
    if (inFlightFxBaseRef.current === baseCurrency) {
      return;
    }
    inFlightFxBaseRef.current = baseCurrency;
    setFxLoading(true);
    try {
      const res = await fetch(
        `/api/live/currency?base=${encodeURIComponent(baseCurrency)}`
      );
      if (res?.ok) {
        const json = (await res.json()) as { ok?: boolean; fx?: CurrencyRatesResponse };
        if (json.ok && json.fx) {
          setFxData(json.fx);
        }
      }
    } catch {
      // keep silent; stays in saved currency seamlessly
    } finally {
      if (inFlightFxBaseRef.current === baseCurrency) {
        inFlightFxBaseRef.current = null;
      }
      setFxLoading(false);
    }
  }

  const activeFxRate =
    displayCurrency !== livePreview.currency &&
      fxData?.base === livePreview.currency &&
      typeof fxData.rates[displayCurrency] === "number"
      ? fxData.rates[displayCurrency]
      : null;

  const formatFxConverted = (amountInBase: number): string | null => {
    if (!activeFxRate) return null;
    return formatCurrency(amountInBase * activeFxRate, displayCurrency);
  };

  const dailyBreakdown = useMemo(() => {
    if (days.length === 0) return [];
    return calculateDailyBudgetBreakdown({
      budgetSummary: livePreview,
      days,
    });
  }, [livePreview, days]);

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
      clearBudgetDraft();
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
            <CardDescription>Estimated Total Expenses</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(livePreview.estimatedTotalCost, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {livePreview.utilizationPercent}% of target budget ·{" "}
            <strong>{livePreview.budgetStatusLabel}</strong>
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
                livePreview.isOverBudget
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-300"
              )}
            >
              {livePreview.isOverBudget
                ? `+${formatCurrency(livePreview.overBudgetAmount, livePreview.currency)}`
                : formatCurrency(livePreview.remainingBudget, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {livePreview.isOverBudget ? "Above target cap (estimate)" : "Buffer remaining (estimate)"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Estimated Cost Per Traveller</CardDescription>
            <CardTitle className="text-2xl">
              {formatCurrency(livePreview.perPersonEstimatedCost, livePreview.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Split across {travellersCount} {travellersCount === 1 ? "traveller" : "travellers"}
          </CardContent>
        </Card>
      </div>

      {/* Budget Status Banner */}
      {budgetBelowStyleLow && travelStyle ? (
        <div
          data-testid="budget-adapted-note"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/45 px-4 py-3 text-xs text-foreground"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Your budget was below the typical{" "}
            <strong>
              {travelStyle === "BUDGET"
                ? "Budget"
                : travelStyle === "LUXURY"
                  ? "Luxury"
                  : "Moderate"}
            </strong>{" "}
            estimate, so the plan was adapted to fit.
          </span>
        </div>
      ) : null}

      {livePreview.isOverBudget ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100 sm:flex-row sm:items-center"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-300" />
              Estimated expenses exceed your target budget by{" "}
              {formatCurrency(livePreview.overBudgetAmount, livePreview.currency)}
            </div>
            <p className="text-sm text-amber-900 dark:text-amber-200">
              Largest cost drivers:{" "}
              {livePreview.highestCostDrivers
                .map(
                  (d) =>
                    `${d.label} (${formatCurrency(d.amount, livePreview.currency)}, ${d.sharePercent}%)`
                )
                .join(" · ")}
              . Consider adjusting accommodation, shopping, or optional activities below, or
              refreshing a day for budget-friendly public sights.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onJumpToItinerary} className="shrink-0">
            Review Days
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" />
          <span>
            Status: <strong>{livePreview.budgetStatusLabel}</strong> — current 7-category estimates sit
            within your stated budget with{" "}
            <strong>{formatCurrency(livePreview.remainingBudget, livePreview.currency)}</strong>{" "}
            estimated headroom.
          </span>
        </div>
      )}

      {/* Expected Travel Modes (Bus, Train & Local Transit at Destination) */}
      {expectedTravelPlan ? (
        <Card>
          <CardHeader className="flex flex-col justify-between gap-2 pb-3 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrainFront className="h-4 w-4 text-primary" />
                Expected Travel Options &amp; Local Transit
              </CardTitle>
              <CardDescription className="text-xs">
                {expectedTravelPlan.originLabel
                  ? `${expectedTravelPlan.originLabel} ↔ ${expectedTravelPlan.destinationLabel} (${expectedTravelPlan.distanceBasisLabel})`
                  : `Local transit options available in ${expectedTravelPlan.destinationLabel}`}
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" className="h-8 shrink-0 text-xs" asChild>
              <a
                href={buildGoogleMapsDirectionsUrl({
                  origin: originName ?? expectedTravelPlan.originLabel,
                  destination: destinationName ?? expectedTravelPlan.destinationLabel,
                })}
                target="_blank"
                rel="noopener noreferrer"
              >
                Check Route &amp; Transit in Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2 lg:grid-cols-4">
            <div
              className={cn(
                "space-y-1 rounded-lg p-3",
                expectedTravelPlan.resolvedIntercityMode === "TRAIN"
                  ? "border border-primary/40 bg-primary/5"
                  : "bg-secondary/35"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <TrainFront className="h-3.5 w-3.5 text-primary" />
                  {expectedTravelPlan.trainEstimate.label}
                </p>
                {expectedTravelPlan.resolvedIntercityMode === "TRAIN" ? (
                  <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                    Selected
                  </Badge>
                ) : null}
              </div>
              <p className="font-medium text-emerald-700 dark:text-emerald-300">
                {expectedTravelPlan.trainEstimate.rangeLabel}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {expectedTravelPlan.trainEstimate.note}
              </p>
            </div>

            <div
              className={cn(
                "space-y-1 rounded-lg p-3",
                expectedTravelPlan.resolvedIntercityMode === "BUS"
                  ? "border border-primary/40 bg-primary/5"
                  : "bg-secondary/35"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Bus className="h-3.5 w-3.5 text-primary" />
                  {expectedTravelPlan.busEstimate.label}
                </p>
                {expectedTravelPlan.resolvedIntercityMode === "BUS" ? (
                  <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                    Selected
                  </Badge>
                ) : null}
              </div>
              <p className="font-medium text-emerald-700 dark:text-emerald-300">
                {expectedTravelPlan.busEstimate.rangeLabel}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {expectedTravelPlan.busEstimate.note}
              </p>
            </div>

            <div
              className={cn(
                "space-y-1 rounded-lg p-3",
                expectedTravelPlan.resolvedIntercityMode === "FLIGHT"
                  ? "border border-primary/40 bg-primary/5"
                  : "bg-secondary/35"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Plane className="h-3.5 w-3.5 text-primary" />
                  {expectedTravelPlan.flightEstimate.label}
                </p>
                {expectedTravelPlan.resolvedIntercityMode === "FLIGHT" ? (
                  <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                    Selected
                  </Badge>
                ) : null}
              </div>
              <p className="font-medium text-emerald-700 dark:text-emerald-300">
                {expectedTravelPlan.flightEstimate.rangeLabel}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {expectedTravelPlan.flightEstimate.note}
              </p>
              {expectedTravelPlan.flightEstimate.available &&
              expectedTravelPlan.flightEstimate.googleFlightsUrl ? (
                <a
                  href={expectedTravelPlan.flightEstimate.googleFlightsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-primary hover:underline"
                >
                  Search live fares on Google Flights
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>

            <div className="space-y-1 rounded-lg bg-secondary/35 p-3">
              <p className="flex items-center gap-1.5 font-semibold text-foreground">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                At {expectedTravelPlan.destinationLabel} (~
                {formatCurrency(expectedTravelPlan.dailyLocalRateInCurrency, livePreview.currency)}
                /day est.)
              </p>
              <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                {expectedTravelPlan.existingLocalModes.slice(0, 4).map((m) => (
                  <li key={m.mode}>
                    <strong className="text-foreground">{m.mode}</strong>: {m.typicalFareInr}
                  </li>
                ))}
              </ul>
              <p className="pt-0.5 text-[11px] text-muted-foreground">
                {expectedTravelPlan.unavailableModesNote}
              </p>
            </div>

            {/* Journey Duration Window & Point-to-Point Hop Calculator */}
            <div className="space-y-2.5 rounded-lg border border-border bg-secondary/25 p-3 md:col-span-2 lg:col-span-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[10px]">
                    Mode: {formatIntercityModeLabel(expectedTravelPlan.resolvedIntercityMode)}
                  </Badge>
                  <p className="text-xs font-semibold text-foreground">
                    {expectedTravelPlan.journeyWindow.summaryLine}
                  </p>
                </div>
                {expectedTravelPlan.journeyWindow.feasibilityStatus === "NEEDS_FLIGHT_OR_MORE_DAYS" ? (
                  <Badge variant="unverified">Long Transit Notice</Badge>
                ) : (
                  <Badge variant="verified">Journey + Explore Fits Window</Badge>
                )}
              </div>

              {expectedTravelPlan.journeyWindow.feasibilityStatus === "NEEDS_FLIGHT_OR_MORE_DAYS" ? (
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                  <span>
                    Overland travel takes a large share of Day 1/Day N — you can switch{" "}
                    <strong>&ldquo;How will you travel?&rdquo;</strong> to <strong>Flight</strong>{" "}
                    (or add more days) in Edit Trip Details.
                  </span>
                  {onOpenEditDetails ? (
                    <button
                      type="button"
                      onClick={onOpenEditDetails}
                      className="font-semibold text-primary underline underline-offset-2 hover:text-primary/80"
                    >
                      Open Edit Trip Details
                    </button>
                  ) : null}
                </p>
              ) : null}

              {expectedTravelPlan.stopTransfers.length > 0 ? (
                <div className="space-y-1 border-t border-border/70 pt-2">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Point-to-Point Transport Between Preferred Places ({expectedTravelPlan.stopTransfers.length}{" "}
                    legs ={" "}
                    <strong>
                      {formatCurrency(expectedTravelPlan.totalStopTransfersCost, livePreview.currency)}
                    </strong>
                    , included in Transportation above):
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {expectedTravelPlan.stopTransfers.map((hop, idx) => (
                      <div
                        key={`${hop.dayNumber}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded bg-background/80 px-2.5 py-1 text-[11px]"
                      >
                        <span className="truncate text-muted-foreground">
                          <strong className="text-foreground">D{hop.dayNumber}:</strong>{" "}
                          {hop.fromTitle.split("(")[0]?.trim()} →{" "}
                          {hop.toTitle.split("(")[0]?.trim()} ({hop.roadKm} km · {hop.recommendedMode})
                        </span>
                        <span className="shrink-0 font-semibold text-foreground">
                          {hop.estimatedFareInCurrency > 0
                            ? formatCurrency(hop.estimatedFareInCurrency, livePreview.currency)
                            : "Free"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Visual Budget Breakdown Charts (Recharts) */}
      <BudgetCharts budgetSummary={livePreview} dailyBreakdown={dailyBreakdown} />

      {/* Editable 7-Category Table + Visual Distribution */}
      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle>7-Category Expense Breakdown (Planning Estimates Only)</CardTitle>
            <CardDescription>
              Edit any category amount below to recalculate totals live, then save to PostgreSQL.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="budget-display-currency"
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-primary" />
              View In:
            </label>
            <select
              id="budget-display-currency"
              aria-label="View budget in currency"
              value={displayCurrency}
              onChange={(e) => void handleCurrencyChange(e.target.value)}
              disabled={fxLoading}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            <Badge variant="outline">Saved: {livePreview.currency}</Badge>
          </div>
        </CardHeader>

        {activeFxRate && fxData ? (
          <div
            data-testid="live-currency-banner"
            className="mx-6 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3.5 py-2 text-xs text-foreground"
          >
            <span>
              Converted View ({displayCurrency}): Total Budget{" "}
              <strong>{formatFxConverted(livePreview.totalBudget)}</strong> · Est. Spend{" "}
              <strong>{formatFxConverted(livePreview.estimatedTotalCost)}</strong> (1{" "}
              {livePreview.currency} = {activeFxRate.toFixed(4)} {displayCurrency})
            </span>
            <span className="text-[11px] text-muted-foreground">{fxData.attribution}</span>
          </div>
        ) : null}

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
                          <Badge variant="outline">Est. Baseline</Badge>
                        )}
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.min(100, share)}%` }}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {share}% of estimated total
                        {formatFxConverted(cat.effectiveAmount) ? (
                          <span className="ml-1.5 font-medium text-primary">
                            · ≈ {formatFxConverted(cat.effectiveAmount)}
                          </span>
                        ) : null}
                      </p>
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

      {/* Daily Budget Breakdown */}
      {dailyBreakdown.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarDays className="h-4 w-4 text-primary" />
              Estimated Daily Budget Breakdown
            </CardTitle>
            <CardDescription>
              Indicative per-day allocation combining lodging/transport/meals with scheduled stops.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Day</th>
                  <th className="py-2 pr-3 font-semibold">Accommodation (Share)</th>
                  <th className="py-2 pr-3 font-semibold">Food (Share)</th>
                  <th className="py-2 pr-3 font-semibold">Transport (Share)</th>
                  <th className="py-2 pr-3 font-semibold">Scheduled Stops</th>
                  <th className="py-2 text-right font-semibold">Est. Day Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {dailyBreakdown.map((item) => (
                  <tr key={item.dayNumber}>
                    <td className="py-2.5 pr-3 font-medium text-foreground">
                      Day {item.dayNumber} ({item.date})
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {formatCurrency(item.dailyAccommodationShare, livePreview.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {formatCurrency(item.dailyFoodShare, livePreview.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {formatCurrency(item.dailyTransportShare, livePreview.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">
                      {formatCurrency(item.scheduledActivitiesCost, livePreview.currency)}
                    </td>
                    <td className="py-2.5 text-right font-semibold text-foreground">
                      {formatCurrency(item.estimatedDayTotal, livePreview.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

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
