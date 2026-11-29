import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { forgotPasswordSchema } from "@/lib/validation/auth";
import { generateOpaqueToken, hashToken } from "@/lib/auth/tokens";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";
import { sendPasswordResetEmail } from "@/lib/email/mailer";

const RESET_TTL_MS = 1000 * 60 * 60; // 1 hour

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Please provide a valid email address." },
        { status: 400 }
      );
    }

    const { email } = parsed.data;
    const ip = getClientIpFromHeaders(request.headers);

    const rate = checkRateLimit({
      key: `forgot-pw:${ip}:${email}`,
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many password reset requests. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    });

    if (user) {
      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashToken(rawToken);
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });
        await tx.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt: new Date(Date.now() + RESET_TTL_MS),
          },
        });
      });

      await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        token: rawToken,
      });
    }

    // Never reveal whether an email exists in password-reset responses
    return NextResponse.json({
      ok: true,
      message:
        "If an account exists for that email address, we have sent password reset instructions.",
    });
  } catch (err) {
    console.error("Forgot password error:", err);
    return NextResponse.json(
      { error: "Unable to process password reset request right now." },
      { status: 500 }
    );
  }
}
