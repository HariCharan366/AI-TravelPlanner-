import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resendVerificationSchema } from "@/lib/validation/auth";
import { generateOpaqueToken, hashToken } from "@/lib/auth/tokens";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";
import { sendVerificationEmail } from "@/lib/email/mailer";

const VERIFICATION_TTL_MS = 1000 * 60 * 60 * 24;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = resendVerificationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Please provide a valid email address." },
        { status: 400 }
      );
    }

    const { email } = parsed.data;
    const ip = getClientIpFromHeaders(request.headers);
    const rate = checkRateLimit({
      key: `resend-verify:${ip}:${email}`,
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many verification email requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, emailVerifiedAt: true },
    });

    if (user && !user.emailVerifiedAt) {
      const rawToken = generateOpaqueToken(32);
      const tokenHash = hashToken(rawToken);
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        await tx.emailVerificationToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });
        await tx.emailVerificationToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
          },
        });
      });

      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        token: rawToken,
      });
    }

    return NextResponse.json({
      ok: true,
      message:
        "If an unverified account exists for that email, a fresh verification link has been sent.",
    });
  } catch (err) {
    console.error("Resend verification error:", err);
    return NextResponse.json(
      { error: "Unable to send verification email right now." },
      { status: 500 }
    );
  }
}
