import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getServerEnv } from "@/lib/env";
import {
  generateOpaqueToken,
  hashToken,
  signSessionCookieValue,
  verifySignedSessionCookieValue,
} from "@/lib/auth/tokens";

export const SESSION_COOKIE_NAME = "tm_session";
const SHORT_SESSION_MS = 1000 * 60 * 60 * 24; // 24 hours
const REMEMBER_SESSION_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  sessionCreatedAt?: Date;
}

function shouldUseSecureCookie(): boolean {
  const env = getServerEnv();
  return env.NODE_ENV === "production" && env.APP_URL.startsWith("https://");
}

export async function createSession(params: {
  userId: string;
  rememberMe?: boolean;
  userAgent?: string | null;
  ipAddress?: string | null;
}): Promise<{ expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const rememberMe = Boolean(params.rememberMe);
  const ttlMs = rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS;
  const expiresAt = new Date(Date.now() + ttlMs);

  await prisma.session.create({
    data: {
      userId: params.userId,
      tokenHash,
      rememberMe,
      expiresAt,
      userAgent: params.userAgent?.slice(0, 255) ?? null,
      ipAddress: params.ipAddress?.slice(0, 64) ?? null,
    },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, signSessionCookieValue(rawToken), {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    expires: expiresAt,
  });

  return { expiresAt };
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  try {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawCookie) {
      return null;
    }

    const rawToken = verifySignedSessionCookieValue(rawCookie);
    if (!rawToken) {
      return null;
    }

    const tokenHash = hashToken(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        createdAt: true,
        expiresAt: true,
        lastUsedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (!session) {
      return null;
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
      return null;
    }

    // Refresh lastUsedAt periodically without adding a write on every request
    if (Date.now() - session.lastUsedAt.getTime() > 1000 * 60 * 5) {
      await prisma.session
        .update({
          where: { id: session.id },
          data: { lastUsedAt: new Date() },
        })
        .catch(() => {});
    }

    return {
      ...session.user,
      sessionCreatedAt: session.createdAt,
    };
  } catch {
    return null;
  }
}

export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawCookie) {
    const rawToken = verifySignedSessionCookieValue(rawCookie);
    if (rawToken) {
      const tokenHash = hashToken(rawToken);
      await prisma.session.deleteMany({ where: { tokenHash } }).catch(() => {});
    }
  }

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
}

export async function destroyAllUserSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}
