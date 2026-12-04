"use client";

import { ExternalLink, Landmark, Navigation, Utensils } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StayAndFoodGuideCard } from "@/components/trips/stay-and-food-guide-card";
import { buildGoogleMapsDirectionsUrl, buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import { stripMealTitlePrefix } from "@/lib/planner/dining-archetypes";
import {
  formatApproxDistanceLabel,
  getActivityProperties,
  type DestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { formatCurrency } from "@/lib/utils";
import { VenueDisclaimer } from "@/components/trips/venue-disclaimer";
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
    const cleanQuery = `${stripMealTitlePrefix(item.title)} ${destinationName}`;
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
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline">Day {item.dayNumber}</Badge>
            <Badge variant="secondary" className="font-normal">
              {stopProps.subCategory}
            </Badge>
            <span className="ml-auto font-medium text-foreground">
              Est. {formatCurrency(item.estimatedCost, currency)}
            </span>
          </div>
          <CardTitle className="mt-1.5 text-base">{item.title}</CardTitle>
          <CardDescription className="text-xs">
            {item.startTime}–{item.endTime} · {stopProps.walkingLevel}
            {distLabel ? ` · ${distLabel.replace(" straight-line", "")} from prev stop` : ""}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-2.5 text-xs">
          {item.description ? <p className="text-muted-foreground">{item.description}</p> : null}

          <p className="text-[11px] text-muted-foreground">
            <strong className="text-foreground">Best Time:</strong> {stopProps.bestTime} ·{" "}
            <strong className="text-foreground">Note:</strong> {stopProps.etiquetteOrTip}
          </p>

          <div className="flex flex-wrap gap-2 pt-0.5">
            <Button size="sm" variant="outline" className="h-8 text-xs" asChild>
              <a href={searchUrl} target="_blank" rel="noopener noreferrer">
                Search in Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-xs" asChild>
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
          <h3 className="flex items-center gap-2 text-lg font-bold text-foreground">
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
        <VenueDisclaimer compact />
      </section>

      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-lg font-bold text-foreground">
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
        <VenueDisclaimer compact />
      </section>
    </div>
  );
}
