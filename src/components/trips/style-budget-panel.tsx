"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Sparkles,
  TrendingDown,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  BudgetEstimateStatus,
  BudgetFixApplyAction,
  BudgetFixSuggestion,
  EstimateConfidence,
  StyleBudgetEstimate,
} from "@/lib/budget/style-estimates";
import { cn, formatCurrency } from "@/lib/utils";
import type { TravelStyle } from "@/lib/validation/trip";

export interface StyleBudgetEstimateResponse {
  destinationId: string | null;
  destinationName: string;
  confidence: EstimateConfidence;
  currency: string;
  durationDays: number;
  travellersCount: number;
  hasOrigin: boolean;
  originName: string | null;
  estimates: Record<TravelStyle, StyleBudgetEstimate>;
  selectedStyle: TravelStyle | null;
  enteredBudget: number | null;
  status: BudgetEstimateStatus | null;
  suggestions: BudgetFixSuggestion[];
}

const STYLE_LABELS: Record<TravelStyle, string> = {
  BUDGET: "Budget",
  MODERATE: "Moderate",
  LUXURY: "Luxury",
};

const STYLES_ORDERED: TravelStyle[] = ["BUDGET", "MODERATE", "LUXURY"];

function computeSplitPercentages(est: StyleBudgetEstimate) {
  const total = Math.max(1, est.estimatedTotal);
  const stay = Math.round((est.breakdown.stay / total) * 100);
  const food = Math.round((est.breakdown.food / total) * 100);
  const transport = Math.round(
    ((est.breakdown.localTransport + est.breakdown.intercityTransport) / total) * 100
  );
  const sights = Math.round(
    ((est.breakdown.attractions + est.breakdown.activities) / total) * 100
  );
  const other = Math.max(0, 100 - stay - food - transport - sights);
  return { stay, food, transport, sights, other };
}

export interface StyleBudgetPanelProps {
  data: StyleBudgetEstimateResponse | null;
  isLoading: boolean;
  error?: string | null;
  selectedStyle: TravelStyle | null;
  enteredBudget: number | null;
  onSelectStyle?: (style: TravelStyle) => void;
  onApplySuggestion: (action: BudgetFixApplyAction) => void;
  collapsible?: boolean;
}

