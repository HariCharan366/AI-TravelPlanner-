import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs/promises";
import path from "path";
import { NextRequest } from "next/server";

// In-memory cookie jar simulating browser cookies across Next.js route calls
const cookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string, options?: { maxAge?: number; expires?: Date }) => {
      if (options?.maxAge === 0 || value === "") {
        cookieJar.delete(name);
      } else {
        cookieJar.set(name, value);
      }
    },
  }),
}));

import { closePrismaForTests, prisma } from "@/lib/prisma";
import { clearRateLimits } from "@/lib/auth/rate-limit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { signSessionCookieValue, verifySignedSessionCookieValue } from "@/lib/auth/tokens";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as verifyPost } from "@/app/api/auth/verify-email/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as forgotPost } from "@/app/api/auth/forgot-password/route";
import { POST as resetPost } from "@/app/api/auth/reset-password/route";

const TEST_OUTBOX = path.join(process.cwd(), ".tmp", "test-auth-outbox.json");
const hasDatabase = Boolean(process.env.DATABASE_URL);

function makeJsonRequest(url: string, body: unknown, method = "POST"): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "127.0.0.10" },
    body: JSON.stringify(body),
  });
}

describe("Password & token cryptography", () => {
  it("hashes and verifies passwords with Argon2id", async () => {
    const hashed = await hashPassword("TravelMate#2026");
    expect(hashed.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hashed, "TravelMate#2026")).toBe(true);
    expect(await verifyPassword(hashed, "WrongPass123")).toBe(false);
  });

  it("signs and verifies session cookies while rejecting tampering", () => {
    const signed = signSessionCookieValue("opaque-token-123456");
    expect(verifySignedSessionCookieValue(signed)).toBe("opaque-token-123456");
    expect(verifySignedSessionCookieValue(`${signed}tampered`)).toBeNull();
    expect(verifySignedSessionCookieValue("invalid-no-dot")).toBeNull();
  });
});

describe.skipIf(!hasDatabase)("Auth integration against PostgreSQL", () => {
  const testEmail = `auth-int-${Date.now()}@example.com`;

  beforeAll(async () => {
    process.env.EMAIL_PROVIDER = "console";
    process.env.E2E_OUTBOX_PATH = TEST_OUTBOX;
    await fs.rm(TEST_OUTBOX, { force: true });
  });

  beforeEach(() => {
    cookieJar.clear();
    clearRateLimits();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: testEmail } }).catch(() => {});
    await fs.rm(TEST_OUTBOX, { force: true });
    await closePrismaForTests();
  });

  it("enforces registration -> email verification -> login -> session -> reset password -> session revocation", async () => {
    // 1. Register
    const regRes = await registerPost(
      makeJsonRequest("http://localhost:3000/api/auth/register", {
        name: "Integration Tester",
        email: testEmail,
        password: "StrongPassword123",
        confirmPassword: "StrongPassword123",
        acceptTerms: true,
      })
    );
    expect(regRes.status).toBe(201);

    // 2. Unverified login is blocked
    const unverifiedLogin = await loginPost(
      makeJsonRequest("http://localhost:3000/api/auth/login", {
        email: testEmail,
        password: "StrongPassword123",
      })
    );
    expect(unverifiedLogin.status).toBe(403);

    // 3. Read real verification token URL from outbox and verify
    const outboxRaw = await fs.readFile(TEST_OUTBOX, "utf8");
    const outbox = JSON.parse(outboxRaw) as Array<{ actionUrl: string; kind: string }>;
    const verifyMsg = outbox.find((m) => m.kind === "verification");
    expect(verifyMsg).toBeDefined();
    const verifyToken = new URL(verifyMsg!.actionUrl).searchParams.get("token");
    expect(verifyToken).toBeTruthy();

    const verifyRes = await verifyPost(
      makeJsonRequest("http://localhost:3000/api/auth/verify-email", {
        token: verifyToken,
      })
    );
    expect(verifyRes.status).toBe(200);

    // Single-use check: reusing token must fail
    const verifyReuse = await verifyPost(
      makeJsonRequest("http://localhost:3000/api/auth/verify-email", {
        token: verifyToken,
      })
    );
    expect(verifyReuse.status).toBe(400);

    // 4. Verified login succeeds and establishes session
    const loginRes = await loginPost(
      makeJsonRequest("http://localhost:3000/api/auth/login", {
        email: testEmail,
        password: "StrongPassword123",
        rememberMe: true,
      })
    );
    expect(loginRes.status).toBe(200);
    expect(cookieJar.has("tm_session")).toBe(true);

    const sessionRes = await sessionGet();
    const sessionJson = (await sessionRes.json()) as { user: { email: string } | null };
    expect(sessionJson.user?.email).toBe(testEmail);

    // 5. Forgot password returns non-enumerating 200 for unknown & known emails
    const unknownForgot = await forgotPost(
      makeJsonRequest("http://localhost:3000/api/auth/forgot-password", {
        email: "nobody-here-999@example.com",
      })
    );
    expect(unknownForgot.status).toBe(200);

    const knownForgot = await forgotPost(
      makeJsonRequest("http://localhost:3000/api/auth/forgot-password", {
        email: testEmail,
      })
    );
    expect(knownForgot.status).toBe(200);

    const outboxAfterReset = JSON.parse(await fs.readFile(TEST_OUTBOX, "utf8")) as Array<{
      actionUrl: string;
      kind: string;
    }>;
    const resetMsg = [...outboxAfterReset].reverse().find((m) => m.kind === "password-reset");
    expect(resetMsg).toBeDefined();
    const resetToken = new URL(resetMsg!.actionUrl).searchParams.get("token");
    expect(resetToken).toBeTruthy();

    // 6. Reset password & confirm existing session is revoked
    const resetRes = await resetPost(
      makeJsonRequest("http://localhost:3000/api/auth/reset-password", {
        token: resetToken,
        password: "UpdatedPassword456",
        confirmPassword: "UpdatedPassword456",
      })
    );
    expect(resetRes.status).toBe(200);

    const revokedSessionRes = await sessionGet();
    const revokedJson = (await revokedSessionRes.json()) as { user: null | object };
    expect(revokedJson.user).toBeNull();

    // 7. Old password fails, new password works, logout clears session
    const oldLogin = await loginPost(
      makeJsonRequest("http://localhost:3000/api/auth/login", {
        email: testEmail,
        password: "StrongPassword123",
      })
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await loginPost(
      makeJsonRequest("http://localhost:3000/api/auth/login", {
        email: testEmail,
        password: "UpdatedPassword456",
      })
    );
    expect(newLogin.status).toBe(200);

    await logoutPost();
    const postLogout = (await (await sessionGet()).json()) as { user: null | object };
    expect(postLogout.user).toBeNull();
  });
});
