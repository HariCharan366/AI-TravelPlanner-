import { NextRequest, NextResponse } from "next/server";
import { isDatabaseUnavailableError, prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validation/auth";
import { hashPassword } from "@/lib/auth/password";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIpFromHeaders(request.headers);
    const rate = checkRateLimit({
      key: `register:${ip}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid registration details.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { name, email, password } = parsed.data;
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);

    await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });

      await tx.userPreference.create({
        data: {
          userId: user.id,
          defaultCurrency: "INR",
          favouriteStyles: [],
          preferredCuisines: [],
          activityInterests: [],
          accessibilityNeeds: [],
        },
      });
    });

    return NextResponse.json(
      {
        ok: true,
        message: "Account created successfully. You can now sign in with your email and password.",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Registration error:", err);
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json(
        {
          error:
            "Database server is not running. Start local Postgres (npx prisma dev -n travelmate -P 51214 -p 51213 --shadow-db-port 51215) or check DATABASE_URL.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Unable to complete registration right now. Please try again." },
      { status: 500 }
    );
  }
}
