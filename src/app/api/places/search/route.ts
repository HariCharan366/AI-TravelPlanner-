import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { GoogleIntegrationError, searchPlacesByText } from "@/lib/google/places";

const searchRequestSchema = z.object({
  query: z.string().trim().min(2).max(160),
  includedType: z.string().trim().max(60).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `places-search:${auth.user.id}`,
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many place searches. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = searchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid place search parameters." },
      { status: 400 }
    );
  }

  try {
    const places = await searchPlacesByText({
      textQuery: parsed.data.query,
      includedType: parsed.data.includedType,
      locationBias:
        parsed.data.lat !== undefined && parsed.data.lng !== undefined
          ? { lat: parsed.data.lat, lng: parsed.data.lng, radiusMeters: 30000 }
          : undefined,
      maxResultCount: 10,
    });
    return NextResponse.json({
      places,
      attribution: "Powered by Google",
    });
  } catch (err) {
    if (err instanceof GoogleIntegrationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to query Google Places right now." },
      { status: 502 }
    );
  }
}
