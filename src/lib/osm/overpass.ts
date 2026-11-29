import type { AutocompleteSuggestion, VerifiedPlaceRecord } from "@/lib/google/places";
import type { ComputedRouteResult, RouteTravelMode } from "@/lib/google/routes";

const OSM_USER_AGENT = "TravelMateAI/1.0 (https://github.com/HariCharan366/AI-TravelPlanner-)";

interface NominatimItem {
  osm_type?: string;
  osm_id?: number;
  display_name?: string;
  name?: string;
  lat?: string;
  lon?: string;
  type?: string;
  category?: string;
  address?: Record<string, string>;
}

function toOsmPlaceId(osmType?: string, osmId?: number): string | null {
  if (!osmType || !osmId) return null;
  const prefix = osmType[0]?.toUpperCase();
  if (prefix !== "N" && prefix !== "W" && prefix !== "R") return null;
  return `osm:${prefix}${osmId}`;
}

function formatOsmAddress(addr?: Record<string, string>, fallback?: string): string | null {
  if (!addr) return fallback ?? null;
  const parts = [
    addr.road,
    addr.suburb || addr.neighbourhood,
    addr.city || addr.town || addr.village || addr.state_district,
    addr.state,
    addr.country,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : (fallback ?? null);
}

export async function osmAutocompleteDestinations(input: string): Promise<AutocompleteSuggestion[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", input.trim());
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "6");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": OSM_USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`OpenStreetMap Nominatim returned HTTP ${res.status}`);
  }

  const items = (await res.json()) as NominatimItem[];
  const results: AutocompleteSuggestion[] = [];
  for (const item of items) {
    const placeId = toOsmPlaceId(item.osm_type, item.osm_id);
    if (!placeId || !item.display_name) continue;
    const parts = item.display_name.split(",").map((s) => s.trim());
    const primaryText = item.name || parts[0] || item.display_name;
    const secondaryText = parts.slice(1, 4).join(", ");
    results.push({
      placeId,
      primaryText,
      secondaryText,
      fullText: [primaryText, secondaryText].filter(Boolean).join(", "),
    });
  }
  return results;
}

export async function osmGetPlaceDetails(placeId: string): Promise<VerifiedPlaceRecord | null> {
  if (!placeId.startsWith("osm:")) return null;
  const osmLookupId = placeId.slice(4); // e.g. R12345, N67890, W11223
  if (!/^[NWR]\d+$/.test(osmLookupId)) return null;

  const url = new URL("https://nominatim.openstreetmap.org/lookup");
  url.searchParams.set("osm_ids", osmLookupId);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": OSM_USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;

  const items = (await res.json()) as NominatimItem[];
  const item = items[0];
  if (!item) return null;

  const lat = item.lat ? Number(item.lat) : null;
  const lng = item.lon ? Number(item.lon) : null;
  const name = item.name || item.display_name?.split(",")[0] || "Location";

  return {
    placeId,
    name,
    formattedAddress: formatOsmAddress(item.address, item.display_name),
    lat: lat !== null && Number.isFinite(lat) ? lat : null,
    lng: lng !== null && Number.isFinite(lng) ? lng : null,
    rating: null,
    userRatingCount: null,
    openingHours: [],
    primaryType: item.type ?? item.category ?? null,
    primaryTypeDisplayName: item.type ? item.type.replaceAll("_", " ") : null,
    priceLevel: null,
    googleMapsUri:
      lat !== null && lng !== null
        ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`
        : null,
  };
}

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export async function osmSearchNearbyPlaces(params: {
  lat: number;
  lng: number;
  kind: "attraction" | "restaurant" | "lodging";
  radiusMeters?: number;
  limit?: number;
}): Promise<VerifiedPlaceRecord[]> {
  const radius = Math.min(40000, params.radiusMeters ?? 20000);
  const limit = Math.min(20, params.limit ?? 14);

  const filterClause =
    params.kind === "restaurant"
      ? `(
          node["amenity"~"restaurant|cafe"]["name"](around:${radius},${params.lat},${params.lng});
          way["amenity"~"restaurant|cafe"]["name"](around:${radius},${params.lat},${params.lng});
        )`
      : params.kind === "lodging"
        ? `(
            node["tourism"~"hotel|guest_house|resort"]["name"](around:${radius},${params.lat},${params.lng});
            way["tourism"~"hotel|guest_house|resort"]["name"](around:${radius},${params.lat},${params.lng});
          )`
        : `(
            node["tourism"~"attraction|museum|viewpoint|gallery|zoo|theme_park"]["name"](around:${radius},${params.lat},${params.lng});
            way["tourism"~"attraction|museum|viewpoint|gallery|zoo|theme_park"]["name"](around:${radius},${params.lat},${params.lng});
            node["historic"~"monument|fort|palace|temple|castle|memorial"]["name"](around:${radius},${params.lat},${params.lng});
            way["historic"~"monument|fort|palace|temple|castle|memorial"]["name"](around:${radius},${params.lat},${params.lng});
          )`;

  const query = `[out:json][timeout:10];${filterClause};out center ${limit};`;

  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": OSM_USER_AGENT,
    },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) return [];
  const json = (await res.json()) as { elements?: OverpassElement[] };

  const records: VerifiedPlaceRecord[] = [];
  const seenNames = new Set<string>();

  for (const el of json.elements ?? []) {
    const name = el.tags?.name?.trim();
    if (!name || seenNames.has(name.toLowerCase())) continue;
    seenNames.add(name.toLowerCase());

    const lat = el.lat ?? el.center?.lat ?? null;
    const lng = el.lon ?? el.center?.lon ?? null;
    const placeId = toOsmPlaceId(el.type, el.id);
    if (!placeId) continue;

    const street = [el.tags?.["addr:housenumber"], el.tags?.["addr:street"]]
      .filter(Boolean)
      .join(" ");
    const city = el.tags?.["addr:city"] || el.tags?.["addr:district"] || el.tags?.["addr:state"];
    const addr = [street, city].filter(Boolean).join(", ") || null;
    const rawType = el.tags?.tourism || el.tags?.historic || el.tags?.amenity || params.kind;

    records.push({
      placeId,
      name,
      formattedAddress: addr,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      openingHours: el.tags?.opening_hours ? [el.tags.opening_hours] : [],
      primaryType: rawType,
      primaryTypeDisplayName: rawType.replaceAll("_", " "),
      priceLevel: null,
      googleMapsUri:
        lat !== null && lng !== null
          ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`
          : null,
    });
  }

  return records;
}

export async function osmComputeRoute(params: {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  travelMode?: RouteTravelMode;
}): Promise<ComputedRouteResult | null> {
  const profile = params.travelMode === "WALK" ? "foot" : "driving";
  const url = `https://router.project-osrm.org/route/v1/${profile}/${params.origin.lng},${params.origin.lat};${params.destination.lng},${params.destination.lat}?overview=false`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": OSM_USER_AGENT },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      routes?: Array<{ distance?: number; duration?: number }>;
    };
    const first = json.routes?.[0];
    if (!first || typeof first.distance !== "number" || typeof first.duration !== "number") {
      return null;
    }
    return {
      distanceMeters: Math.round(first.distance),
      durationMinutes: Math.max(1, Math.round(first.duration / 60)),
      travelMode: params.travelMode ?? "DRIVE",
    };
  } catch {
    return null;
  }
}
