import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { computeRouteBetweenCoords } from "@/lib/google/routes";

const computeRouteSchema = z.object({
  origin: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  destination: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  travelMode: z.enum(["DRIVE", "WALK", "TRANSIT"]).default("DRIVE"),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `routes:${auth.user.id}`,
    limit: 40,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Route calculation rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = computeRouteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid coordinates." },
      { status: 400 }
    );
  }

  const route = await computeRouteBetweenCoords(parsed.data);
  if (!route) {
    return NextResponse.json(
      {
        error:
          "Route distance and duration are currently unavailable. Check GOOGLE_MAPS_SERVER_API_KEY and Routes API access.",
      },
      { status: 503 }
    );
  }

  return NextResponse.json({ route });
}
