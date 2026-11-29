import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { normalizeText, searchCuratedDestinations } from "@/lib/planner/destinations";
import { searchPublicLocationSuggestions } from "@/lib/planner/public-places";
import { searchTransitHubSuggestions } from "@/lib/planner/transit-and-costs";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  const curated = searchCuratedDestinations(q).map((d) => ({
    destinationId: `curated:${d.id}`,
    slug: d.id,
    name: d.name,
    country: d.country,
    region: d.region,
    fullName: d.fullName,
    bestSeason: d.bestSeason,
    interests: d.interests,
    attractionsCount: d.attractions.length,
    source: "CURATED_GUIDE" as const,
  }));

  if (q.length < 2) {
    return NextResponse.json({ destinations: curated });
  }

  const seenNames = new Set(curated.map((c) => normalizeText(c.name)));
  const combined: Array<{
    destinationId: string;
    slug: string;
    name: string;
    country: string;
    region: string;
    fullName: string;
    bestSeason: string;
    source: "CURATED_GUIDE" | "REGIONAL_HUB" | "GLOBAL_PLACE";
    interests?: string[];
    attractionsCount?: number;
    lat?: number;
    lng?: number;
  }> = [...curated];

  for (const hub of searchTransitHubSuggestions(q)) {
    const key = normalizeText(hub.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    combined.push(hub);
  }

  // Fetch free OpenStreetMap Nominatim global places for any city, town, village, or landmark
  const globalMatches = await searchPublicLocationSuggestions(q);
  for (const place of globalMatches) {
    const key = normalizeText(place.fullName);
    const shortKey = normalizeText(place.name);
    if (seenNames.has(key) || seenNames.has(shortKey)) continue;
    seenNames.add(key);
    combined.push(place);
  }

  return NextResponse.json({
    destinations: combined.slice(0, 10),
  });
}
