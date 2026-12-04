import rawAirports from "@/lib/planner/data/airports.json";
import { calculateHaversineDistanceMeters } from "@/lib/planner/guide-enrichment";

export interface AirportRecord {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
}

export interface NearestAirportMatch {
  airport: AirportRecord;
  straightKm: number;
  roadKm: number;
}

export type FlightRouteResolution =
  | {
      available: true;
      originAirport: AirportRecord;
      destinationAirport: AirportRecord;
      greatCircleKm: number;
      originAirportStraightKm: number;
      originAirportRoadKm: number;
      destAirportStraightKm: number;
      destAirportRoadKm: number;
      reason: null;
    }
  | {
      available: false;
      originAirport: AirportRecord | null;
      destinationAirport: AirportRecord | null;
      greatCircleKm: number | null;
      originAirportStraightKm: number | null;
      originAirportRoadKm: number | null;
      destAirportStraightKm: number | null;
      destAirportRoadKm: number | null;
      reason: string;
    };

/** Maximum straight-line catchment radius (km) for commercial airport access. */
export const MAX_AIRPORT_CATCHMENT_KM = 150;

/** Straight-line to approximate road detour multiplier for city-to-airport transfers. */
export const AIRPORT_ROAD_DETOUR_MULTIPLIER = 1.3;

const AIRPORTS_CATALOG: AirportRecord[] = rawAirports as AirportRecord[];

export function getAirportsCatalogCount(): number {
  return AIRPORTS_CATALOG.length;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  return calculateHaversineDistanceMeters(aLat, aLng, bLat, bLng) / 1000;
}

/**
 * Finds the `n` closest airports with scheduled commercial service from OurAirports (public domain).
 */
export function findNearestAirports(
  lat: number,
  lng: number,
  n = 3
): NearestAirportMatch[] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || n <= 0) {
    return [];
  }

  return AIRPORTS_CATALOG.map((airport) => {
    const straightKm = haversineKm(lat, lng, airport.lat, airport.lng);
    return {
      airport,
      straightKm: round1(straightKm),
      roadKm: round1(straightKm * AIRPORT_ROAD_DETOUR_MULTIPLIER),
    };
  })
    .sort((a, b) => a.straightKm - b.straightKm)
    .slice(0, n);
}

/**
 * Resolves the commercial airport pair connecting `originCoords` and `destCoords`.
 * Rejects routes without an airport inside MAX_AIRPORT_CATCHMENT_KM (150 km) or sharing one hub.
 */
export function resolveFlightRoute(
  originCoords: { lat: number; lng: number } | null | undefined,
  destCoords: { lat: number; lng: number } | null | undefined
): FlightRouteResolution {
  if (
    !originCoords ||
    !destCoords ||
    (originCoords.lat === 0 && originCoords.lng === 0) ||
    (destCoords.lat === 0 && destCoords.lng === 0)
  ) {
    return {
      available: false,
      originAirport: null,
      destinationAirport: null,
      greatCircleKm: null,
      originAirportStraightKm: null,
      originAirportRoadKm: null,
      destAirportStraightKm: null,
      destAirportRoadKm: null,
      reason:
        "Coordinates are required for both origin and destination to locate nearby commercial airports.",
    };
  }

  const originMatch = findNearestAirports(originCoords.lat, originCoords.lng, 1)[0] ?? null;
  const destMatch = findNearestAirports(destCoords.lat, destCoords.lng, 1)[0] ?? null;

  if (!originMatch || originMatch.straightKm > MAX_AIRPORT_CATCHMENT_KM) {
    return {
      available: false,
      originAirport: originMatch?.airport ?? null,
      destinationAirport: destMatch?.airport ?? null,
      greatCircleKm: null,
      originAirportStraightKm: originMatch?.straightKm ?? null,
      originAirportRoadKm: originMatch?.roadKm ?? null,
      destAirportStraightKm: destMatch?.straightKm ?? null,
      destAirportRoadKm: destMatch?.roadKm ?? null,
      reason: originMatch
        ? `Nearest commercial airport to origin (${originMatch.airport.iata}, ~${Math.round(originMatch.straightKm)} km away) is beyond ${MAX_AIRPORT_CATCHMENT_KM} km.`
        : `No scheduled commercial airport found within ${MAX_AIRPORT_CATCHMENT_KM} km of origin.`,
    };
  }

  if (!destMatch || destMatch.straightKm > MAX_AIRPORT_CATCHMENT_KM) {
    return {
      available: false,
      originAirport: originMatch.airport,
      destinationAirport: destMatch?.airport ?? null,
      greatCircleKm: null,
      originAirportStraightKm: originMatch.straightKm,
      originAirportRoadKm: originMatch.roadKm,
      destAirportStraightKm: destMatch?.straightKm ?? null,
      destAirportRoadKm: destMatch?.roadKm ?? null,
      reason: destMatch
        ? `Nearest commercial airport to destination (${destMatch.airport.iata}, ~${Math.round(destMatch.straightKm)} km away) is beyond ${MAX_AIRPORT_CATCHMENT_KM} km.`
        : `No scheduled commercial airport found within ${MAX_AIRPORT_CATCHMENT_KM} km of destination.`,
    };
  }

  if (originMatch.airport.iata === destMatch.airport.iata) {
    return {
      available: false,
      originAirport: originMatch.airport,
      destinationAirport: destMatch.airport,
      greatCircleKm: 0,
      originAirportStraightKm: originMatch.straightKm,
      originAirportRoadKm: originMatch.roadKm,
      destAirportStraightKm: destMatch.straightKm,
      destAirportRoadKm: destMatch.roadKm,
      reason: `Origin and destination share the same airport catchment (${originMatch.airport.iata}); overland rail or bus is better suited.`,
    };
  }

  const greatCircleKm = Math.round(
    haversineKm(
      originMatch.airport.lat,
      originMatch.airport.lng,
      destMatch.airport.lat,
      destMatch.airport.lng
    )
  );

  return {
    available: true,
    originAirport: originMatch.airport,
    destinationAirport: destMatch.airport,
    greatCircleKm,
    originAirportStraightKm: originMatch.straightKm,
    originAirportRoadKm: originMatch.roadKm,
    destAirportStraightKm: destMatch.straightKm,
    destAirportRoadKm: destMatch.roadKm,
    reason: null,
  };
}
