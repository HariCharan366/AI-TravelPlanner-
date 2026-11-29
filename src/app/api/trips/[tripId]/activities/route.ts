import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { activityInputSchema } from "@/lib/validation/trip";
import { getPlaceDetails } from "@/lib/google/places";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = activityInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid activity details." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const day = await prisma.itineraryDay.findFirst({
    where: { id: data.dayId, tripId },
    include: { activities: { select: { orderIndex: true } } },
  });
  if (!day) {
    return NextResponse.json({ error: "Selected day not found on this trip." }, { status: 404 });
  }

  let verifiedPlaceId: string | null = null;
  let isVerifiedPlace = false;
  let resolvedTitle = data.title;
  let sourceType: "GOOGLE_PLACE" | "USER_CUSTOM" = "USER_CUSTOM";
  let placeRecord = null;

  if (data.googlePlaceId) {
    try {
      placeRecord = await getPlaceDetails(data.googlePlaceId);
      verifiedPlaceId = placeRecord.placeId;
      isVerifiedPlace = true;
      sourceType = "GOOGLE_PLACE";
      resolvedTitle = data.title || placeRecord.name;
    } catch {
      verifiedPlaceId = data.googlePlaceId;
      isVerifiedPlace = false;
      sourceType = "USER_CUSTOM";
    }
  }

  const nextOrder =
    day.activities.reduce((max, act) => Math.max(max, act.orderIndex), -1) + 1;

  const created = await prisma.itineraryActivity.create({
    data: {
      dayId: day.id,
      orderIndex: nextOrder,
      period: data.period,
      category: data.category,
      title: resolvedTitle,
      description: data.description || null,
      startTime: data.startTime,
      endTime: data.endTime,
      durationMinutes: data.durationMinutes,
      estimatedCost: data.estimatedCost,
      costBasis: data.costBasis || "User-added estimate",
      googlePlaceId: verifiedPlaceId,
      sourceType,
      isVerifiedPlace,
      cuisineType: data.cuisineType || null,
      userNotes: data.userNotes || null,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      activity: {
        ...created,
        estimatedCost: Number(created.estimatedCost),
      },
      place: placeRecord,
    },
    { status: 201 }
  );
}
