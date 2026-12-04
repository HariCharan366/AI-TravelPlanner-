import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getServerEnv } from "@/lib/env";
import { isDatabaseUnavailableError, prisma } from "@/lib/prisma";
import { sanitizeAiErrorText } from "@/lib/ai/reason-codes";

function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export type QuotaReservationResult =
  | {
      allowed: true;
      reasonCode: "ok";
      usedToday: number;
      dailyLimit: number;
      errorDetail?: string;
    }
  | {
      allowed: false;
      reasonCode: "daily_limit_reached" | "quota_db_error";
      usedToday: number;
      dailyLimit: number;
      errorDetail?: string;
    };

const recentReservations = new Map<
  string,
  { expiresAt: number; result: QuotaReservationResult }
>();
const inFlightReservations = new Map<string, Promise<QuotaReservationResult>>();

export function clearQuotaReservationCache(): void {
  recentReservations.clear();
  inFlightReservations.clear();
}

async function runQuotaTransaction(
  dateKey: string,
  estimatedTokens: number,
  dailyLimit: number
): Promise<QuotaReservationResult> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.aiUsageDailyCounter.findUnique({ where: { dateKey } });
    if (existing && existing.requestCount >= dailyLimit) {
      return {
        allowed: false,
        reasonCode: "daily_limit_reached",
        usedToday: existing.requestCount,
        dailyLimit,
      };
    }

    const updated = await tx.aiUsageDailyCounter.upsert({
      where: { dateKey },
      create: {
        dateKey,
        requestCount: 1,
        tokensEst: estimatedTokens,
      },
      update: {
        requestCount: { increment: 1 },
        tokensEst: { increment: estimatedTokens },
      },
    });

    return {
      allowed: true,
      reasonCode: "ok",
      usedToday: updated.requestCount,
      dailyLimit,
    };
  });
}

/**
 * Atomic PostgreSQL daily quota guard across all users and serverless instances
 * with cold-start retry, duplicate-reservation dedupe, and explicit fail-closed
 * quota_db_error reporting (never silently disabling AI without a reason code).
 */
export async function reserveGlobalAiQuota(
  estimatedTokens = 1800,
  reservationKey?: string
): Promise<QuotaReservationResult> {
  const dailyLimit = getServerEnv().AI_DAILY_GLOBAL_LIMIT;
  if (dailyLimit <= 0) {
    return {
      allowed: false,
      reasonCode: "daily_limit_reached",
      usedToday: 0,
      dailyLimit,
      errorDetail: "AI_DAILY_GLOBAL_LIMIT is configured to 0.",
    };
  }

  const now = Date.now();
  if (reservationKey) {
    const cached = recentReservations.get(reservationKey);
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }
    const existingPromise = inFlightReservations.get(reservationKey);
    if (existingPromise) {
      return existingPromise;
    }
  }

  const dateKey = getUtcDateKey();

  const execute = (async (): Promise<QuotaReservationResult> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await runQuotaTransaction(dateKey, estimatedTokens, dailyLimit);
        if (reservationKey && result.allowed) {
          recentReservations.set(reservationKey, {
            expiresAt: Date.now() + 90_000,
            result,
          });
        }
        return result;
      } catch (err) {
        lastError = err;
        // Retry once after a short wake delay if Postgres/Neon is waking from cold start
        if (attempt === 0 && isDatabaseUnavailableError(err)) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        break;
      }
    }

    const sanitized = sanitizeAiErrorText(
      lastError instanceof Error ? `${lastError.name}: ${lastError.message}` : String(lastError)
    );
    console.error(`[AI Quota] quota_db_error: ${sanitized}`);
    return {
      allowed: false,
      reasonCode: "quota_db_error",
      usedToday: 0,
      dailyLimit,
      errorDetail: sanitized || "PostgreSQL quota ledger transaction failed",
    };
  })();

  if (reservationKey) {
    inFlightReservations.set(reservationKey, execute);
  }
  try {
    return await execute;
  } finally {
    if (reservationKey) {
      inFlightReservations.delete(reservationKey);
    }
  }
}

/**
 * Reads today's quota usage cleanly without incrementing the counter (used by /api/health/ai).
 */
export async function inspectGlobalAiQuotaStatus(): Promise<{
  ok: boolean;
  reasonCode: "ok" | "daily_limit_reached" | "quota_db_error";
  usedToday: number;
  dailyLimit: number;
  errorDetail?: string;
}> {
  const dailyLimit = getServerEnv().AI_DAILY_GLOBAL_LIMIT;
  const dateKey = getUtcDateKey();
  try {
    const row = await prisma.aiUsageDailyCounter.findUnique({ where: { dateKey } });
    const usedToday = row?.requestCount ?? 0;
    if (dailyLimit <= 0 || usedToday >= dailyLimit) {
      return {
        ok: false,
        reasonCode: "daily_limit_reached",
        usedToday,
        dailyLimit,
      };
    }
    return {
      ok: true,
      reasonCode: "ok",
      usedToday,
      dailyLimit,
    };
  } catch (err) {
    const sanitized = sanitizeAiErrorText(
      err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    );
    return {
      ok: false,
      reasonCode: "quota_db_error",
      usedToday: 0,
      dailyLimit,
      errorDetail: sanitized || "Unable to read AiUsageDailyCounter",
    };
  }
}

export function computeAiGenerationCacheKey(params: {
  destinationName: string;
  originName?: string | null;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  currency: string;
  travelStyle: string;
  intercityTransportMode?: string;
  interests: string[];
  additionalPreferences?: string | null;
}): string {
  const canonical = JSON.stringify({
    d: params.destinationName.trim().toLowerCase(),
    o: (params.originName ?? "").trim().toLowerCase(),
    days: params.durationDays,
    pax: params.travellersCount,
    budget: Math.round(params.totalBudget),
    cur: params.currency.toUpperCase(),
    style: params.travelStyle,
    ...(params.intercityTransportMode && params.intercityTransportMode !== "AUTO"
      ? { mode: params.intercityTransportMode }
      : {}),
    interests: [...params.interests].sort(),
    prefs: (params.additionalPreferences ?? "").trim().toLowerCase(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export async function getCachedAiGeneration<T>(cacheKey: string): Promise<{
  hit: true;
  providerUsed: string;
  payload: T;
} | {
  hit: false;
}> {
  try {
    const row = await prisma.aiResponseCache.findUnique({ where: { cacheKey } });
    if (!row || row.expiresAt <= new Date()) {
      return { hit: false };
    }
    return {
      hit: true,
      providerUsed: row.providerUsed,
      payload: row.payloadJson as T,
    };
  } catch (err) {
    console.warn(
      `[AI Cache] cache read error: ${sanitizeAiErrorText(err instanceof Error ? err.message : String(err))}`
    );
    return { hit: false };
  }
}

export async function saveCachedAiGeneration(params: {
  cacheKey: string;
  providerUsed: string;
  payload: unknown;
  ttlHours?: number;
}): Promise<void> {
  const ttlHours = params.ttlHours ?? 24;
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
  try {
    await prisma.aiResponseCache.upsert({
      where: { cacheKey: params.cacheKey },
      create: {
        cacheKey: params.cacheKey,
        providerUsed: params.providerUsed,
        payloadJson: params.payload as Prisma.InputJsonValue,
        expiresAt,
      },
      update: {
        providerUsed: params.providerUsed,
        payloadJson: params.payload as Prisma.InputJsonValue,
        expiresAt,
      },
    });
  } catch (err) {
    console.warn(
      `[AI Cache] cache write error: ${sanitizeAiErrorText(err instanceof Error ? err.message : String(err))}`
    );
  }
}
