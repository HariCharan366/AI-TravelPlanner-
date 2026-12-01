/**
 * Keyless, 100% free public OpenStreetMap lookup (Nominatim + Overpass)
 * used ONLY to enrich unlisted custom cities/towns with REAL named public
 * temples, historical monuments, parks, city coordinates, and transit types.
 * Never fabricates private hotel or restaurant business names, and fails
 * gracefully into static regional templates if offline or rate-limited.
 */

import {
  getCachedExternalApi,
  scheduleNominatimRequest,
  setCachedExternalApi,
  shouldAllowExternalFetch,
} from "@/lib/live/cache";

export interface PublicLandmarkItem {
  osmId: string;
  title: string;
  kind: "TEMPLE" | "HISTORICAL" | "NATURE";
  areaLabel: string;
  lat: number;
  lng: number;
}

export interface OsmTransitFlags {
  hasRail: boolean;
  hasBus: boolean;
  hasMetro: boolean;
  hasFerry: boolean;
}

export interface PublicPlaceSuggestion {
  destinationId: string;
  slug: string;
  name: string;
  country: string;
  region: string;
  fullName: string;
  bestSeason: string;
  source: "GLOBAL_PLACE";
  lat: number;
  lng: number;
}

const OSM_UA = "TravelMateAI/2.0 (https://github.com/HariCharan366/AI-TravelPlanner-)";

export async function searchPublicLocationSuggestions(
  query: string
): Promise<PublicPlaceSuggestion[]> {
  const clean = query.trim();
  if (!shouldAllowExternalFetch() || clean.length < 2) {
    return [];
  }

  const cacheKey = `osm:suggest:${clean.toLowerCase()}`;
  const cached = await getCachedExternalApi<PublicPlaceSuggestion[]>(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", clean);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", "6");

    const res = await scheduleNominatimRequest(() =>
      fetch(url.toString(), {
        headers: { "User-Agent": OSM_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
      })
    );
    if (!res.ok) return [];

    const items = (await res.json()) as Array<{
      place_id?: number | string;
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        suburb?: string;
        county?: string;
        state_district?: string;
        state?: string;
        country?: string;
      };
    }>;

    const results: PublicPlaceSuggestion[] = [];
    const seen = new Set<string>();

    for (const item of items) {
      const lat = item.lat ? Number(item.lat) : NaN;
      const lng = item.lon ? Number(item.lon) : NaN;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const addr = item.address ?? {};
      const primary =
        item.name?.trim() ||
        addr.city ||
        addr.town ||
        addr.village ||
        addr.suburb ||
        item.display_name?.split(",")[0]?.trim() ||
        clean;
      const region = addr.state || addr.state_district || addr.county || "";
      const country = addr.country || "";

      const uniqueParts = [primary, region, country].filter((part, idx, arr) => {
        if (!part) return false;
        const lower = part.toLowerCase();
        return arr.findIndex((p) => p.toLowerCase() === lower) === idx;
      });
      const fullName = uniqueParts.join(", ") || item.display_name || primary;
      const dedupeKey = fullName.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const slug = primary
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

      results.push({
        destinationId: `osm-place:${item.place_id ?? `${lat.toFixed(3)}-${lng.toFixed(3)}`}`,
        slug: slug || "location",
        name: primary,
        country: country || "Global",
        region: region || country || "Location",
        fullName,
        bestSeason: item.type
          ? `${item.type.replace(/_/g, " ")} · OpenStreetMap location`
          : "OpenStreetMap location",
        source: "GLOBAL_PLACE",
        lat,
        lng,
      });
    }

    if (results.length > 0) {
      await setCachedExternalApi({
        cacheKey,
        provider: "nominatim",
        payload: results,
        ttlSeconds: 7 * 24 * 3600,
      });
    }

    return results;
  } catch {
    return [];
  }
}

