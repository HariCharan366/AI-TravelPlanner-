"use client";

import * as React from "react";
import { Bus, ExternalLink, Info, Plane, Sparkles, TrainFront } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, formatCurrency } from "@/lib/utils";
import type { IntercityTransportMode } from "@/lib/validation/trip";
import type {
  ExpectedTravelCalculation,
  ResolvedIntercityMode,
} from "@/lib/planner/transit-and-costs";

export function formatIntercityModeLabel(
  mode: IntercityTransportMode | ResolvedIntercityMode | string
): string {
  switch (mode) {
    case "FLIGHT":
      return "Flight";
    case "TRAIN":
      return "Train";
    case "BUS":
      return "Bus";
    case "FLIGHT_OR_LONG_RAIL":
      return "Flight / Long Rail";
    case "LOCAL_ONLY":
      return "Local Transit";
    case "AUTO":
    default:
      return "Auto (best fit)";
  }
}

function formatApproxHours(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "";
  const hours = minutes / 60;
  if (hours < 1) return `~${Math.round(minutes)}m`;
  return `~${hours.toFixed(1).replace(/\.0$/, "")}h`;
}

export interface TransportModeSelectorProps {
  value: IntercityTransportMode;
  onChange: (mode: IntercityTransportMode) => void;
  estimate: ExpectedTravelCalculation | null;
  currency: string;
  isLoading?: boolean;
  compact?: boolean;
  disabled?: boolean;
  idPrefix?: string;
}

