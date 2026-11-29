import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { activityPatchSchema } from "@/lib/validation/trip";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ tripId: string; activityId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId, activityId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const existing = await prisma.itineraryActivity.findFirst({
    where: { id: activityId, day: { tripId } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Activity not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = activityPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid activity update." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.dayId) {
    const targetDay = await prisma.itineraryDay.findFirst({
      where: { id: data.dayId, tripId },
      select: { id: true },
    });
    if (!targetDay) {
      return NextResponse.json({ error: "Target day does not belong to this trip." }, { status: 400 });
    }
  }

  const updated = await prisma.itineraryActivity.update({
    where: { id: activityId },
    data: {
      ...(data.dayId !== undefined ? { dayId: data.dayId } : {}),
      ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
      ...(data.period !== undefined ? { period: data.period } : {}),
      ...(data.category !== undefined ? { category: data.category } : {}),
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description || null } : {}),
      ...(data.startTime !== undefined ? { startTime: data.startTime } : {}),
      ...(data.endTime !== undefined ? { endTime: data.endTime } : {}),
      ...(data.durationMinutes !== undefined ? { durationMinutes: data.durationMinutes } : {}),
      ...(data.estimatedCost !== undefined ? { estimatedCost: data.estimatedCost } : {}),
      ...(data.costBasis !== undefined ? { costBasis: data.costBasis || null } : {}),
      ...(data.cuisineType !== undefined ? { cuisineType: data.cuisineType || null } : {}),
      ...(data.userNotes !== undefined ? { userNotes: data.userNotes || null } : {}),
    },
  });

  return NextResponse.json({
    ok: true,
    activity: {
      ...updated,
      estimatedCost: Number(updated.estimatedCost),
    },
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string; activityId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId, activityId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const existing = await prisma.itineraryActivity.findFirst({
    where: { id: activityId, day: { tripId } },
    select: { id: true, dayId: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Activity not found." }, { status: 404 });
  }

  await prisma.$transaction(async (tx) => {
    await tx.itineraryActivity.delete({ where: { id: activityId } });
    const remaining = await tx.itineraryActivity.findMany({
      where: { dayId: existing.dayId },
      orderBy: { orderIndex: "asc" },
      select: { id: true },
    });
    for (let i = 0; i < remaining.length; i++) {
      await tx.itineraryActivity.update({
        where: { id: remaining[i]!.id },
        data: { orderIndex: i },
      });
    }
  });

  return NextResponse.json({ ok: true });
}
