import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRateLimits } from "@/lib/auth/rate-limit";
import { clearProviderHealthCooldowns } from "@/lib/ai/providers/adapters";

const {
  mockGetCurrentUser,
  mockTransaction,
  mockCounterFindUnique,
  mockCounterUpsert,
  mockTripFindUnique,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn(),
  mockTransaction: vi.fn(),
  mockCounterFindUnique: vi.fn(),
  mockCounterUpsert: vi.fn(),
  mockTripFindUnique: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mockGetCurrentUser,
}));

vi.mock("@/lib/prisma", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/prisma")>();
  return {
    ...actual,
    prisma: {
      $transaction: mockTransaction,
      aiUsageDailyCounter: {
        findUnique: mockCounterFindUnique,
        upsert: mockCounterUpsert,
      },
      aiResponseCache: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      trip: {
        findUnique: mockTripFindUnique,
      },
    },
  };
});

import { GET as getAiHealth } from "@/app/api/health/ai/route";
import {
  clearQuotaReservationCache,
  inspectGlobalAiQuotaStatus,
  reserveGlobalAiQuota,
} from "@/lib/ai/quota-cache";
import { runGroundedAdvisor } from "@/lib/ai/advisor";

// Wait: loadGroundedTripSnapshot uses prisma.trip.findFirst, let's verify clean fallback on runGroundedAdvisor via mock too.
describe("Global AI Quota Guard, Advisor Fallback & /api/health/ai Security", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    clearRateLimits();
    clearProviderHealthCooldowns();
    clearQuotaReservationCache();
    mockGetCurrentUser.mockResolvedValue(null);
    mockCounterFindUnique.mockReset();
    mockCounterUpsert.mockReset();
    mockTransaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          aiUsageDailyCounter: {
            findUnique: mockCounterFindUnique,
            upsert: mockCounterUpsert,
          },
        })
    );
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.AI_HEALTH_SECRET;
    process.env.AI_DAILY_GLOBAL_LIMIT = "120";
  });

  afterEach(() => {
    process.env = { ...envBackup };
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("deduplicates duplicate reservationKeys, enforces daily limits, and fails closed with quota_db_error on DB errors", async () => {
    mockCounterFindUnique.mockResolvedValueOnce({ requestCount: 4 });
    mockCounterUpsert.mockResolvedValueOnce({ requestCount: 5 });

    const first = await reserveGlobalAiQuota(1500, "dup-key-1");
    expect(first).toEqual({
      allowed: true,
      reasonCode: "ok",
      usedToday: 5,
      dailyLimit: 120,
    });

    // Same key returns cached success without hitting DB again
    const dup = await reserveGlobalAiQuota(1500, "dup-key-1");
    expect(dup.allowed).toBe(true);
    expect(mockTransaction).toHaveBeenCalledTimes(1);

    // Exhausted daily cap returns daily_limit_reached
    mockCounterFindUnique.mockResolvedValueOnce({ requestCount: 120 });
    const capped = await reserveGlobalAiQuota(1500, "capped-key-2");
    expect(capped.allowed).toBe(false);
    expect(capped.reasonCode).toBe("daily_limit_reached");

    // DB failure retries once on transient wake error then fails closed cleanly with sanitized quota_db_error
    mockTransaction.mockRejectedValue(
      new Error("Can't reach database server at postgresql://user:supersecret@db.neon.tech:5432/travelmate")
    );
    const dbErr = await reserveGlobalAiQuota(1500, "db-err-3");
    expect(dbErrorShapeOk(dbErr)).toBe(true);
    expect(dbErr.errorDetail).not.toContain("supersecret");
    // 1(first) + 1(capped) + 2(initial + 1 wake retry on dbErr) = 4
    expect(mockTransaction).toHaveBeenCalledTimes(4);
  });

  it("inspects quota status without throwing on DB error", async () => {
    mockCounterFindUnique.mockRejectedValueOnce(new Error("Neon cold start"));
    const status = await inspectGlobalAiQuotaStatus();
    expect(status.ok).toBe(false);
    expect(status.reasonCode).toBe("quota_db_error");
  });

  it("rejects anonymous GET /api/health/ai calls with 401, authenticates via x-ai-health-secret or session, enforces 6/min rate limit, and probes mocked provider", async () => {
    process.env.AI_HEALTH_SECRET = "my-secret-health-token-32-chars-minimum";
    process.env.GEMINI_API_KEY = "gemini-test-key";

    const unauthReq = new NextRequest("http://localhost:3000/api/health/ai");
    const unauthRes = await getAiHealth(unauthReq);
    expect(unauthRes.status).toBe(401);

    const wrongSecretReq = new NextRequest("http://localhost:3000/api/health/ai", {
      headers: { "x-ai-health-secret": "wrong-secret" },
    });
    const wrongRes = await getAiHealth(wrongSecretReq);
    expect(wrongRes.status).toBe(401);

    // Authorized via x-ai-health-secret + mocked Gemini probe success
    mockCounterFindUnique.mockResolvedValue({ requestCount: 2 });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify({ ok: true }) }] },
            },
          ],
        }),
      })
    );

    const authReq = new NextRequest("http://localhost:3000/api/health/ai", {
      headers: { "x-ai-health-secret": "my-secret-health-token-32-chars-minimum" },
    });
    const okRes = await getAiHealth(authReq);
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      ok: boolean;
      fallbackActive: boolean;
      providers: Array<{ provider: string; modelUsed: string | null; probeStatus: string }>;
    };
    expect(body.ok).toBe(true);
    expect(body.fallbackActive).toBe(false);
    expect(body.providers[0]?.provider).toBe("gemini");
    expect(body.providers[0]?.modelUsed).toBe("gemini-3.5-flash-lite");
    expect(body.providers[0]?.probeStatus).toBe("ok");

    // Exhaust 6/min rate limit on secret caller
    for (let i = 0; i < 5; i++) {
      const r = await getAiHealth(
        new NextRequest("http://localhost:3000/api/health/ai?probe=0", {
          headers: { "x-ai-health-secret": "my-secret-health-token-32-chars-minimum" },
        })
      );
      expect(r.status).toBe(200);
    }
    const limited = await getAiHealth(
      new NextRequest("http://localhost:3000/api/health/ai?probe=0", {
        headers: { "x-ai-health-secret": "my-secret-health-token-32-chars-minimum" },
      })
    );
    expect(limited.status).toBe(429);

    // Session authentication also works cleanly and propagates missing_key when zero keys
    delete process.env.GEMINI_API_KEY;
    mockGetCurrentUser.mockResolvedValueOnce({ id: "user-health-1", email: "h@example.com" });
    const userRes = await getAiHealth(new NextRequest("http://localhost:3000/api/health/ai"));
    expect(userRes.status).toBe(200);
    const userJson = (await userRes.json()) as { ok: boolean; reasonCode?: string; fallbackActive: boolean };
    expect(userJson.ok).toBe(false);
    expect(userJson.reasonCode).toBe("missing_key");
    expect(userJson.fallbackActive).toBe(true);

    // Advisor tests cover SSE Q&A + explicit reasonCode propagation on DB error & HTTP 429
    mockTripFindUnique.mockResolvedValue({
      id: "trip-adv-1",
      userId: "user-adv-1",
      destinationName: "Jaipur, India",
      originName: "Delhi",
      durationDays: 2,
      travellersCount: 2,
      travelStyle: "BUDGET",
      interests: ["History"],
      totalBudget: 12000,
      currency: "INR",
      excludedExpenses: [],
      days: [
        {
          id: "day-1",
          dayNumber: 1,
          date: new Date("2026-12-10T00:00:00.000Z"),
          title: "Day 1: Heritage",
          activities: [
            {
              id: "act-1",
              period: "MORNING",
              category: "ATTRACTION",
              title: "Amber Fort",
              startTime: "09:00",
              endTime: "11:00",
              estimatedCost: 500,
            },
          ],
        },
      ],
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 4000, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 1500, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "FOOD", estimatedAmount: 1800, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "ATTRACTIONS", estimatedAmount: 900, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "ACTIVITIES", estimatedAmount: 400, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "SHOPPING", estimatedAmount: 300, userEditedAmount: null, isUserOverride: false, notes: "" },
        { category: "MISCELLANEOUS", estimatedAmount: 200, userEditedAmount: null, isUserOverride: false, notes: "" },
      ],
    });

    process.env.GEMINI_API_KEY = "gemini-test-key";
    mockCounterFindUnique.mockResolvedValue({ requestCount: 10 });
    mockCounterUpsert.mockResolvedValue({ requestCount: 11 });
    const encoder = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        body: new ReadableStream({
          start(c) {
            c.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  candidates: [{ content: { parts: [{ text: "Start Day 1 at Amber Fort at 09:00." }] } }],
                })}\n\n`
              )
            );
            c.close();
          },
        }),
      })
    );

    const advisorLive = await runGroundedAdvisor({
      tripId: "trip-adv-1",
      userId: "user-adv-1",
      question: "Which place should I visit first?",
    });
    expect(advisorLive?.fallbackUsed).toBe(false);
    expect(advisorLive?.providerUsed).toBe("gemini");
    expect(advisorLive?.modelUsed).toBe("gemini-3.5-flash-lite");
    expect(advisorLive?.answer).toContain("Amber Fort");

    // DB error propagates explicit quota_db_error instead of silent fallback
    clearQuotaReservationCache();
    mockTransaction.mockRejectedValue(new Error("DB unreachable"));
    const advisorDbErr = await runGroundedAdvisor({
      tripId: "trip-adv-1",
      userId: "user-adv-1",
      question: "Which place should I visit first?",
    });
    expect(advisorDbErr?.fallbackUsed).toBe(true);
    expect(advisorDbErr?.reasonCode).toBe("quota_db_error");
    expect(advisorDbErr?.fallbackReason).toMatch(/database unavailable/i);

    // HTTP 429 quota_exceeded propagates explicit upstream failure instead of generic fallback
    clearQuotaReservationCache();
    clearProviderHealthCooldowns();
    mockTransaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          aiUsageDailyCounter: {
            findUnique: mockCounterFindUnique,
            upsert: mockCounterUpsert,
          },
        })
    );
    mockCounterFindUnique.mockResolvedValue({ requestCount: 10 });
    mockCounterUpsert.mockResolvedValue({ requestCount: 11 });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => "RESOURCE_EXHAUSTED quota exceeded",
      })
    );
    const advisor429 = await runGroundedAdvisor({
      tripId: "trip-adv-1",
      userId: "user-adv-1",
      question: "Which place should I visit first?",
    });
    expect(advisor429?.fallbackUsed).toBe(true);
    expect(advisor429?.reasonCode).toBe("quota_exceeded");
    expect(advisor429?.fallbackReason).toContain("quota_exceeded");
  });
});

function dbErrorShapeOk(res: { allowed: boolean; reasonCode: string; errorDetail?: string }): boolean {
  return !res.allowed && res.reasonCode === "quota_db_error" && Boolean(res.errorDetail);
}
