import { getServerEnv } from "@/lib/env";
import { osmComputeRoute } from "@/lib/osm/overpass";

export type RouteTravelMode = "DRIVE" | "WALK" | "TRANSIT";

export interface ComputedRouteResult {
  distanceMeters: number;
  durationMinutes: number;
  travelMode: RouteTravelMode;
}

function parseGoogleDurationSeconds(durationStr?: string): number | null {
  if (!durationStr) return null;
  const match = /^(\d+)(?:\.\d+)?s$/.exec(durationStr.trim());
  if (!match) return null;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return null;
  return Math.max(1, Math.round(seconds / 60));
}

export async function computeRouteBetweenCoords(params: {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  travelMode?: RouteTravelMode;
}): Promise<ComputedRouteResult | null> {
  const env = getServerEnv();
  if (!env.GOOGLE_MAPS_SERVER_API_KEY) {
    if (env.LOCATION_PROVIDER === "osm" || env.LOCATION_PROVIDER === "auto") {
      return osmComputeRoute(params);
    }
    return null;
  }

  const routesBase = process.env.GOOGLE_ROUTES_BASE_URL || "https://routes.googleapis.com";
  const mode: RouteTravelMode = params.travelMode ?? "DRIVE";

  try {
    const response = await fetch(`${routesBase}/directions/v2:computeRoutes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_API_KEY,
        "X-Goog-FieldMask": "routes.duration,routes.distanceMeters",
      },
      body: JSON.stringify({
        origin: {
          location: {
            latLng: {
              latitude: params.origin.lat,
              longitude: params.origin.lng,
            },
          },
        },
        destination: {
          location: {
            latLng: {
              latitude: params.destination.lat,
              longitude: params.destination.lng,
            },
          },
        },
        travelMode: mode,
      }),
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      routes?: Array<{ duration?: string; distanceMeters?: number }>;
    };
    const first = json.routes?.[0];
    if (!first) return null;

    const durationMinutes = parseGoogleDurationSeconds(first.duration);
    const distanceMeters =
      typeof first.distanceMeters === "number" ? Math.round(first.distanceMeters) : null;

    if (durationMinutes === null || distanceMeters === null) {
      return null;
    }

    return {
      distanceMeters,
      durationMinutes,
      travelMode: mode,
    };
  } catch {
    return null;
  }
}

export function formatDistanceLabel(meters: number | null | undefined): string | null {
  if (typeof meters !== "number" || meters < 0) return null;
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
