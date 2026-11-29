"use client";

import { Clock, ExternalLink, Landmark, MapPin, Navigation, Route, Utensils } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StayAndFoodGuideCard } from "@/components/trips/stay-and-food-guide-card";
import { buildGoogleMapsDirectionsUrl, buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import {
  formatApproxDistanceLabel,
  getActivityProperties,
  type DestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { formatCurrency } from "@/lib/utils";
import type { TripDayItem } from "@/components/trips/types";

export function PlacesDirectory({
  destinationName,
  destinationPlaceId,
  lifestyleGuide,
  days,
  currency,
}: {
  destinationName: string;
  destinationPlaceId?: string;
  lifestyleGuide?: DestinationLifestyleGuide;
  days: TripDayItem[];
  currency: string;
}) {
  const allActivities = days.flatMap((d) =>
    d.activities.map((a) => ({ ...a, dayNumber: d.dayNumber }))
  );

  const dining = allActivities.filter((a) => a.category === "RESTAURANT");
  const attractions = allActivities.filter((a) => a.category !== "RESTAURANT");

  function renderItem(item: (typeof allActivities)[number]) {
    const cleanQuery = `${item.title.replace(/^(Midday Lunch|Evening Dinner):\s*/i, "")} ${destinationName}`;
    const searchUrl = buildGoogleMapsSearchUrl(cleanQuery);
    const directionsUrl = buildGoogleMapsDirectionsUrl({ destination: cleanQuery });
    const distLabel = formatApproxDistanceLabel(item.travelDistanceMeters);
    const stopProps = getActivityProperties({
      googlePlaceId: item.googlePlaceId,
      category: item.category,
      title: item.title,
    });

    return (
      <Card key={item.id} className="bg-card">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Day {item.dayNumber}</Badge>
                <Badge variant="secondary">{stopProps.subCategory}</Badge>
                <Badge variant={item.isVerifiedPlace ? "verified" : "unverified"}>
                  {item.sourceType === "USER_CUSTOM"
                    ? "Custom Stop"
                    : item.isVerifiedPlace
                      ? "Curated Static Guide"
                      : "General Suggestion"}
                </Badge>
              </div>
              <CardTitle className="mt-2 text-base">{item.title}</CardTitle>
              <CardDescription className="mt-0.5">
                {item.cuisineType || item.category}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {item.description ? <p className="text-muted-foreground">{item.description}</p> : null}

          <div className="space-y-1.5 rounded-lg border border-border bg-secondary/30 p-3">
            <p className="flex items-start gap-1.5 text-foreground">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>Area guide for {destinationName} — verify exact pin in Google Maps.</span>
            </p>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>
                Scheduled {item.startTime}–{item.endTime} · Estimated spend:{" "}
                <strong className="text-foreground">
                  {formatCurrency(item.estimatedCost, currency)}
                </strong>
                {item.costBasis ? ` (${item.costBasis})` : ""}
              </span>
            </p>
            {distLabel ? (
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <Route className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  Approx. from previous stop:{" "}
                  <strong className="text-foreground">{distLabel}</strong>
                </span>
              </p>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              <strong className="text-foreground">Best Time:</strong> {stopProps.bestTime} ·{" "}
              <strong className="text-foreground">Pace:</strong> {stopProps.walkingLevel}
            </p>
            <p className="text-[11px] text-muted-foreground">
              <strong className="text-foreground">Traveler Note:</strong> {stopProps.etiquetteOrTip}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Live hours, menus, and counter prices are never fabricated—verify in Google Maps
              before visiting.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild>
              <a href={searchUrl} target="_blank" rel="noopener noreferrer">
                Search in Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={directionsUrl} target="_blank" rel="noopener noreferrer">
                <Navigation className="h-3 w-3" />
                Directions
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <StayAndFoodGuideCard
        destinationName={destinationName}
        destinationPlaceId={destinationPlaceId}
        lifestyleGuide={lifestyleGuide}
      />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Landmark className="h-5 w-5 text-primary" />
            Attractions &amp; Planned Stops ({attractions.length})
          </h3>
          <span className="text-xs text-muted-foreground">
            External navigation links open Google Maps without paid APIs
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {attractions.map(renderItem)}
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Utensils className="h-5 w-5 text-primary" />
          Regional Food Categories &amp; Dining Guides ({dining.length})
        </h3>
        {dining.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No meal blocks scheduled yet. Add a food stop from any day in the Itinerary tab.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {dining.map(renderItem)}
          </div>
        )}
      </section>
    </div>
  );
}
