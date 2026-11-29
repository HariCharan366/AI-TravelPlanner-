import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { searchCuratedDestinations } from "@/lib/planner/destinations";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const matches = searchCuratedDestinations(q);

  return NextResponse.json({
    destinations: matches.map((d) => ({
      destinationId: `curated:${d.id}`,
      slug: d.id,
      name: d.name,
      country: d.country,
      region: d.region,
      fullName: d.fullName,
      bestSeason: d.bestSeason,
      interests: d.interests,
      attractionsCount: d.attractions.length,
    })),
  });
}
