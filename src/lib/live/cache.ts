import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const DEFAULT_TIMEOUT_MS = 4500;

/**
 * Allows live external fetches in production/dev, or inside Vitest when `globalThis.fetch`
 * has been explicitly mocked by a test. Prevents real network traffic in unmocked unit tests.
 */
export function shouldAllowExternalFetch(): boolean {
  if (process.env.NODE_ENV !== "test") return true;
  if (process.env.ALLOW_LIVE_APIS_IN_TEST === "1") return true;
  const f = globalThis.fetch as unknown as { mock?: unknown };
  return typeof f?.mock === "object";
}

/**
 * Fetches JSON with clean AbortSignal timeout and single transient-failure retry.
 */
export async function fetchJsonWithTimeoutAndRetry<T>(
  url: string,
  options?: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    retries?: number;
  }
): Promise<T | null> {
  if (!shouldAllowExternalFetch()) {
    return null;
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = 1 + (options?.retries ?? 1);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: options?.headers,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 350 * attempt));
          continue;
        }
        return null;
      }
      return (await res.json()) as T;
    } catch {
      if (attempt >= maxAttempts) {
        return null;
      }
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
  return null;
}

export async function getCachedExternalApi<T>(cacheKey: string): Promise<T | null> {
  try {
    const entry = await prisma.externalApiCache.findUnique({
      where: { cacheKey },
      select: { payloadJson: true, expiresAt: true },
    });
    if (!entry) return null;
    if (entry.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return entry.payloadJson as T;
  } catch {
    return null;
  }
}

export async function setCachedExternalApi(params: {
  cacheKey: string;
  provider: string;
  payload: unknown;
  ttlSeconds: number;
}): Promise<void> {
  try {
    const expiresAt = new Date(Date.now() + params.ttlSeconds * 1000);
    const jsonPayload = params.payload as Prisma.InputJsonValue;
    await prisma.externalApiCache.upsert({
      where: { cacheKey: params.cacheKey },
      update: {
        provider: params.provider,
        payloadJson: jsonPayload,
        expiresAt,
      },
      create: {
        cacheKey: params.cacheKey,
        provider: params.provider,
        payloadJson: jsonPayload,
        expiresAt,
      },
    });
  } catch {
    // Graceful no-op when offline or running pure unit tests without DB
  }
}

// Strict in-process Nominatim 1 req/sec policy queue (shared across city & landmark lookups)
let nominatimQueueTail: Promise<void> = Promise.resolve();
let lastNominatimRequestAt = 0;

export async function scheduleNominatimRequest<T>(task: () => Promise<T>): Promise<T> {
  const resultPromise = nominatimQueueTail.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, 1100 - (now - lastNominatimRequestAt));
    if (waitMs > 0 && process.env.NODE_ENV !== "test") {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastNominatimRequestAt = Date.now();
    return task();
  });

  nominatimQueueTail = resultPromise.then(
    () => undefined,
    () => undefined
  );

  return resultPromise;
}
