"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { setOptions, importLibrary } from "@googlemaps/js-api-loader";
import {
  AlertTriangle,
  ExternalLink,
  List,
  Map as MapIcon,
  MapPin,
  Navigation,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface MapStopItem {
  id: string;
  dayNumber: number;
  title: string;
  category: string;
  startTime: string;
  endTime: string;
  googlePlaceId: string | null;
  isVerifiedPlace: boolean;
  address: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  googleMapsUri: string | null;
}

interface GoogleTripMapProps {
  stops: MapStopItem[];
  selectedDayNumber: number | "ALL";
  onSelectDayNumber: (day: number | "ALL") => void;
  selectedActivityId: string | null;
  onSelectActivity: (activityId: string) => void;
  dayNumbers: number[];
  browserApiKey: string | null;
  mapId: string | null;
}

let googleOptionsConfigured = false;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildDirectionsUrl(stop: MapStopItem): string {
  const params = new URLSearchParams({ api: "1" });
  if (stop.lat !== null && stop.lng !== null) {
    params.set("destination", `${stop.lat},${stop.lng}`);
  } else if (stop.address) {
    params.set("destination", stop.address);
  } else {
    params.set("destination", stop.title);
  }
  if (stop.googlePlaceId) {
    params.set("destination_place_id", stop.googlePlaceId);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function GoogleTripMap({
  stops,
  selectedDayNumber,
  onSelectDayNumber,
  selectedActivityId,
  onSelectActivity,
  dayNumbers,
  browserApiKey,
  mapId,
}: GoogleTripMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<Map<string, google.maps.marker.AdvancedMarkerElement | google.maps.Marker>>(
    new Map()
  );
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);

  const [viewMode, setViewMode] = useState<"map" | "list">("map");
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const filteredStops = useMemo(() => {
    if (selectedDayNumber === "ALL") return stops;
    return stops.filter((s) => s.dayNumber === selectedDayNumber);
  }, [stops, selectedDayNumber]);

  const mappableStops = useMemo(
    () =>
      filteredStops.filter(
        (s): s is MapStopItem & { lat: number; lng: number } =>
          typeof s.lat === "number" &&
          Number.isFinite(s.lat) &&
          typeof s.lng === "number" &&
          Number.isFinite(s.lng)
      ),
    [filteredStops]
  );

  const canRenderInteractiveMap = Boolean(browserApiKey) && mappableStops.length > 0 && !mapLoadError;

  useEffect(() => {
    if (!browserApiKey || mappableStops.length === 0 || viewMode !== "map") {
      return;
    }

    let cancelled = false;
    const win = window as Window & { gm_authFailure?: () => void };
    const previousAuthFailure = win.gm_authFailure;

    win.gm_authFailure = () => {
      if (!cancelled) {
        setMapLoadError(
          "Google Maps authentication failed. Verify NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY, billing, and HTTP referrer restrictions."
        );
      }
    };

    async function renderMap() {
      try {
        if (!googleOptionsConfigured) {
          setOptions({
            key: browserApiKey ?? "",
            v: "weekly",
          });
          googleOptionsConfigured = true;
        }

        const [{ Map: GoogleMap, InfoWindow }, { LatLngBounds }] = await Promise.all([
          importLibrary("maps"),
          importLibrary("core"),
        ]);

        let AdvancedMarkerElement: typeof google.maps.marker.AdvancedMarkerElement | null = null;
        if (mapId) {
          const markerLib = await importLibrary("marker");
          AdvancedMarkerElement = markerLib.AdvancedMarkerElement;
        }

        if (cancelled || !mapContainerRef.current) return;

        const first = mappableStops[0]!;
        const map =
          mapInstanceRef.current ??
          new GoogleMap(mapContainerRef.current, {
            center: { lat: first.lat, lng: first.lng },
            zoom: 13,
            ...(mapId ? { mapId } : {}),
            mapTypeControl: false,
            streetViewControl: false,
          });
        mapInstanceRef.current = map;

        const infoWindow = infoWindowRef.current ?? new InfoWindow();
        infoWindowRef.current = infoWindow;

        // Clear existing markers before painting filtered day pins
        for (const marker of markersRef.current.values()) {
          if ("setMap" in marker) {
            marker.setMap(null);
          } else {
            marker.map = null;
          }
        }
        markersRef.current.clear();

        const bounds = new LatLngBounds();

        mappableStops.forEach((stop, index) => {
          const position = { lat: stop.lat, lng: stop.lng };
          bounds.extend(position);

          const openStopInfo = (anchor: google.maps.MVCObject | google.maps.marker.AdvancedMarkerElement) => {
            onSelectActivity(stop.id);
            const ratingHtml =
              stop.rating !== null
                ? `<div style="margin-top:4px;font-size:12px;color:#0f766e;">Google Rating: ${escapeHtml(stop.rating.toFixed(1))}</div>`
                : "";
            const addrHtml = stop.address
              ? `<div style="margin-top:4px;font-size:12px;color:#475569;">${escapeHtml(stop.address)}</div>`
              : "";
            const dirHref = escapeHtml(buildDirectionsUrl(stop));
            infoWindow.setContent(`
              <div style="max-width:240px;font-family:Inter,Arial,sans-serif;color:#0f172a;">
                <div style="font-size:11px;font-weight:600;color:#0f766e;">Day ${stop.dayNumber} · ${escapeHtml(stop.startTime)}–${escapeHtml(stop.endTime)}</div>
                <div style="margin-top:2px;font-size:14px;font-weight:700;">${index + 1}. ${escapeHtml(stop.title)}</div>
                <div style="font-size:11px;color:#64748b;">${escapeHtml(stop.category)}</div>
                ${addrHtml}
                ${ratingHtml}
                <div style="margin-top:8px;">
                  <a href="${dirHref}" target="_blank" rel="noopener noreferrer" style="font-size:12px;font-weight:600;color:#0f766e;text-decoration:underline;">
                    Open Directions in Google Maps
                  </a>
                </div>
              </div>
            `);
            infoWindow.open({ map, anchor });
          };

          if (AdvancedMarkerElement && mapId) {
            const pin = new AdvancedMarkerElement({
              map,
              position,
              title: stop.title,
            });
            pin.addListener("click", () => openStopInfo(pin));
            markersRef.current.set(stop.id, pin);
          } else {
            const marker = new google.maps.Marker({
              map,
              position,
              title: stop.title,
              label: {
                text: String(index + 1),
                color: "#ffffff",
                fontWeight: "700",
                fontSize: "12px",
              },
            });
            marker.addListener("click", () => openStopInfo(marker));
            markersRef.current.set(stop.id, marker);
          }
        });

        if (mappableStops.length === 1) {
          map.setCenter({ lat: first.lat, lng: first.lng });
          map.setZoom(14);
        } else {
          map.fitBounds(bounds, 48);
        }

        if (!cancelled) {
          setMapReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setMapLoadError(
            err instanceof Error
              ? `Could not load Google Maps: ${err.message}`
              : "Could not load Google Maps right now."
          );
        }
      }
    }

    void renderMap();

    return () => {
      cancelled = true;
      win.gm_authFailure = previousAuthFailure;
    };
  }, [browserApiKey, mapId, mappableStops, viewMode, onSelectActivity]);

  // Pan to marker when an activity is selected from the timeline
  useEffect(() => {
    if (!selectedActivityId || !mapInstanceRef.current) return;
    const stop = mappableStops.find((s) => s.id === selectedActivityId);
    if (!stop) return;
    mapInstanceRef.current.panTo({ lat: stop.lat, lng: stop.lng });
  }, [selectedActivityId, mappableStops]);

  const fallbackReason = !browserApiKey
    ? "Google Maps browser key (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY) is not configured."
    : mapLoadError
      ? mapLoadError
      : mappableStops.length === 0
        ? "No retrieved coordinates are available for the selected day's stops."
        : null;

  const focusedStop =
    mappableStops.find((s) => s.id === selectedActivityId) ?? mappableStops[0] ?? null;
  const osmEmbedUrl = focusedStop
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${focusedStop.lng - 0.03}%2C${focusedStop.lat - 0.02}%2C${focusedStop.lng + 0.03}%2C${focusedStop.lat + 0.02}&layer=mapnik&marker=${focusedStop.lat}%2C${focusedStop.lng}`
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={viewMode === "map" ? "default" : "outline"}
            onClick={() => setViewMode("map")}
          >
            <MapIcon className="h-3.5 w-3.5" />
            Map
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "list" ? "default" : "outline"}
            onClick={() => setViewMode("list")}
          >
            <List className="h-3.5 w-3.5" />
            Location List
          </Button>
        </div>
      </div>

      {viewMode === "map" && canRenderInteractiveMap ? (
        <div className="space-y-2">
          <div
            ref={mapContainerRef}
            className="h-[440px] w-full overflow-hidden rounded-xl border border-border bg-slate-100"
            aria-label="Interactive Google Map of trip locations"
          />
          {!mapReady ? (
            <p className="text-xs text-muted-foreground">Loading interactive Google Map...</p>
          ) : null}
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Showing {mappableStops.length} mapped locations</span>
            <span>Map &amp; Place data powered by Google Maps Platform</span>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {viewMode === "map" && osmEmbedUrl ? (
            <div className="space-y-2">
              <iframe
                title="OpenStreetMap trip location preview"
                src={osmEmbedUrl}
                className="h-[300px] w-full rounded-xl border border-border bg-slate-100"
                loading="lazy"
              />
              <p className="text-[11px] text-muted-foreground">
                Showing free OpenStreetMap view (click any stop below to focus its pin).
              </p>
            </div>
          ) : viewMode === "map" && fallbackReason ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Interactive map unavailable — showing list fallback</p>
                <p className="mt-0.5 text-amber-800">{fallbackReason}</p>
              </div>
            </div>
          ) : null}

          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {filteredStops.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                No locations scheduled for this selection.
              </p>
            ) : (
              filteredStops.map((stop, idx) => (
                <div
                  key={stop.id}
                  className={cn(
                    "flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center",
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
                      <Badge variant="outline">Day {stop.dayNumber}</Badge>
                      <Badge variant={stop.isVerifiedPlace ? "verified" : "unverified"}>
                        {stop.isVerifiedPlace ? "Verified Place" : "Unverified"}
                      </Badge>
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 text-primary" />
                      {stop.address || "Address not retrieved (check Google Places configuration)"}
                    </p>
                    {stop.rating !== null ? (
                      <p className="inline-flex items-center gap-1 text-xs text-slate-700">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        Google rating: {stop.rating.toFixed(1)}
                      </p>
                    ) : null}
                  </div>

                  <Button size="sm" variant="outline" asChild className="shrink-0">
                    <a
                      href={buildDirectionsUrl(stop)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Directions
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
