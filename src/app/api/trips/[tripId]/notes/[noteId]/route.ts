import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string; noteId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId, noteId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const deleted = await prisma.tripNote.deleteMany({
    where: { id: noteId, tripId, authorId: auth.user.id },
  });
  if (deleted.count === 0) {
    return NextResponse.json({ error: "Note not found." }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
