import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { getPlacePhotosForTrip } from "@/lib/live/place-photos";

const photosRequestSchema = z.object({
  tripId: z.string().trim().min(4).max(80),
  destinationName: z.string().trim().min(2).max(200),
  placeTitles: z.array(z.string().trim().min(2).max(160)).max(12).default([]),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `live-photos:${auth.user.id}`,
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Photo lookup rate limit exceeded briefly." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = photosRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid place photo request." }, { status: 400 });
  }

  const owned = await assertTripOwnership(parsed.data.tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const photos = await getPlacePhotosForTrip({
    destinationName: parsed.data.destinationName,
    placeTitles: parsed.data.placeTitles,
    maxPhotos: 4,
  });

  return NextResponse.json({ ok: true, photos });
}