export function TransportModeSelector({
  value,
  onChange,
  estimate,
  currency,
  isLoading = false,
  compact = false,
  disabled = false,
  idPrefix = "intercity-mode",
}: TransportModeSelectorProps) {
  const savedHours =
    estimate?.estimatedFlightSavingsMinutes && estimate.estimatedFlightSavingsMinutes >= 60
      ? Math.max(1, Math.round(estimate.estimatedFlightSavingsMinutes / 60))
      : null;

  const modes: Array<{
    mode: IntercityTransportMode;
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    available: boolean;
    primaryHint: string;
    secondaryHint: string | null;
  }> = [
    {
      mode: "AUTO",
      title: "Auto (best fit)",
      icon: Sparkles,
      available: true,
      primaryHint: estimate
        ? estimate.journeyWindow.hasIntercityTravel
          ? `${formatIntercityModeLabel(estimate.resolvedIntercityMode)} · ${formatApproxHours(estimate.journeyWindow.oneWayTravelMinutes)} door-to-door`
          : "Short regional distance"
        : "Automatic road & rail selection",
      secondaryHint: estimate?.flightAdvisoryNote
        ? "Recommends flight for long routes"
        : "Preserves standard rail/bus heuristic",
    },
    {
      mode: "TRAIN",
      title: "Train",
      icon: TrainFront,
      available: estimate ? estimate.trainEstimate.available : true,
      primaryHint: estimate
        ? estimate.trainEstimate.available
          ? `${formatApproxHours(estimate.trainEstimate.estimatedDoorToDoorMinutes)} door-to-door${
              estimate.trainEstimate.estimatedRoundTripCost !== null
                ? ` · Est. ${formatCurrency(estimate.trainEstimate.estimatedRoundTripCost, currency)}`
                : ""
            }`
          : "Not available for this route"
        : "Intercity rail estimate + buffer",
      secondaryHint: estimate?.trainEstimate.available
        ? `${estimate.trainEstimate.label} (est., not live)`
        : null,
    },
    {
      mode: "BUS",
      title: "Bus",
      icon: Bus,
      available: estimate ? estimate.busEstimate.available : true,
      primaryHint: estimate
        ? estimate.busEstimate.available
          ? `${formatApproxHours(estimate.busEstimate.estimatedDoorToDoorMinutes)} door-to-door${
              estimate.busEstimate.estimatedRoundTripCost !== null
                ? ` · Est. ${formatCurrency(estimate.busEstimate.estimatedRoundTripCost, currency)}`
                : ""
            }`
          : "Not available for this route"
        : "Highway coach estimate + buffer",
      secondaryHint: estimate?.busEstimate.available
        ? `${estimate.busEstimate.label} (est., not live)`
        : null,
    },
    {
      mode: "FLIGHT",
      title: "Flight",
      icon: Plane,
      available: estimate ? estimate.flightEstimate.available : true,
      primaryHint: estimate
        ? estimate.flightEstimate.available
          ? `${formatApproxHours(estimate.flightEstimate.doorToDoorMinutes)} door-to-door${
              estimate.flightEstimate.estimatedRoundTripCost !== null
                ? ` · Est. ${formatCurrency(estimate.flightEstimate.estimatedRoundTripCost, currency)}`
                : ""
            }`
          : "Not available for this route"
        : "Nearest airport lookup + door-to-door time",
      secondaryHint: estimate
        ? estimate.flightEstimate.available &&
          estimate.flightEstimate.originAirport &&
          estimate.flightEstimate.destinationAirport
          ? `${estimate.flightEstimate.originAirport.iata} → ${estimate.flightEstimate.destinationAirport.iata} (est., not live)`
          : estimate.flightEstimate.unavailableReason ?? null
        : "Offline fare estimate, not live",
    },
  ];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-medium text-foreground">
          How will you travel to the destination?
        </label>
        <span className="text-[11px] text-muted-foreground">
          {isLoading
            ? "Calculating offline estimates..."
            : "Door-to-door estimates only (not live prices)"}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="How will you travel to the destination?"
        className={cn(
          "grid grid-cols-1 gap-2.5",
          compact ? "sm:grid-cols-2" : "sm:grid-cols-2"
        )}
      >
        {modes.map((item) => {
          const Icon = item.icon;
          const isSelected = value === item.mode;
          const inputId = `${idPrefix}-${item.mode.toLowerCase()}`;

          return (
            <label
              key={item.mode}
              htmlFor={inputId}
              className={cn(
                "relative flex cursor-pointer items-start gap-2.5 rounded-lg border text-left transition-all",
                compact ? "p-2.5" : "p-3",
                isSelected
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "border-border bg-card hover:border-primary/40",
                !item.available && !isSelected && "opacity-75",
                disabled && "cursor-not-allowed opacity-60"
              )}
            >
              <input
                id={inputId}
                type="radio"
                name={`${idPrefix}-group`}
                value={item.mode}
                checked={isSelected}
                disabled={disabled}
                onChange={() => onChange(item.mode)}
                className="sr-only"
              />
              <span
                className={cn(
                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                  isSelected
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-muted/50 text-muted-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground">{item.title}</span>
                  {!item.available && estimate ? (
                    <Badge variant="unverified" className="px-1.5 py-0 text-[10px]">
                      Unavailable
                    </Badge>
                  ) : null}
                </div>
                <p
                  className={cn(
                    "text-[11px] leading-snug",
                    !item.available && estimate
                      ? "font-medium text-amber-800 dark:text-amber-300"
                      : "text-foreground/85"
                  )}
                >
                  {item.primaryHint}
                </p>
                {item.secondaryHint ? (
                  <p className="truncate text-[10px] text-muted-foreground" title={item.secondaryHint}>
                    {item.secondaryHint}
                  </p>
                ) : null}
              </div>
            </label>
          );
        })}
      </div>

      {savedHours !== null && value !== "FLIGHT" && estimate?.flightEstimate.available ? (
        <p className="flex items-start gap-1.5 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2 text-[11px] text-foreground/90">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            Flight could save about {savedHours} {savedHours === 1 ? "hour" : "hours"} each way (
            {estimate.flightEstimate.originAirport?.iata} →{" "}
            {estimate.flightEstimate.destinationAirport?.iata}). Offline estimate only —{" "}
            <button
              type="button"
              onClick={() => onChange("FLIGHT")}
              className="font-semibold text-primary underline underline-offset-2 hover:text-primary/80"
            >
              switch to Flight
            </button>
            .
          </span>
        </p>
      ) : null}

      {value === "FLIGHT" && estimate?.flightEstimate.available ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
          <span>{estimate.flightEstimate.note}</span>
          {estimate.flightEstimate.googleFlightsUrl ? (
            <a
              href={estimate.flightEstimate.googleFlightsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
            >
              Search live fares on Google Flights
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      ) : null}

      {estimate?.modeFallbackWarning ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          {estimate.modeFallbackWarning}
        </p>
      ) : null}
    </div>
  );
}
