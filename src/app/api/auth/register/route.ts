import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validation/auth";
import { hashPassword } from "@/lib/auth/password";
import { generateOpaqueToken, hashToken } from "@/lib/auth/tokens";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";
import { sendVerificationEmail } from "@/lib/email/mailer";

const VERIFICATION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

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
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
        },
        select: { id: true, name: true, email: true },
      });

      await tx.userPreference.create({
        data: {
          userId: user.id,
          defaultCurrency: "USD",
          favouriteStyles: [],
          preferredCuisines: [],
          activityInterests: [],
          accessibilityNeeds: [],
        },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      return user;
    });

    try {
      await sendVerificationEmail({
        to: createdUser.email,
        name: createdUser.name,
        token: rawToken,
      });
    } catch (emailErr) {
      console.error("Failed sending verification email after registration:", emailErr);
      return NextResponse.json(
        {
          ok: true,
          requiresVerification: true,
          warning:
            "Account created, but we could not dispatch the verification email right now. Please use Resend Verification on the verify-email page.",
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        requiresVerification: true,
        message: "Account created. Please check your email to verify your address before signing in.",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Registration error:", err);
    return NextResponse.json(
      { error: "Unable to complete registration right now. Please try again." },
      { status: 500 }
    );
  }
}
