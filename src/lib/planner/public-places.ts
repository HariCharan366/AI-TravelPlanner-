/**
 * Keyless, 100% free public OpenStreetMap lookup (Nominatim + Overpass)
 * used ONLY to enrich unlisted custom cities/towns with REAL named public
 * temples, historical monuments, and parks plus real coordinates.
 * Never fabricates private hotel or restaurant business names, and fails
 * gracefully into static regional templates if offline or rate-limited.
 */

export interface PublicLandmarkItem {
  osmId: string;
  title: string;
  kind: "TEMPLE" | "HISTORICAL" | "NATURE";
  areaLabel: string;
  lat: number;
  lng: number;
}

const OSM_UA = "TravelMateAI/2.0 (https://github.com/HariCharan366/AI-TravelPlanner-)";

export async function lookupPublicLandmarksForCity(cityQuery: string): Promise<{
  resolvedName: string;
  landmarks: PublicLandmarkItem[];
}> {
  // Keep Vitest/CI deterministic and instant without live HTTP calls
  if (process.env.NODE_ENV === "test") {
    return { resolvedName: cityQuery.trim(), landmarks: [] };
  }

  try {
    const geoUrl = new URL("https://nominatim.openstreetmap.org/search");
    geoUrl.searchParams.set("q", cityQuery.trim());
    geoUrl.searchParams.set("format", "jsonv2");
    geoUrl.searchParams.set("limit", "1");

    const geoRes = await fetch(geoUrl.toString(), {
      headers: { "User-Agent": OSM_UA, Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!geoRes.ok) {
      return { resolvedName: cityQuery.trim(), landmarks: [] };
    }

    const geoItems = (await geoRes.json()) as Array<{
      display_name?: string;
      name?: string;
      lat?: string;
      lon?: string;
    }>;
    const top = geoItems[0];
    const lat = top?.lat ? Number(top.lat) : NaN;
    const lng = top?.lon ? Number(top.lon) : NaN;
    if (!top || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { resolvedName: cityQuery.trim(), landmarks: [] };
    }

    const parts = (top.display_name ?? cityQuery).split(",").map((s) => s.trim());
    const resolvedName = parts.slice(0, 3).join(", ") || cityQuery.trim();

    const overpassQuery = `[out:json][timeout:6];(
      node["amenity"="place_of_worship"]["name"](around:25000,${lat},${lng});
      way["amenity"="place_of_worship"]["name"](around:25000,${lat},${lng});
      node["historic"~"monument|fort|palace|temple|archaeological_site|memorial|ruins"]["name"](around:30000,${lat},${lng});
      way["historic"~"monument|fort|palace|temple|archaeological_site|memorial|ruins"]["name"](around:30000,${lat},${lng});
      node["tourism"~"attraction|museum|viewpoint"]["name"](around:25000,${lat},${lng});
      way["tourism"~"attraction|museum|viewpoint"]["name"](around:25000,${lat},${lng});
    );out center 18;`;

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
      return { resolvedName, landmarks: [] };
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

    const seen = new Set<string>();
    const temples: PublicLandmarkItem[] = [];
    const historical: PublicLandmarkItem[] = [];
    const nature: PublicLandmarkItem[] = [];

    for (const el of data.elements ?? []) {
      const name = el.tags?.name?.trim();
      const itemLat = el.lat ?? el.center?.lat;
      const itemLng = el.lon ?? el.center?.lon;
      if (!name || typeof itemLat !== "number" || typeof itemLng !== "number") continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const area =
        el.tags?.["addr:city"] ||
        el.tags?.["addr:suburb"] ||
        top.name ||
        cityQuery.split(",")[0]?.trim() ||
        "City Area";

      const isTemple =
        el.tags?.amenity === "place_of_worship" || el.tags?.historic === "temple";
      const isHistorical = Boolean(el.tags?.historic) || el.tags?.tourism === "museum";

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

    // Interleave historical sights, temples, and attractions so every day covers variety
    const balanced: PublicLandmarkItem[] = [];
    const maxLen = Math.max(temples.length, historical.length, nature.length);
    for (let i = 0; i < maxLen; i++) {
      if (historical[i]) balanced.push(historical[i]!);
      if (temples[i]) balanced.push(temples[i]!);
      if (nature[i]) balanced.push(nature[i]!);
    }

    return { resolvedName, landmarks: balanced.slice(0, 10) };
  } catch {
    return { resolvedName: cityQuery.trim(), landmarks: [] };
  }
}
