import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";

const noteCreateSchema = z.object({
  title: z.string().trim().min(2, "Note title is required.").max(120),
  content: z.string().trim().min(2, "Note content is required.").max(2000),
});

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
  const parsed = noteCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid note." },
      { status: 400 }
    );
  }

  const note = await prisma.tripNote.create({
    data: {
      tripId,
      authorId: auth.user.id,
      title: parsed.data.title,
      content: parsed.data.content,
    },
  });

  return NextResponse.json({ ok: true, note }, { status: 201 });
}
