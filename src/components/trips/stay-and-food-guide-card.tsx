"use client";

import { BedDouble, ExternalLink, MapPin, Utensils } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import {
  getDestinationLifestyleGuide,
  type DestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { VenueDisclaimer } from "@/components/trips/venue-disclaimer";

export function StayAndFoodGuideCard({
  destinationName,
  destinationPlaceId,
  lifestyleGuide,
}: {
  destinationName: string;
  destinationPlaceId?: string;
  lifestyleGuide?: DestinationLifestyleGuide;
}) {
  const guide =
    lifestyleGuide ??
    getDestinationLifestyleGuide({
      destinationId: destinationPlaceId,
      destinationName,
    });

  const cityShort = destinationName.split(",")[0]?.trim() || destinationName;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Low-Cost Lodges & Good-Living Zones */}
      <Card className="lg:col-span-6">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <BedDouble className="h-4 w-4 text-primary" />
            Low-Cost Lodges &amp; Good-Living Areas
          </CardTitle>
          <CardDescription className="text-xs">
            Safe residential and transit neighborhoods in {cityShort} for clean budget stays.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {guide.stayZones.map((zone) => (
            <div
              key={zone.zoneName}
              className="space-y-1.5 rounded-lg bg-secondary/30 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-foreground">{zone.zoneName}</p>
                <span className="font-medium text-emerald-700 dark:text-emerald-300">{zone.priceRangeLabel}</span>
              </div>
              <p className="text-muted-foreground">{zone.livingQualityNote}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-muted-foreground">{zone.transitAccess}</span>
                <a
                  href={buildGoogleMapsSearchUrl(zone.mapSearchQuery)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  Search Budget Lodges in Google Maps
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          ))}
          <VenueDisclaimer compact className="mt-1" />
        </CardContent>
      </Card>

      {/* Famous Local Foods & Quick Place Searches */}
      <Card className="lg:col-span-6">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Utensils className="h-4 w-4 text-primary" />
            Famous Foods &amp; Reasonable-Cost Dining
          </CardTitle>
          <CardDescription className="text-xs">
            Local dishes and clean budget food areas around {cityShort}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {guide.famousDishes.map((dish) => (
              <Badge key={dish} variant="secondary" className="text-xs font-medium">
                {dish}
              </Badge>
            ))}
          </div>

          <div className="space-y-1.5 rounded-lg bg-secondary/30 p-3">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
              {guide.reasonableFoodArea}
            </p>
            <p className="text-muted-foreground">{guide.reasonableFoodNote}</p>
            <p className="text-[11px] text-muted-foreground">{guide.localTransitSummary}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-8 text-xs" asChild>
              <a
                href={buildGoogleMapsSearchUrl(guide.reasonableFoodMapQuery)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search Reasonable Food in Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" asChild>
              <a
                href={buildGoogleMapsSearchUrl(`famous temples in ${cityShort}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search Temples
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" asChild>
              <a
                href={buildGoogleMapsSearchUrl(`historical places monuments in ${cityShort}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search Historical Sights
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          </div>
          <VenueDisclaimer compact className="mt-1" />
        </CardContent>
      </Card>
    </div>
  );
}
