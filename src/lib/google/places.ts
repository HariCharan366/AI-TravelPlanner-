import { getServerEnv } from "@/lib/env";
import {
  osmAutocompleteDestinations,
  osmGetPlaceDetails,
  osmSearchNearbyPlaces,
} from "@/lib/osm/overpass";

export class GoogleIntegrationError extends Error {
  constructor(
    message: string,
    public readonly code: "MISSING_CONFIG" | "QUOTA_EXCEEDED" | "UPSTREAM_ERROR" | "INVALID_RESPONSE",
    public readonly statusCode: number = 502
  ) {
    super(message);
    this.name = "GoogleIntegrationError";
  }
}

export interface AutocompleteSuggestion {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  fullText: string;
}

export interface VerifiedPlaceRecord {
  placeId: string;
  name: string;
  formattedAddress: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  userRatingCount: number | null;
  openingHours: string[];
  primaryType: string | null;
  primaryTypeDisplayName: string | null;
  priceLevel: string | null;
  googleMapsUri: string | null;
}

interface CacheEntry {
  place: VerifiedPlaceRecord;
  expiresAt: number;
}

// Ephemeral in-memory cache ONLY (15 min TTL) — complies with Google Maps Platform ToS
// by never archiving third-party business details or coordinates permanently in PostgreSQL.
const EPHEMERAL_CACHE_TTL_MS = 15 * 60 * 1000;
const PLACES_API_BASE = process.env.GOOGLE_PLACES_BASE_URL || "https://places.googleapis.com";
const globalForPlaceCache = globalThis as unknown as {
  googlePlaceCache: Map<string, CacheEntry> | undefined;
};
const placeCache = globalForPlaceCache.googlePlaceCache ?? new Map<string, CacheEntry>();
if (process.env.NODE_ENV !== "production") {
  globalForPlaceCache.googlePlaceCache = placeCache;
}

const PLACE_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "rating",
  "userRatingCount",
  "regularOpeningHours.weekdayDescriptions",
  "primaryType",
  "primaryTypeDisplayName",
  "priceLevel",
  "googleMapsUri",
].join(",");

const SEARCH_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.priceLevel",
  "places.googleMapsUri",
].join(",");

function shouldUseOsmFallback(): boolean {
  const env = getServerEnv();
  if (env.GOOGLE_MAPS_SERVER_API_KEY) return false;
  return env.LOCATION_PROVIDER === "osm" || env.LOCATION_PROVIDER === "auto";
}

function getServerGoogleKey(): string {
  const env = getServerEnv();
  if (!env.GOOGLE_MAPS_SERVER_API_KEY) {
    throw new GoogleIntegrationError(
      "Google Places API is not configured. Set GOOGLE_MAPS_SERVER_API_KEY on the server.",
      "MISSING_CONFIG",
      503
    );
  }
  return env.GOOGLE_MAPS_SERVER_API_KEY;
}

async function fetchGoogleWithRetry(
  url: string,
  init: RequestInit,
  attempts: number = 2
): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 429 || response.status >= 500) {
        if (i < attempts - 1) {
          await new Promise((r) => setTimeout(r, 350 * (i + 1)));
          continue;
        }
      }
      return response;
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (i + 1)));
      }
    }
  }
  throw new GoogleIntegrationError(
    `Unable to reach Google Maps Platform: ${lastError instanceof Error ? lastError.message : "network error"}`,
    "UPSTREAM_ERROR",
    502
  );
}

interface RawGooglePlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  priceLevel?: string;
  googleMapsUri?: string;
}

function mapRawPlace(raw: RawGooglePlace): VerifiedPlaceRecord | null {
  if (!raw.id || !raw.displayName?.text) {
    return null;
  }
  const lat = typeof raw.location?.latitude === "number" ? raw.location.latitude : null;
  const lng = typeof raw.location?.longitude === "number" ? raw.location.longitude : null;

  return {
    placeId: raw.id,
    name: raw.displayName.text,
    formattedAddress: raw.formattedAddress ?? null,
    lat,
    lng,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    userRatingCount: typeof raw.userRatingCount === "number" ? raw.userRatingCount : null,
    openingHours: Array.isArray(raw.regularOpeningHours?.weekdayDescriptions)
      ? raw.regularOpeningHours.weekdayDescriptions
      : [],
    primaryType: raw.primaryType ?? null,
    primaryTypeDisplayName: raw.primaryTypeDisplayName?.text ?? null,
    priceLevel: raw.priceLevel ?? null,
    googleMapsUri: raw.googleMapsUri ?? null,
  };
}

