"use client";

import { useMemo } from "react";
import {
  Compass,
  ExternalLink,
  Info,
  MapPin,
  Navigation,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
} from "@/lib/maps/links";
import { cn } from "@/lib/utils";
import type { ActivitySourceType } from "@/lib/validation/trip";

export interface NavigationStopItem {
  id: string;
  dayNumber: number;
  title: string;
  category: string;
  startTime: string;
  endTime: string;
  sourceType: ActivitySourceType;
  isVerifiedPlace: boolean;
}

interface TripNavigationPanelProps {
  destinationName: string;
  originName?: string | null;
  stops: NavigationStopItem[];
  selectedDayNumber: number | "ALL";
  onSelectDayNumber: (day: number | "ALL") => void;
  selectedActivityId: string | null;
  onSelectActivity: (activityId: string) => void;
  dayNumbers: number[];
}

export function TripNavigationPanel({
  destinationName,
  originName,
  stops,
  selectedDayNumber,
  onSelectDayNumber,
  selectedActivityId,
  onSelectActivity,
  dayNumbers,
}: TripNavigationPanelProps) {
  const filteredStops = useMemo(() => {
    if (selectedDayNumber === "ALL") return stops;
    return stops.filter((s) => s.dayNumber === selectedDayNumber);
  }, [stops, selectedDayNumber]);

  const destinationMapHref = buildGoogleMapsSearchUrl(destinationName);
  const destinationDirectionsHref = buildGoogleMapsDirectionsUrl({
    origin: originName,
    destination: destinationName,
  });

  return (
    <div className="space-y-4">
      {/* Free Google Maps Destination Quick Actions */}
      <div className="space-y-3 rounded-xl border border-border bg-secondary/40 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Compass className="h-4 w-4 text-primary" />
              {destinationName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Free standard Google Maps links — no API keys or billing required.
            </p>
          </div>
          <Badge variant="verified">Free Links</Badge>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild>
            <a href={destinationMapHref} target="_blank" rel="noopener noreferrer">
              <MapPin className="h-3.5 w-3.5" />
              Open Destination in Google Maps
              <ExternalLink className="h-3 w-3" />
            </a>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a href={destinationDirectionsHref} target="_blank" rel="noopener noreferrer">
              <Navigation className="h-3.5 w-3.5" />
              {originName ? `Directions from ${originName}` : "Open Route Directions"}
              <ExternalLink className="h-3 w-3" />
            </a>
          </Button>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            Live traffic, real-time transit arrivals, and exact travel times open externally in
            Google Maps rather than being fabricated here.
          </span>
        </p>
      </div>

      {/* Day Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelectDayNumber("ALL")}
          className={cn(
            "cursor-pointer rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
            selectedDayNumber === "ALL"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-secondary"
          )}
        >
          All Days
        </button>
        {dayNumbers.map((dayNum) => (
          <button
            key={dayNum}
            type="button"
            onClick={() => onSelectDayNumber(dayNum)}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
              selectedDayNumber === dayNum
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary"
            )}
          >
            Day {dayNum}
          </button>
        ))}
      </div>

      {/* Ordered Stops List with Search & Directions */}
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {filteredStops.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            No locations scheduled for this selection.
          </p>
        ) : (
          filteredStops.map((stop, idx) => {
            const previousStop = idx > 0 ? filteredStops[idx - 1] : null;
            const searchQuery = `${stop.title.replace(/^(Midday Lunch|Evening Dinner):\s*/i, "")} ${destinationName}`;
            const searchHref = buildGoogleMapsSearchUrl(searchQuery);
            const directionsHref = buildGoogleMapsDirectionsUrl({
              origin: previousStop
                ? `${previousStop.title} ${destinationName}`
                : originName || destinationName,
              destination: searchQuery,
            });

            return (
              <div
                key={stop.id}
                className={cn(
                  "flex flex-col justify-between gap-3 p-3.5 transition-colors",
                  selectedActivityId === stop.id ? "bg-accent/40" : ""
                )}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectActivity(stop.id)}
                      className="cursor-pointer text-left text-sm font-semibold text-foreground hover:text-primary"
                    >
                      {stop.title}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-7 text-xs text-muted-foreground">
                    <Badge variant="outline">Day {stop.dayNumber}</Badge>
                    <span>
                      {stop.startTime}–{stop.endTime}
                    </span>
                    <Badge variant={stop.isVerifiedPlace ? "verified" : "unverified"}>
                      {stop.sourceType === "USER_CUSTOM"
                        ? "Custom Stop"
                        : stop.isVerifiedPlace
                          ? "Curated Guide"
                          : "Verify Venue"}
                    </Badge>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pl-7">
                  <Button size="sm" variant="outline" asChild>
                    <a href={searchHref} target="_blank" rel="noopener noreferrer">
                      <Search className="h-3.5 w-3.5" />
                      Search in Maps
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <a href={directionsHref} target="_blank" rel="noopener noreferrer">
                      <Navigation className="h-3.5 w-3.5" />
                      Directions
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
