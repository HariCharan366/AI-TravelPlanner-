"use client";

import { BedDouble, Bus, ExternalLink, MapPin, ShieldCheck, Utensils } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import {
  getDestinationLifestyleGuide,
  type DestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";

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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Low-Cost Lodges & Good-Living Zones */}
      <Card className="lg:col-span-6">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <BedDouble className="h-5 w-5 text-primary" />
              Low-Cost Lodges &amp; Good-Living Areas
            </CardTitle>
            <Badge variant="verified">Clean Budget Zones</Badge>
          </div>
          <CardDescription>
            Safe, clean residential and transit neighborhoods in {cityShort} to search affordable
            lodges without hotel price fabrication.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {guide.stayZones.map((zone) => (
            <div
              key={zone.zoneName}
              className="space-y-2 rounded-xl border border-border bg-secondary/30 p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{zone.zoneName}</p>
                <Badge variant="outline">{zone.priceRangeLabel}</Badge>
              </div>
              <p className="flex items-start gap-1.5 text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>{zone.livingQualityNote}</span>
              </p>
              <p className="flex items-start gap-1.5 text-muted-foreground">
                <Bus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{zone.transitAccess}</span>
              </p>
              <Button size="sm" variant="outline" asChild className="mt-1">
                <a
                  href={buildGoogleMapsSearchUrl(zone.mapSearchQuery)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Search Budget Lodges in Google Maps
                  <ExternalLink className="h-3 w-3" />
                </a>
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Famous Local Foods & Reasonable Dining */}
      <Card className="lg:col-span-6">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Utensils className="h-5 w-5 text-primary" />
              Famous Foods &amp; Reasonable-Cost Dining
            </CardTitle>
            <Badge variant="outline">Budget Friendly</Badge>
          </div>
          <CardDescription>
            Must-try regional dishes in {cityShort} and clean dining belts—verify live hygiene
            ratings and menus in Google Maps.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div>
            <p className="mb-2 font-semibold text-foreground">
              Famous Regional Foods to Try in {cityShort}:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {guide.famousDishes.map((dish) => (
                <Badge key={dish} variant="secondary" className="text-xs font-medium">
                  {dish}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-secondary/30 p-3.5">
            <p className="flex items-start gap-1.5 font-medium text-foreground">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>Recommended Dining Zone: {guide.reasonableFoodArea}</span>
            </p>
            <p className="leading-relaxed text-muted-foreground">{guide.reasonableFoodNote}</p>
            <Button size="sm" variant="outline" asChild>
              <a
                href={buildGoogleMapsSearchUrl(guide.reasonableFoodMapQuery)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search Reasonable Food in Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-background p-3.5">
            <p className="font-semibold text-foreground">Local Transit &amp; Category Searches:</p>
            <p className="text-muted-foreground">{guide.localTransitSummary}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" asChild>
                <a
                  href={buildGoogleMapsSearchUrl(`famous temples in ${cityShort}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Search Temples
                  <ExternalLink className="h-3 w-3" />
                </a>
              </Button>
              <Button size="sm" variant="outline" asChild>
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
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

