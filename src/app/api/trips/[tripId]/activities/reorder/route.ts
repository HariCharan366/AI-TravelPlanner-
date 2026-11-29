import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { reorderActivitiesSchema } from "@/lib/validation/trip";

export async function PUT(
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
  const parsed = reorderActivitiesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid activity order." },
      { status: 400 }
    );
  }

  const { dayId, orderedActivityIds } = parsed.data;
  const day = await prisma.itineraryDay.findFirst({
    where: { id: dayId, tripId },
    include: { activities: { select: { id: true } } },
  });
  if (!day) {
    return NextResponse.json({ error: "Day not found on this trip." }, { status: 404 });
  }

  const dayActivityIds = new Set(day.activities.map((a) => a.id));
  const validIds = orderedActivityIds.filter((id) => dayActivityIds.has(id));
  if (validIds.length !== day.activities.length) {
    return NextResponse.json(
      { error: "Activity order list must include all activities for the selected day." },
      { status: 400 }
    );
  }

  await prisma.$transaction(
    validIds.map((actId, idx) =>
      prisma.itineraryActivity.update({
        where: { id: actId },
        data: { orderIndex: idx },
      })
    )
  );

  return NextResponse.json({ ok: true });
}