function getCachedPlace(placeId: string): VerifiedPlaceRecord | null {
  const entry = placeCache.get(placeId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    placeCache.delete(placeId);
    return null;
  }
  return entry.place;
}

function setCachedPlace(place: VerifiedPlaceRecord): void {
  if (placeCache.size > 1500) {
    const now = Date.now();
    for (const [key, val] of placeCache.entries()) {
      if (val.expiresAt <= now) {
        placeCache.delete(key);
      }
    }
  }
  placeCache.set(place.placeId, {
    place,
    expiresAt: Date.now() + EPHEMERAL_CACHE_TTL_MS,
  });
}

async function handleGoogleErrorStatus(response: Response): Promise<never> {
  const status = response.status;
  if (status === 429) {
    throw new GoogleIntegrationError(
      "Google Places API quota limit reached. Please try again shortly.",
      "QUOTA_EXCEEDED",
      429
    );
  }
  if (status === 401 || status === 403) {
    throw new GoogleIntegrationError(
      "Google Places API request was rejected. Verify GOOGLE_MAPS_SERVER_API_KEY permissions and billing status.",
      "UPSTREAM_ERROR",
      502
    );
  }
  throw new GoogleIntegrationError(
    `Google Places API returned HTTP ${status}.`,
    "UPSTREAM_ERROR",
    502
  );
}

export async function autocompleteDestinations(
  input: string,
  options?: { regionTypesOnly?: boolean }
): Promise<AutocompleteSuggestion[]> {
  if (shouldUseOsmFallback()) {
    try {
      return await osmAutocompleteDestinations(input);
    } catch (err) {
      throw new GoogleIntegrationError(
        `OpenStreetMap location search failed: ${err instanceof Error ? err.message : "network error"}`,
        "UPSTREAM_ERROR",
        502
      );
    }
  }
  const apiKey = getServerGoogleKey();
  const payload: Record<string, unknown> = {
    input: input.trim(),
    languageCode: "en",
  };
  if (options?.regionTypesOnly) {
    payload.includedPrimaryTypes = [
      "locality",
      "administrative_area_level_1",
      "country",
      "sublocality",
      "natural_feature",
    ];
  }

  const response = await fetchGoogleWithRetry(
    `${PLACES_API_BASE}/v1/places:autocomplete`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    await handleGoogleErrorStatus(response);
  }

  const json = (await response.json()) as {
    suggestions?: Array<{
      placePrediction?: {
        placeId?: string;
        text?: { text?: string };
        structuredFormat?: {
          mainText?: { text?: string };
          secondaryText?: { text?: string };
        };
      };
    }>;
  };

  const results: AutocompleteSuggestion[] = [];
  for (const item of json.suggestions ?? []) {
    const pred = item.placePrediction;
    if (!pred?.placeId || !pred.text?.text) continue;
    results.push({
      placeId: pred.placeId,
      primaryText: pred.structuredFormat?.mainText?.text ?? pred.text.text,
      secondaryText: pred.structuredFormat?.secondaryText?.text ?? "",
      fullText: pred.text.text,
    });
  }
  return results;
}

export async function getPlaceDetails(placeId: string): Promise<VerifiedPlaceRecord> {
  const cached = getCachedPlace(placeId);
  if (cached) return cached;

  if (placeId.startsWith("osm:") || shouldUseOsmFallback()) {
    const osmPlace = await osmGetPlaceDetails(placeId);
    if (osmPlace) {
      setCachedPlace(osmPlace);
      return osmPlace;
    }
    throw new GoogleIntegrationError(
      "OpenStreetMap place details could not be retrieved for this ID.",
      "INVALID_RESPONSE",
      502
    );
  }

  const apiKey = getServerGoogleKey();
  const response = await fetchGoogleWithRetry(
    `${PLACES_API_BASE}/v1/places/${encodeURIComponent(placeId)}?languageCode=en`,
    {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": PLACE_FIELD_MASK,
      },
    }
  );

  if (!response.ok) {
    await handleGoogleErrorStatus(response);
  }

  const raw = (await response.json()) as RawGooglePlace;
  const mapped = mapRawPlace(raw);
  if (!mapped) {
    throw new GoogleIntegrationError(
      "Google Place Details response was missing required place identifiers.",
      "INVALID_RESPONSE",
      502
    );
  }
  setCachedPlace(mapped);
  return mapped;
}

