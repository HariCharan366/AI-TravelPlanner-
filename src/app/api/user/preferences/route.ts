import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/auth/guards";
import { userPreferencesSchema } from "@/lib/validation/trip";

export async function GET() {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const preferences = await prisma.userPreference.findUnique({
    where: { userId: auth.user.id },
  });

  return NextResponse.json({
    preferences: preferences ?? {
      defaultCurrency: "USD",
      favouriteStyles: [],
      preferredCuisines: [],
      activityInterests: [],
      accessibilityNeeds: [],
      additionalNotes: "",
    },
  });
}

export async function PUT(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = userPreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid travel preferences.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const preferences = await prisma.userPreference.upsert({
    where: { userId: auth.user.id },
    update: {
      defaultCurrency: data.defaultCurrency,
      favouriteStyles: data.favouriteStyles,
      preferredCuisines: data.preferredCuisines,
      activityInterests: data.activityInterests,
      accessibilityNeeds: data.accessibilityNeeds,
      additionalNotes: data.additionalNotes || null,
    },
    create: {
      userId: auth.user.id,
      defaultCurrency: data.defaultCurrency,
      favouriteStyles: data.favouriteStyles,
      preferredCuisines: data.preferredCuisines,
      activityInterests: data.activityInterests,
      accessibilityNeeds: data.accessibilityNeeds,
      additionalNotes: data.additionalNotes || null,
    },
  });

  return NextResponse.json({ ok: true, preferences });
}
