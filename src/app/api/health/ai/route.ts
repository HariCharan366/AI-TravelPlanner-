import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import {
  generateJsonWithFailover,
  getConfiguredAiProviders,
} from "@/lib/ai/providers/adapters";
import { inspectGlobalAiQuotaStatus } from "@/lib/ai/quota-cache";
import { getServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const pingSchema = z.object({
  ok: z.boolean(),
});

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function hasValidHealthSecret(request: NextRequest, expectedSecret?: string): boolean {
  if (!expectedSecret) return false;
  const headerSecret =
    request.headers.get("x-ai-health-secret")?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";
  if (!headerSecret) return false;
  return timingSafeEqual(sha256Buffer(headerSecret), sha256Buffer(expectedSecret));
}

export async function GET(request: NextRequest) {
  const env = getServerEnv();
  const secretAuthorized = hasValidHealthSecret(request, env.AI_HEALTH_SECRET);
  const user = secretAuthorized ? null : await getCurrentUser();

  if (!secretAuthorized && !user) {
    return NextResponse.json(
      { error: "Authentication or valid x-ai-health-secret header required." },
      { status: 401 }
    );
  }

  const callerKey = secretAuthorized ? "admin-secret" : `user:${user!.id}`;
  const rate = checkRateLimit({
    key: `health-ai:${callerKey}`,
    limit: 6,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "AI health probe rate limited. Wait briefly before retrying." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const configuredProviders = getConfiguredAiProviders();
  const quotaStatus = await inspectGlobalAiQuotaStatus();
  const runProbe = request.nextUrl.searchParams.get("probe") !== "0";

  if (configuredProviders.length === 0) {
    return NextResponse.json({
      ok: false,
      service: "TravelMate AI",
      quota: quotaStatus,
      providers: [],
      reasonCode: "missing_key",
      fallbackActive: true,
    });
  }

  const providerReports: Array<{
    provider: string;
    configured: boolean;
    primaryModel: string;
    fallbackModels: string[];
    probeStatus: "ok" | "failed" | "skipped";
    modelUsed: string | null;
    reasonCode: string | null;
    latencyMs: number | null;
    detail?: string;
  }> = [];

  let anyProviderHealthy = false;

  for (const cfg of configuredProviders) {
    if (!runProbe || (!quotaStatus.ok && !secretAuthorized)) {
      providerReports.push({
        provider: cfg.id,
        configured: true,
        primaryModel: cfg.model,
        fallbackModels: cfg.fallbackModels ?? [],
        probeStatus: "skipped",
        modelUsed: null,
        reasonCode: !quotaStatus.ok ? quotaStatus.reasonCode : null,
        latencyMs: null,
      });
      continue;
    }

    const started = Date.now();
    const probeRes = await generateJsonWithFailover({
      systemPrompt: 'Return strictly valid JSON: {"ok": true}',
      userPrompt: 'Respond with JSON {"ok": true}.',
      schema: pingSchema,
      maxTokens: 64,
      timeoutMs: Math.min(env.AI_TIMEOUT_MS, 15000),
      deadlineAt: Date.now() + 20000,
      providersOverride: [cfg],
    });
    const latencyMs = Date.now() - started;

    if (probeRes.ok) {
      anyProviderHealthy = true;
      providerReports.push({
        provider: cfg.id,
        configured: true,
        primaryModel: cfg.model,
        fallbackModels: cfg.fallbackModels ?? [],
        probeStatus: "ok",
        modelUsed: probeRes.modelUsed,
        reasonCode: null,
        latencyMs,
      });
    } else {
      providerReports.push({
        provider: cfg.id,
        configured: true,
        primaryModel: cfg.model,
        fallbackModels: cfg.fallbackModels ?? [],
        probeStatus: "failed",
        modelUsed: null,
        reasonCode: probeRes.reasonCode,
        latencyMs,
        detail: probeRes.attemptsSummary,
      });
    }
  }

  return NextResponse.json({
    ok: quotaStatus.ok && (runProbe ? anyProviderHealthy : configuredProviders.length > 0),
    service: "TravelMate AI",
    quota: quotaStatus,
    providers: providerReports,
    fallbackActive: !quotaStatus.ok || (runProbe && !anyProviderHealthy),
  });
}