export async function searchPlacesByText(params: {
  textQuery: string;
  locationBias?: { lat: number; lng: number; radiusMeters?: number };
  includedType?: string;
  maxResultCount?: number;
}): Promise<VerifiedPlaceRecord[]> {
  if (shouldUseOsmFallback()) {
    if (params.locationBias) {
      const kind =
        params.includedType === "restaurant"
          ? "restaurant"
          : params.includedType === "lodging"
            ? "lodging"
            : "attraction";
      const nearby = await osmSearchNearbyPlaces({
        lat: params.locationBias.lat,
        lng: params.locationBias.lng,
        kind,
        radiusMeters: params.locationBias.radiusMeters,
        limit: params.maxResultCount,
      });
      for (const p of nearby) setCachedPlace(p);
      return nearby;
    }
    const matches = await osmAutocompleteDestinations(params.textQuery);
    const details = await Promise.all(
      matches.slice(0, 5).map((m) => osmGetPlaceDetails(m.placeId))
    );
    return details.filter((d): d is VerifiedPlaceRecord => Boolean(d));
  }

  const apiKey = getServerGoogleKey();
  const body: Record<string, unknown> = {
    textQuery: params.textQuery,
    languageCode: "en",
    maxResultCount: Math.min(20, Math.max(1, params.maxResultCount ?? 12)),
  };
  if (params.includedType) {
    body.includedType = params.includedType;
  }
  if (params.locationBias) {
    body.locationBias = {
      circle: {
        center: {
          latitude: params.locationBias.lat,
          longitude: params.locationBias.lng,
        },
        radius: params.locationBias.radiusMeters ?? 25000,
      },
    };
  }

  const response = await fetchGoogleWithRetry(
    `${PLACES_API_BASE}/v1/places:searchText`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": SEARCH_FIELD_MASK,
      },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    await handleGoogleErrorStatus(response);
  }

  const json = (await response.json()) as { places?: RawGooglePlace[] };
  const mapped: VerifiedPlaceRecord[] = [];
  for (const raw of json.places ?? []) {
    const place = mapRawPlace(raw);
    if (place) {
      setCachedPlace(place);
      mapped.push(place);
    }
  }
  return mapped;
}

export async function hydratePlacesByIds(placeIds: string[]): Promise<{
  placesById: Record<string, VerifiedPlaceRecord>;
  status: "ok" | "missing_config" | "partial_error";
  message?: string;
}> {
  const uniqueIds = Array.from(new Set(placeIds.filter((id) => Boolean(id && id.trim()))));
  if (uniqueIds.length === 0) {
    return { placesById: {}, status: "ok" };
  }

  const env = getServerEnv();
  if (!env.GOOGLE_MAPS_SERVER_API_KEY && !shouldUseOsmFallback()) {
    return {
      placesById: {},
      status: "missing_config",
      message:
        "Google Places server key is not configured, so live place addresses, ratings, opening hours, and map coordinates could not be refreshed.",
    };
  }

  const placesById: Record<string, VerifiedPlaceRecord> = {};
  let failedCount = 0;

  // Batch lookups cleanly in chunks of 5
  const chunkSize = 5;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const settled = await Promise.allSettled(chunk.map((id) => getPlaceDetails(id)));
    settled.forEach((outcome, idx) => {
      const id = chunk[idx];
      if (!id) return;
      if (outcome.status === "fulfilled") {
        placesById[id] = outcome.value;
      } else {
        failedCount += 1;
      }
    });
  }

  if (failedCount > 0) {
    return {
      placesById,
      status: "partial_error",
      message: `Live details could not be retrieved for ${failedCount} linked Google place${failedCount === 1 ? "" : "s"}.`,
    };
  }

  return { placesById, status: "ok" };
}

export function clearPlaceCacheForTests(): void {
  placeCache.clear();
}
