import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { destinationRecommendSchema } from "@/lib/validation/trip";
import { recommendDestinations } from "@/lib/planner/recommendations";

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = destinationRecommendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid recommendation criteria.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const recommendations = recommendDestinations({
    totalBudget: parsed.data.totalBudget,
    currency: parsed.data.currency,
    durationDays: parsed.data.durationDays,
    travellersCount: parsed.data.travellersCount,
    travelStyle: parsed.data.travelStyle,
    interests: parsed.data.interests,
    additionalPreferences: parsed.data.additionalPreferences,
    limit: 6,
  });

  return NextResponse.json({
    ok: true,
    recommendations,
    note: "Estimated totals are planning figures calculated from built-in destination baseline costs and exclude long-distance flights or trains.",
  });
}
