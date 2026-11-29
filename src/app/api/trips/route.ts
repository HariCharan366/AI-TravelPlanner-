import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, requireVerifiedApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { createTripSchema } from "@/lib/validation/trip";
import { generateAndSaveTrip } from "@/lib/ai/trip-generator";
import { GoogleIntegrationError } from "@/lib/google/places";
import { OpenAiIntegrationError } from "@/lib/ai/openai";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const trips = await prisma.trip.findMany({
    where: { userId: auth.user.id },
    orderBy: { updatedAt: "desc" },
    include: {
      expenses: true,
    },
  });

  return NextResponse.json({
    trips: trips.map((t) => ({
      id: t.id,
      title: t.title,
      destinationName: t.destinationName,
      destinationPlaceId: t.destinationPlaceId,
      departureDate: t.departureDate.toISOString().slice(0, 10),
      returnDate: t.returnDate.toISOString().slice(0, 10),
      durationDays: t.durationDays,
      travellersCount: t.travellersCount,
      totalBudget: Number(t.totalBudget),
      currency: t.currency,
      travelStyle: t.travelStyle,
      status: t.status,
      updatedAt: t.updatedAt.toISOString(),
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireVerifiedApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `trip-gen:${auth.user.id}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Trip generation limit reached temporarily. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createTripSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid trip parameters.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await generateAndSaveTrip({
      userId: auth.user.id,
      input: parsed.data,
    });
    return NextResponse.json(
      {
        ok: true,
        tripId: result.tripId,
        warnings: result.warnings,
        deduplicated: result.deduplicated,
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    if (err instanceof GoogleIntegrationError || err instanceof OpenAiIntegrationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    console.error("Trip generation error:", err);
    return NextResponse.json(
      {
        error:
          "We could not complete generating and saving this trip right now. Your inputs remain intact—please retry.",
      },
      { status: 500 }
    );
  }
}
