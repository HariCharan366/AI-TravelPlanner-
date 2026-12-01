import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getServerEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Atomic PostgreSQL daily quota guard across all users and serverless instances
 * so shared free-tier LLM RPD allocations are never exhausted by heavy traffic.
 */
export async function reserveGlobalAiQuota(estimatedTokens = 1800): Promise<{
  allowed: boolean;
  usedToday: number;
  dailyLimit: number;
}> {
  const dailyLimit = getServerEnv().AI_DAILY_GLOBAL_LIMIT;
  if (dailyLimit <= 0) {
    return { allowed: false, usedToday: 0, dailyLimit };
  }

  const dateKey = getUtcDateKey();

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.aiUsageDailyCounter.findUnique({ where: { dateKey } });
      if (existing && existing.requestCount >= dailyLimit) {
        return {
          allowed: false,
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
        usedToday: updated.requestCount,
        dailyLimit,
      };
    });
  } catch {
    // Allow graceful degradation into fallback if quota table is momentarily unreachable
    return { allowed: false, usedToday: 0, dailyLimit };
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
  } catch {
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
  } catch {
    // Non-fatal cache write failure
  }
}