export function StyleBudgetPanel({
  data,
  isLoading,
  error = null,
  selectedStyle,
  enteredBudget,
  onSelectStyle,
  onApplySuggestion,
  collapsible = false,
}: StyleBudgetPanelProps) {
  const [mobileExpanded, setMobileExpanded] = React.useState(true);
  const [dismissedKey, setDismissedKey] = React.useState<string | null>(null);

  const activeDismissKey = data
    ? `${data.destinationName}|${data.durationDays}|${data.travellersCount}|${selectedStyle ?? "none"}|${enteredBudget ?? 0}|${data.currency}`
    : null;
  const suggestionsDismissed =
    Boolean(activeDismissKey) && dismissedKey === activeDismissKey;

  const showSuggestions =
    Boolean(data && data.suggestions.length > 0) && !suggestionsDismissed;

  const statusMeta = React.useMemo(() => {
    if (!data?.status || !selectedStyle) return null;
    if (data.status === "FITS_COMFORTABLY") {
      return {
        label: `Fits your ${STYLE_LABELS[selectedStyle]} estimate comfortably`,
        className:
          "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200",
      };
    }
    if (data.status === "TIGHT") {
      return {
        label: `Close fit for ${STYLE_LABELS[selectedStyle]} (within lower range)`,
        className:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200",
      };
    }
    return {
      label: `Below typical ${STYLE_LABELS[selectedStyle]} range`,
      className:
        "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100",
    };
  }, [data?.status, selectedStyle]);

  return (
    <Card aria-live="polite" data-testid="style-budget-panel">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-1.5 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                Estimated budget by travel style
              </CardTitle>
              {data ? (
                data.confidence === "GENERAL" ? (
                  <Badge variant="unverified" className="text-[10px]">
                    General estimate
                  </Badge>
                ) : (
                  <Badge variant="verified" className="text-[10px]">
                    Curated baseline
                  </Badge>
                )
              ) : null}
            </div>
            <CardDescription className="text-xs">
              {data
                ? `${data.destinationName} · ${data.durationDays} ${
                    data.durationDays === 1 ? "day" : "days"
                  } · ${data.travellersCount} ${
                    data.travellersCount === 1 ? "traveller" : "travellers"
                  } · ${data.estimates.MODERATE.rooms} ${
                    data.estimates.MODERATE.rooms === 1 ? "room" : "rooms"
                  }${
                    data.hasOrigin && data.originName
                      ? ` · Incl. round-trip from ${data.originName}`
                      : ""
                  }`
                : "Updating cost ranges from destination baselines..."}
            </CardDescription>
          </div>
          {collapsible ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 px-2"
              aria-expanded={mobileExpanded}
              aria-label={mobileExpanded ? "Collapse budget estimates" : "Expand budget estimates"}
              onClick={() => setMobileExpanded((prev) => !prev)}
            >
              {mobileExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </Button>
          ) : null}
        </div>
      </CardHeader>

      {!collapsible || mobileExpanded ? (
        <CardContent className="space-y-3.5 text-xs">
          {isLoading && !data ? (
            <div
              className="space-y-2.5"
              role="status"
              aria-label="Calculating budget estimates"
              data-testid="style-budget-skeletons"
            >
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="animate-pulse space-y-2 rounded-lg border border-border bg-muted/40 p-3"
                >
                  <div className="flex justify-between">
                    <div className="h-3.5 w-20 rounded bg-muted" />
                    <div className="h-3.5 w-28 rounded bg-muted" />
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted" />
                </div>
              ))}
            </div>
          ) : null}

          {error && !data ? (
            <p className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
              {error}
            </p>
          ) : null}

          {data ? (
            <div className={cn("space-y-2.5 transition-opacity", isLoading && "opacity-75")}>
              {statusMeta ? (
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-medium",
                    statusMeta.className
                  )}
                >
                  <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                  <span>{statusMeta.label}</span>
                </div>
              ) : null}

              <div className="space-y-2">
                {STYLES_ORDERED.map((style) => {
                  const est = data.estimates[style];
                  const isSelected = selectedStyle === style;
                  const split = computeSplitPercentages(est);
                  return (
                    <div
                      key={style}
                      role={onSelectStyle ? "button" : undefined}
                      tabIndex={onSelectStyle ? 0 : undefined}
                      aria-label={
                        onSelectStyle ? `Select ${STYLE_LABELS[style]} style estimate` : undefined
                      }
                      aria-pressed={onSelectStyle ? isSelected : undefined}
                      onClick={() => onSelectStyle?.(style)}
                      onKeyDown={(e) => {
                        if (onSelectStyle && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onSelectStyle(style);
                        }
                      }}
                      data-testid={`style-estimate-card-${style.toLowerCase()}`}
                      className={cn(
                        "rounded-lg border p-3 transition-all",
                        onSelectStyle && "cursor-pointer hover:border-primary/40",
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border bg-background/70"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {STYLE_LABELS[style]}
                          </span>
                          {isSelected ? (
                            <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                              Selected
                            </Badge>
                          ) : null}
                        </div>
                        <span className="font-semibold text-foreground">
                          {formatCurrency(est.lowTotal, data.currency)} –{" "}
                          {formatCurrency(est.highTotal, data.currency)}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                        <span>~{formatCurrency(est.perPersonPerDay, data.currency)}/person/day</span>
                        {est.hasIntercityTransport && est.breakdown.intercityTransport > 0 ? (
                          <span>
                            Intercity: {formatCurrency(est.breakdown.intercityTransport, data.currency)}
                          </span>
                        ) : (
                          <span>Local stay &amp; daily spend</span>
                        )}
                      </div>

                      {/* Proportional category split bar */}
                      <div
                        className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
                        aria-hidden="true"
                      >
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${split.stay}%` }}
                          title={`Stay ${split.stay}%`}
                        />
                        <div
                          className="bg-amber-500"
                          style={{ width: `${split.food}%` }}
                          title={`Food ${split.food}%`}
                        />
                        <div
                          className="bg-sky-500"
                          style={{ width: `${split.transport}%` }}
                          title={`Transport ${split.transport}%`}
                        />
                        <div
                          className="bg-violet-500"
                          style={{ width: `${split.sights}%` }}
                          title={`Sights & Activities ${split.sights}%`}
                        />
                        <div
                          className="bg-slate-400"
                          style={{ width: `${split.other}%` }}
                          title={`Shopping & Misc ${split.other}%`}
                        />
                      </div>

                      <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
                        <span>Stay {formatCurrency(est.breakdown.stay, data.currency)}</span>
                        <span>Food {formatCurrency(est.breakdown.food, data.currency)}</span>
                        <span>
                          Transport{" "}
                          {formatCurrency(
                            est.breakdown.localTransport + est.breakdown.intercityTransport,
                            data.currency
                          )}
                        </span>
                        <span>
                          Sights &amp; Other{" "}
                          {formatCurrency(
                            est.breakdown.attractions +
                              est.breakdown.activities +
                              est.breakdown.shopping +
                              est.breakdown.misc,
                            data.currency
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {showSuggestions ? (
                <div
                  role="region"
                  aria-label="Budget suggestions"
                  data-testid="budget-suggestions-card"
                  className="space-y-2.5 rounded-lg border border-amber-300 bg-amber-50/75 p-3 dark:border-amber-800 dark:bg-amber-950/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-950 dark:text-amber-100">
                      <Lightbulb className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                      Budget suggestions
                    </p>
                    <button
                      type="button"
                      onClick={() => activeDismissKey && setDismissedKey(activeDismissKey)}
                      aria-label="Dismiss budget suggestions"
                      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-amber-900 hover:bg-amber-200/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                    >
                      <X className="h-3 w-3" />
                      Dismiss
                    </button>
                  </div>

                  <div className="space-y-2">
                    {data.suggestions.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-md border border-amber-200/80 bg-background/90 p-2.5 dark:border-amber-800/70"
                      >
                        <p className="font-semibold text-foreground">{item.title}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                          {item.explanation}
                        </p>
                        {item.applyAction ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2 h-7 px-2.5 text-[11px]"
                            onClick={() => onApplySuggestion(item.applyAction!)}
                          >
                            {item.applyAction.label}
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Estimates are based on built-in destination cost data for your group size and trip
                length. They are not live prices. You choose your final budget.
              </p>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
