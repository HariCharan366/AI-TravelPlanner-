"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { Compass, ExternalLink, MapPin, Navigation, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
} from "@/lib/maps/links";
import { cn } from "@/lib/utils";
import type { ActivitySourceType } from "@/lib/validation/trip";

const DynamicLeafletRouteMap = dynamic(
  () => import("@/components/trips/leaflet-map").then((m) => m.LeafletRouteMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[240px] w-full animate-pulse rounded-xl border border-border bg-secondary/40" />
    ),
  }
);

export interface NavigationStopItem {
  id: string;
  dayNumber: number;
  title: string;
  category: string;
  startTime: string;
  endTime: string;
  sourceType: ActivitySourceType;
  isVerifiedPlace: boolean;
  lat?: number | null;
  lng?: number | null;
}

interface TripNavigationPanelProps {
  destinationName: string;
  originName?: string | null;
  destinationCoords?: { lat: number; lng: number } | null;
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
  destinationCoords,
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

  const mapStops = useMemo(
    () =>
      filteredStops
        .filter((s): s is NavigationStopItem & { lat: number; lng: number } =>
          typeof s.lat === "number" && typeof s.lng === "number"
        )
        .map((s) => ({
          id: s.id,
          dayNumber: s.dayNumber,
          title: s.title,
          startTime: s.startTime,
          endTime: s.endTime,
          lat: s.lat,
          lng: s.lng,
        })),
    [filteredStops]
  );

  const destinationMapHref = buildGoogleMapsSearchUrl(destinationName);
  const destinationDirectionsHref = buildGoogleMapsDirectionsUrl({
    origin: originName,
    destination: destinationName,
  });

  return (
    <div className="space-y-3">
      {/* Free Google Maps Destination Quick Actions */}
      <div className="space-y-2.5 rounded-xl border border-border bg-secondary/35 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Compass className="h-4 w-4 text-primary" />
            {destinationName}
          </p>
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Free Maps Links</span>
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

        <p className="text-[11px] text-muted-foreground">
          Live traffic and transit timings open externally in Google Maps.
        </p>
      </div>

      {/* Embedded Interactive OpenStreetMap / Leaflet Day Route Map */}
      {destinationCoords || mapStops.length > 0 ? (
        <div className="space-y-1.5">
          <DynamicLeafletRouteMap
            destinationName={destinationName}
            centerCoords={destinationCoords}
            stops={mapStops}
            selectedActivityId={selectedActivityId}
            onSelectActivity={onSelectActivity}
          />
          <p className="text-[11px] text-muted-foreground">
            {mapStops.length > 0
              ? `Showing ${mapStops.length} mapped stop pin${mapStops.length === 1 ? "" : "s"} & route order on OpenStreetMap.`
              : `Centered on ${destinationName}; click "Search in Maps" on stops to inspect specific venues.`}
          </p>
        </div>
      ) : null}

      {/* Day Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {dayNumbers.map((dayNum) => (
          <button
            key={dayNum}
            type="button"
            onClick={() => onSelectDayNumber(dayNum)}
            className={cn(
              "cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
              selectedDayNumber === dayNum
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary"
            )}
          >
            Day {dayNum}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onSelectDayNumber("ALL")}
          className={cn(
            "cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
            selectedDayNumber === "ALL"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-secondary"
          )}
        >
          All Days
        </button>
      </div>

      {/* Compact Stops List */}
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {filteredStops.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            No locations scheduled for this selection.
          </p>
        ) : (
          filteredStops.map((stop, idx) => {
            const previousStop = idx > 0 ? filteredStops[idx - 1] : null;
            const cleanTitle = stop.title.replace(
              /^(Midday Lunch|Evening Dinner|Reasonable Lunch|Reasonable Dinner):\s*/i,
              ""
            );
            const searchQuery = `${cleanTitle} ${destinationName}`;
            const searchHref = buildGoogleMapsSearchUrl(searchQuery);
            const directionsHref = buildGoogleMapsDirectionsUrl({
              origin: previousStop
                ? `${previousStop.title.replace(/^(Midday Lunch|Evening Dinner|Reasonable Lunch|Reasonable Dinner):\s*/i, "")} ${destinationName}`
                : originName || destinationName,
              destination: searchQuery,
            });

            return (
              <div
                key={stop.id}
                className={cn(
                  "space-y-2 px-3 py-2.5 transition-colors",
                  selectedActivityId === stop.id ? "bg-accent/40" : ""
                )}
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectActivity(stop.id)}
                      className="block w-full cursor-pointer text-left text-xs font-semibold leading-snug text-foreground hover:text-primary"
                    >
                      {stop.title}
                    </button>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {selectedDayNumber === "ALL" ? `Day ${stop.dayNumber} · ` : ""}
                      {stop.startTime}–{stop.endTime}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pl-7">
                  <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" asChild>
                    <a href={searchHref} target="_blank" rel="noopener noreferrer">
                      <Search className="h-3 w-3" />
                      Search in Maps
                    </a>
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs" asChild>
                    <a href={directionsHref} target="_blank" rel="noopener noreferrer">
                      <Navigation className="h-3 w-3" />
                      Directions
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
