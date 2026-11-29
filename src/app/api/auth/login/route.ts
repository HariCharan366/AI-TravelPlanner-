import { NextRequest, NextResponse } from "next/server";
import { isDatabaseUnavailableError, prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validation/auth";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";

// Precomputed Argon2id dummy hash so non-existent emails undergo constant-ish verification time
const DUMMY_ARGON2_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Please provide valid sign-in credentials.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { email, password, rememberMe } = parsed.data;
    const ip = getClientIpFromHeaders(request.headers);

    const ipRate = checkRateLimit({
      key: `login-ip:${ip}`,
      limit: 25,
      windowMs: 15 * 60 * 1000,
    });
    const acctRate = checkRateLimit({
      key: `login-acct:${ip}:${email}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });

    if (!ipRate.allowed || !acctRate.allowed) {
      const retryAfter = Math.max(ipRate.retryAfterSeconds, acctRate.retryAfterSeconds);
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        passwordHash: true,
        emailVerifiedAt: true,
      },
    });

    const validPassword = await verifyPassword(
      user?.passwordHash ?? DUMMY_ARGON2_HASH,
      password
    );

    if (!user || !validPassword) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    await createSession({
      userId: user.id,
      rememberMe,
      userAgent: request.headers.get("user-agent"),
      ipAddress: ip,
    });

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerifiedAt: user.emailVerifiedAt,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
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
      { error: "Unable to sign in right now. Please try again." },
      { status: 500 }
    );
  }
}
