"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { buildGoogleMapsSearchUrl } from "@/lib/maps/links";

export interface LeafletMapStop {
  id: string;
  dayNumber: number;
  title: string;
  startTime: string;
  endTime: string;
  lat: number;
  lng: number;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function LeafletRouteMap({
  destinationName,
  centerCoords,
  stops,
  selectedActivityId,
  onSelectActivity,
}: {
  destinationName: string;
  centerCoords?: { lat: number; lng: number } | null;
  stops: LeafletMapStop[];
  selectedActivityId: string | null;
  onSelectActivity?: (activityId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const fallbackLat = centerCoords?.lat ?? stops[0]?.lat ?? 20.5937;
    const fallbackLng = centerCoords?.lng ?? stops[0]?.lng ?? 78.9629;

    const map = L.map(el, {
      center: [fallbackLat, fallbackLng],
      zoom: stops.length > 0 ? 13 : 11,
      zoomControl: true,
      scrollWheelZoom: false,
    });
    mapRef.current = map;

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    const boundsPoints: L.LatLngExpression[] = [];

    if (stops.length > 1) {
      const routeCoords: L.LatLngExpression[] = stops.map((s) => [s.lat, s.lng]);
      L.polyline(routeCoords, {
        color: "#0f766e",
        weight: 3,
        opacity: 0.75,
        dashArray: "6 6",
      }).addTo(map);
    }

    stops.forEach((stop, index) => {
      const isSelected = selectedActivityId === stop.id;
      const badgeBg = isSelected ? "#d97706" : "#0f766e";
      const icon = L.divIcon({
        className: "travelmate-map-pin",
        html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:${badgeBg};color:#fff;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);">${
          index + 1
        }</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });

      const marker = L.marker([stop.lat, stop.lng], { icon }).addTo(map);
      const mapsUrl = buildGoogleMapsSearchUrl(`${stop.title} ${destinationName}`);
      marker.bindPopup(
        `<div style="min-width:160px;font-family:system-ui,sans-serif;">
          <div style="font-size:11px;color:#0f766e;font-weight:600;">Stop #${index + 1} · Day ${stop.dayNumber}</div>
          <div style="font-size:13px;font-weight:700;margin:2px 0;">${escapeHtml(stop.title)}</div>
          <div style="font-size:11px;color:#555;margin-bottom:4px;">${escapeHtml(stop.startTime)}–${escapeHtml(stop.endTime)}</div>
          <a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:#0f766e;text-decoration:underline;">Search in Google Maps</a>
        </div>`
      );
      marker.on("click", () => {
        onSelectActivity?.(stop.id);
      });
      boundsPoints.push([stop.lat, stop.lng]);
    });

    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [26, 26], maxZoom: 14 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0]!, 14);
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [destinationName, centerCoords?.lat, centerCoords?.lng, stops, selectedActivityId, onSelectActivity]);

  return (
    <div
      data-testid="leaflet-route-map"
      className="relative overflow-hidden rounded-xl border border-border bg-secondary/20"
    >
      <div ref={containerRef} className="h-[240px] w-full z-0" />
    </div>
  );
}
