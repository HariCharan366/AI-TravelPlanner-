import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `trip-share:${auth.user.id}`,
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many share link updates. Try again shortly." },
      { status: 429 }
    );
  }

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const token = crypto.randomBytes(18).toString("base64url");
  const updated = await prisma.trip.update({
    where: { id: tripId },
    data: {
      shareToken: token,
      shareEnabled: true,
      shareCreatedAt: new Date(),
    },
    select: {
      shareToken: true,
      shareEnabled: true,
      shareCreatedAt: true,
    },
  });

  const origin = request.nextUrl.origin;
  return NextResponse.json({
    ok: true,
    shareToken: updated.shareToken,
    shareEnabled: updated.shareEnabled,
    shareUrl: `${origin}/share/${updated.shareToken}`,
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  await prisma.trip.update({
    where: { id: tripId },
    data: {
      shareToken: null,
      shareEnabled: false,
      shareCreatedAt: null,
    },
  });

  return NextResponse.json({ ok: true, shareEnabled: false, shareToken: null });
}
