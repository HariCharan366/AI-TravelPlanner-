"use client";

import { Clock, ExternalLink, MapPin, Star, Utensils, Landmark } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { VerifiedPlaceRecord } from "@/lib/google/places";
import { formatCurrency } from "@/lib/utils";
import type { TripDayItem } from "@/components/trips/types";

export function PlacesDirectory({
  days,
  placesById,
  currency,
  placesMessage,
}: {
  days: TripDayItem[];
  placesById: Record<string, VerifiedPlaceRecord>;
  currency: string;
  placesMessage: string | null;
}) {
  const allActivities = days.flatMap((d) =>
    d.activities.map((a) => ({ ...a, dayNumber: d.dayNumber }))
  );

  const restaurants = allActivities.filter((a) => a.category === "RESTAURANT");
  const attractions = allActivities.filter((a) => a.category !== "RESTAURANT");

  function renderItem(item: (typeof allActivities)[number]) {
    const live = item.googlePlaceId ? placesById[item.googlePlaceId] : undefined;

    return (
      <Card key={item.id} className="bg-card">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">Day {item.dayNumber}</Badge>
                <Badge variant={item.isVerifiedPlace ? "verified" : "unverified"}>
                  {item.isVerifiedPlace ? "Verified Google Place" : "Unverified Suggestion"}
                </Badge>
              </div>
              <CardTitle className="mt-2 text-base">{item.title}</CardTitle>
              <CardDescription className="mt-0.5">
                {live?.primaryTypeDisplayName || item.cuisineType || item.category}
              </CardDescription>
            </div>

            {live?.rating !== null && live?.rating !== undefined ? (
              <div className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-xs font-semibold">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                <span>{live.rating.toFixed(1)}</span>
                {live.userRatingCount ? (
                  <span className="text-muted-foreground">({live.userRatingCount})</span>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {item.description ? <p className="text-muted-foreground">{item.description}</p> : null}

          <div className="space-y-1.5 rounded-lg border border-border bg-secondary/30 p-3">
            <p className="flex items-start gap-1.5 text-foreground">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                {live?.formattedAddress ||
                  "Address unavailable (no live Google Place details retrieved)"}
              </span>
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
            {live && live.openingHours.length > 0 ? (
              <details className="pt-1">
                <summary className="cursor-pointer font-medium text-primary hover:underline">
                  View Google opening hours
                </summary>
                <ul className="mt-1 space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {live.openingHours.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Opening hours unavailable — confirm schedule directly before visiting.
              </p>
            )}
          </div>

          {live?.googleMapsUri ? (
            <Button size="sm" variant="outline" asChild>
              <a href={live.googleMapsUri} target="_blank" rel="noopener noreferrer">
                Open on Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      {placesMessage ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {placesMessage}
        </div>
      ) : null}

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Landmark className="h-5 w-5 text-primary" />
            Attractions &amp; Places to Visit ({attractions.length})
          </h3>
          <span className="text-xs text-muted-foreground">Place details powered by Google</span>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {attractions.map(renderItem)}
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Utensils className="h-5 w-5 text-primary" />
          Restaurants &amp; Dining ({restaurants.length})
        </h3>
        {restaurants.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No dining stops scheduled yet. Add a restaurant from any day in the Itinerary tab.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {restaurants.map(renderItem)}
          </div>
        )}
      </section>
    </div>
  );
}