export async function lookupCityCoordinates(
  cityQuery: string
): Promise<{ resolvedName: string; lat: number; lng: number; shortName?: string } | null> {
  const clean = cityQuery.trim();
  if (!shouldAllowExternalFetch() || !clean) {
    return null;
  }

  const cacheKey = `osm:city:${clean.toLowerCase()}`;
  const cached = await getCachedExternalApi<{
    resolvedName: string;
    lat: number;
    lng: number;
    shortName?: string;
  }>(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const geoUrl = new URL("https://nominatim.openstreetmap.org/search");
    geoUrl.searchParams.set("q", clean);
    geoUrl.searchParams.set("format", "jsonv2");
    geoUrl.searchParams.set("limit", "1");

    const geoRes = await scheduleNominatimRequest(() =>
      fetch(geoUrl.toString(), {
        headers: { "User-Agent": OSM_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(3500),
      })
    );
    if (!geoRes.ok) return null;

    const geoItems = (await geoRes.json()) as Array<{
      display_name?: string;
      name?: string;
      lat?: string;
      lon?: string;
    }>;
    const top = geoItems[0];
    const lat = top?.lat ? Number(top.lat) : NaN;
    const lng = top?.lon ? Number(top.lon) : NaN;
    if (!top || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const parts = (top.display_name ?? cityQuery).split(",").map((s) => s.trim());
    const resolvedName = parts.slice(0, 3).join(", ") || cityQuery.trim();
    const resolved = { resolvedName, lat, lng, shortName: top.name };
    await setCachedExternalApi({
      cacheKey,
      provider: "nominatim",
      payload: resolved,
      ttlSeconds: 30 * 24 * 3600,
    });
    return resolved;
  } catch {
    return null;
  }
}

export async function lookupPublicLandmarksForCity(cityQuery: string): Promise<{
  resolvedName: string;
  landmarks: PublicLandmarkItem[];
  coords: { lat: number; lng: number } | null;
  osmTransitFlags: OsmTransitFlags | null;
}> {
  const clean = cityQuery.trim();
  if (!shouldAllowExternalFetch() || !clean) {
    return {
      resolvedName: clean,
      landmarks: [],
      coords: null,
      osmTransitFlags: null,
    };
  }

  const cacheKey = `osm:landmarks:${clean.toLowerCase()}`;
  const cached = await getCachedExternalApi<{
    resolvedName: string;
    landmarks: PublicLandmarkItem[];
    coords: { lat: number; lng: number } | null;
    osmTransitFlags: OsmTransitFlags | null;
  }>(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const cityGeo = await lookupCityCoordinates(cityQuery);
    if (!cityGeo) {
      return {
        resolvedName: cityQuery.trim(),
        landmarks: [],
        coords: null,
        osmTransitFlags: null,
      };
    }

    const { resolvedName, lat, lng, shortName } = cityGeo;

    const overpassQuery = `[out:json][timeout:6];(
      node["amenity"="place_of_worship"]["name"](around:25000,${lat},${lng});
      way["amenity"="place_of_worship"]["name"](around:25000,${lat},${lng});
      node["historic"~"monument|fort|palace|temple|archaeological_site|memorial|ruins"]["name"](around:30000,${lat},${lng});
      way["historic"~"monument|fort|palace|temple|archaeological_site|memorial|ruins"]["name"](around:30000,${lat},${lng});
      node["tourism"~"attraction|museum|viewpoint"]["name"](around:25000,${lat},${lng});
      way["tourism"~"attraction|museum|viewpoint"]["name"](around:25000,${lat},${lng});
      node["railway"~"station|halt"](around:15000,${lat},${lng});
      node["amenity"="bus_station"](around:15000,${lat},${lng});
      node["station"="subway"](around:15000,${lat},${lng});
      node["amenity"="ferry_terminal"](around:15000,${lat},${lng});
    );out center 24;`;

    const overRes = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": OSM_UA,
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: AbortSignal.timeout(5500),
    });
    if (!overRes.ok) {
      return {
        resolvedName,
        landmarks: [],
        coords: { lat, lng },
        osmTransitFlags: null,
      };
    }

    const data = (await overRes.json()) as {
      elements?: Array<{
        type: string;
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };

    const osmTransitFlags: OsmTransitFlags = {
      hasRail: false,
      hasBus: true,
      hasMetro: false,
      hasFerry: false,
    };

    const seen = new Set<string>();
    const temples: PublicLandmarkItem[] = [];
    const historical: PublicLandmarkItem[] = [];
    const nature: PublicLandmarkItem[] = [];

    for (const el of data.elements ?? []) {
      const tags = el.tags ?? {};
      if (tags.railway === "station" || tags.railway === "halt") {
        osmTransitFlags.hasRail = true;
      }
      if (tags.amenity === "bus_station") {
        osmTransitFlags.hasBus = true;
      }
      if (tags.station === "subway") {
        osmTransitFlags.hasMetro = true;
      }
      if (tags.amenity === "ferry_terminal") {
        osmTransitFlags.hasFerry = true;
      }

      const isLandmarkCandidate =
        Boolean(tags.amenity === "place_of_worship") ||
        Boolean(tags.historic) ||
        Boolean(tags.tourism);
      if (!isLandmarkCandidate) continue;

      const name = tags.name?.trim();
      const itemLat = el.lat ?? el.center?.lat;
      const itemLng = el.lon ?? el.center?.lon;
      if (!name || typeof itemLat !== "number" || typeof itemLng !== "number") continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const area =
        tags["addr:city"] ||
        tags["addr:suburb"] ||
        shortName ||
        cityQuery.split(",")[0]?.trim() ||
        "City Area";

      const isTemple = tags.amenity === "place_of_worship" || tags.historic === "temple";
      const isHistorical = Boolean(tags.historic) || tags.tourism === "museum";

      const entry: PublicLandmarkItem = {
        osmId: `osm:${el.type[0]?.toUpperCase() ?? "N"}${el.id}`,
        title: name,
        kind: isTemple ? "TEMPLE" : isHistorical ? "HISTORICAL" : "NATURE",
        areaLabel: area,
        lat: itemLat,
        lng: itemLng,
      };

      if (entry.kind === "TEMPLE" && temples.length < 4) temples.push(entry);
      else if (entry.kind === "HISTORICAL" && historical.length < 4) historical.push(entry);
      else if (nature.length < 4) nature.push(entry);
    }

    const balanced: PublicLandmarkItem[] = [];
    const maxLen = Math.max(temples.length, historical.length, nature.length);
    for (let i = 0; i < maxLen; i++) {
      if (historical[i]) balanced.push(historical[i]!);
      if (temples[i]) balanced.push(temples[i]!);
      if (nature[i]) balanced.push(nature[i]!);
    }

    const out = {
      resolvedName,
      landmarks: balanced.slice(0, 10),
      coords: { lat, lng },
      osmTransitFlags,
    };
    await setCachedExternalApi({
      cacheKey,
      provider: "overpass",
      payload: out,
      ttlSeconds: 14 * 24 * 3600,
    });
    return out;
  } catch {
    return {
      resolvedName: cityQuery.trim(),
      landmarks: [],
      coords: null,
      osmTransitFlags: null,
    };
  }
}
